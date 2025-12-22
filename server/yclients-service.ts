import axios, { AxiosInstance } from "axios";
import { BookingRecord, YClientsApiResponse, Staff, Service, BookingFilters, getBookingStatus, getPaymentType, calculatePaymentAmount, DashboardStats } from "@shared/schema";
import { storage } from "./storage";

const YCLIENTS_API_BASE = "https://api.yclients.com/api/v1";
const TODAY_CACHE_MINUTES = 10; // Сегодняшние записи кэшируются на 10 минут

// Helper: получить диапазон дат для вчерашнего дня в формате YYYY-MM-DD (для YClients API)
function getYesterdayRange(): { startDate: string; endDate: string; startTimestamp: number; endTimestamp: number } {
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  
  // Формат YYYY-MM-DD для YClients API
  const year = yesterday.getFullYear();
  const month = String(yesterday.getMonth() + 1).padStart(2, '0');
  const day = String(yesterday.getDate()).padStart(2, '0');
  const dateString = `${year}-${month}-${day}`;
  
  // Unix timestamps для фильтрации в БД
  const startTimestamp = Math.floor(yesterday.getTime() / 1000);
  const endTimestamp = startTimestamp + 86400 - 1;
  
  return { 
    startDate: dateString,
    endDate: dateString, 
    startTimestamp,
    endTimestamp 
  };
}

// Helper: получить диапазон дат для произвольного дня (YYYY-MM-DD)
// КРИТИЧНО: YClients API использует Moscow Time (UTC+3)
// Нужно получить timestamps для полуночи Moscow Time, а не UTC
function getDateRange(dateString: string): { startDate: string; endDate: string; startTimestamp: number; endTimestamp: number } {
  // Парсим дату в формате YYYY-MM-DD
  const [year, month, day] = dateString.split('-').map(Number);
  
  // Получаем полночь UTC для этой даты
  const utcMidnight = Date.UTC(year, month - 1, day);
  
  // Сдвигаем на -3 часа чтобы получить полночь по Москве
  // Потому что Moscow Time = UTC+3, значит UTC midnight - 3 hours = MSK 00:00
  const moscowMidnight = utcMidnight - (3 * 3600 * 1000);
  
  const startTimestamp = Math.floor(moscowMidnight / 1000);
  const endTimestamp = startTimestamp + 86400 - 1;
  
  return { 
    startDate: dateString,
    endDate: dateString, 
    startTimestamp,
    endTimestamp 
  };
}

export class YClientsService {
  private client: AxiosInstance;
  private partnerToken: string;
  private userToken: string = "";
  private companyId: string;
  private login: string;
  private password: string;

  constructor() {
    this.partnerToken = process.env.YCLIENTS_PARTNER_TOKEN || "";
    this.companyId = process.env.YCLIENTS_COMPANY_ID || "";
    this.login = process.env.YCLIENTS_LOGIN || "";
    this.password = process.env.YCLIENTS_PASSWORD || "";

    if (!this.partnerToken || !this.companyId || !this.login || !this.password) {
      console.error("YClients credentials not configured");
      console.error(`Partner Token: ${this.partnerToken ? 'set' : 'missing'}, Company ID: ${this.companyId ? 'set' : 'missing'}, Login: ${this.login ? 'set' : 'missing'}, Password: ${this.password ? 'set' : 'missing'}`);
    }

    this.client = axios.create({
      baseURL: YCLIENTS_API_BASE,
      headers: {
        "Accept": "application/vnd.yclients.v2+json",
        "Content-Type": "application/json",
      },
      timeout: 30000,
    });

    // Получаем User Token при инициализации
    this.initUserToken();
  }

  // Получить User Token через API
  private async initUserToken(): Promise<void> {
    try {
      const response = await axios.post(
        `${YCLIENTS_API_BASE}/auth`,
        {
          login: this.login,
          password: this.password,
        },
        {
          headers: {
            "Authorization": `Bearer ${this.partnerToken}`,
            "Accept": "application/vnd.yclients.v2+json",
            "Content-Type": "application/json",
          },
          timeout: 30000,
        }
      );

      if (response.data.success && response.data.data.user_token) {
        this.userToken = response.data.data.user_token;
        console.log(`[YClients] User Token obtained successfully for user: ${response.data.data.name}`);
      } else {
        console.error("[YClients] Failed to obtain User Token:", response.data);
      }
    } catch (error) {
      console.error("[YClients] Error obtaining User Token:", error);
    }
  }

  // Получить заголовки авторизации
  private getAuthHeaders(): Record<string, string> {
    return {
      "Accept": "application/vnd.yclients.v2+json",
      "Authorization": `Bearer ${this.partnerToken}, User ${this.userToken}`,
      "Content-Type": "application/json",
    };
  }

  // Нормализовать BookingRecord: конвертировать строковые даты в unix timestamps и извлекать payment info
  private normalizeBookingRecord(booking: any, targetCompanyId: number): BookingRecord {
    const convertToTimestamp = (value: any): number => {
      if (typeof value === 'number') return value;
      if (typeof value === 'string') {
        const timestamp = Math.floor(new Date(value).getTime() / 1000);
        return timestamp;
      }
      return 0;
    };

    // Создаём временный нормализованный объект для определения payment type
    const tempBooking: BookingRecord = {
      ...booking,
      datetime: convertToTimestamp(booking.datetime),
      date: convertToTimestamp(booking.date),
    };
    
    // Извлекаем payment информацию
    const services = booking.services || [];
    const paymentType = getPaymentType(tempBooking);
    const paymentAmount = calculatePaymentAmount(services);

    console.log(`[Normalize] Booking ${booking.id}: attendance=${booking.attendance}, paid_full=${booking.paid_full}, paymentType=${paymentType}, paymentAmount=${paymentAmount}`);

    return {
      ...booking,
      datetime: convertToTimestamp(booking.datetime),
      date: convertToTimestamp(booking.date),
      payment_type: paymentType,
      payment_amount: paymentAmount,
      // ВАЖНО: ВСЕГДА переопределяем companyId (camelCase для Drizzle) значением targetCompanyId
      // Игнорируем значения из booking.companyId для гарантии изоляции данных между филиалами
      companyId: targetCompanyId,
    };
  }

  // Определить нужно ли обновлять записи из API
  private shouldUpdateFromAPI(date: number, lastUpdated: Date): boolean {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000;
    
    // Если дата записи меньше сегодняшней - не обновляем (вчерашние записи статичны)
    if (date < todayStart) {
      console.log(`[YClients] Record date ${date} is before today ${todayStart}, using cached data`);
      return false;
    }
    
    // Для сегодняшних записей проверяем время последнего обновления
    const minutesSinceUpdate = (now.getTime() - lastUpdated.getTime()) / 1000 / 60;
    const shouldUpdate = minutesSinceUpdate >= TODAY_CACHE_MINUTES;
    
    console.log(`[YClients] Today's record last updated ${minutesSinceUpdate.toFixed(1)} min ago, ${shouldUpdate ? 'needs' : 'no'} update`);
    return shouldUpdate;
  }

  async getBookings(filters: BookingFilters = {}): Promise<YClientsApiResponse<BookingRecord[]>> {
    try {
      const now = new Date();
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000;
      const startDate = filters.startDate ? parseInt(filters.startDate) : undefined;
      const endDate = filters.endDate ? parseInt(filters.endDate) : undefined;

      // Определяем включает ли запрос сегодняшние записи
      const requestIncludesToday = !endDate || endDate >= todayStart;
      const requestOnlyPastDays = endDate && endDate < todayStart;

      // Если запрос только для прошлых дней - берем ТОЛЬКО из БД, никогда не делаем API запрос
      if (requestOnlyPastDays) {
        const dbBookings = await storage.getBookings({
          startDate,
          endDate,
          staffId: filters.staffId,
          clientId: filters.clientId,
          companyId: filters.companyId,
          paymentType: filters.paymentType && filters.paymentType !== 'all' ? filters.paymentType : undefined,
        });

        console.log(`[YClients] Request for past days only, found ${dbBookings.length} bookings in DB (no API call)`);

        const bookingRecords = dbBookings.map(b => b.fullData as unknown as BookingRecord);
        
        let filteredRecords = bookingRecords;
        if (filters.status && filters.status !== 'all') {
          filteredRecords = bookingRecords.filter(booking => {
            const status = getBookingStatus(booking);
            return status === filters.status;
          });
        }

        return {
          success: true,
          data: filteredRecords,
          meta: {
            total_count: filteredRecords.length,
            message: "Data from database (past days only, no API call)",
          },
        };
      }

      // Проверяем БД на наличие сегодняшних записей
      const dbBookings = await storage.getBookings({
        startDate,
        endDate,
        staffId: filters.staffId,
        clientId: filters.clientId,
        companyId: filters.companyId,
        paymentType: filters.paymentType && filters.paymentType !== 'all' ? filters.paymentType : undefined,
      });

      console.log(`[YClients] Found ${dbBookings.length} bookings in DB`);

      // Проверяем есть ли свежие сегодняшние записи в БД
      // ВАЖНО: используем datetime (числовой timestamp), а не date (строка)
      // Фильтруем только активные (не удаленные) записи
      const todayBookingsInDb = dbBookings.filter(b => !b.deleted && b.datetime >= todayStart);
      
      // Проверяем свежесть по ПОСЛЕДНЕМУ обновлению, а не по каждой записи
      let needsApiUpdate = false;
      if (requestIncludesToday) {
        if (todayBookingsInDb.length === 0) {
          needsApiUpdate = true;
        } else {
          // Находим самое свежее обновление среди сегодняшних записей
          const mostRecentUpdate = todayBookingsInDb.reduce((latest, booking) => {
            return booking.updatedAt > latest ? booking.updatedAt : latest;
          }, todayBookingsInDb[0].updatedAt);
          
          needsApiUpdate = this.shouldUpdateFromAPI(todayStart, mostRecentUpdate);
        }
      }

      // Если не нужно обновление - возвращаем из БД
      if (!needsApiUpdate && dbBookings.length > 0) {
        console.log("[YClients] Using cached bookings from DB, no API call needed");
        const bookingRecords = dbBookings.map(b => b.fullData as unknown as BookingRecord);
        
        let filteredRecords = bookingRecords;
        if (filters.status && filters.status !== 'all') {
          filteredRecords = bookingRecords.filter(booking => {
            const status = getBookingStatus(booking);
            return status === filters.status;
          });
        }

        return {
          success: true,
          data: filteredRecords,
          meta: {
            total_count: filteredRecords.length,
            message: "Data from database cache",
          },
        };
      }

      // Загружаем из API
      console.log("[YClients] Fetching fresh data from YClients API");
      const params: Record<string, any> = {
        count: filters.count || 300, // Увеличиваем для загрузки больше данных
        page: filters.page || 1,
      };

      // Конвертируем unix timestamps в формат YYYY-MM-DD для YClients API
      if (startDate) {
        const date = new Date(startDate * 1000);
        params.start_date = date.toISOString().split('T')[0];
      } else {
        // Если не указана дата - загружаем последние 30 дней
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        params.start_date = thirtyDaysAgo.toISOString().split('T')[0];
      }

      if (endDate) {
        const date = new Date(endDate * 1000);
        params.end_date = date.toISOString().split('T')[0];
      }

      if (filters.staffId) {
        params.staff_id = filters.staffId;
      }

      if (filters.clientId) {
        params.client_id = filters.clientId;
      }

      // Ждем получения User Token если еще не готов
      if (!this.userToken) {
        console.log("[YClients] Waiting for User Token initialization...");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      const response = await this.client.get<YClientsApiResponse<BookingRecord[]>>(
        `/records/${this.companyId}`,
        { 
          params,
          headers: this.getAuthHeaders()
        }
      );

      if (response.data.success && response.data.data.length > 0) {
        // Нормализуем данные (конвертируем строковые даты в timestamps)
        const targetCompanyId = parseInt(this.companyId, 10);
        const normalizedBookings = response.data.data.map(b => this.normalizeBookingRecord(b, targetCompanyId));
        
        // Сохраняем все записи в БД
        console.log(`[YClients] Saving ${normalizedBookings.length} bookings to DB`);
        await storage.upsertBookings(normalizedBookings);
      }

      // Нормализуем данные для возврата
      const targetCompanyId = parseInt(this.companyId, 10);
      const normalizedData = response.data.success 
        ? response.data.data.map(b => this.normalizeBookingRecord(b, targetCompanyId))
        : [];

      // Filter by status and payment_type if needed (client-side filtering)
      let filteredData = normalizedData;
      
      if (filters.status && filters.status !== 'all' && response.data.success) {
        filteredData = filteredData.filter(booking => {
          const status = getBookingStatus(booking);
          return status === filters.status;
        });
      }
      
      if (filters.paymentType && filters.paymentType !== 'all' && response.data.success) {
        filteredData = filteredData.filter(booking => {
          return booking.payment_type === filters.paymentType;
        });
      }
      
      const result = {
        ...response.data,
        data: filteredData,
        meta: {
          ...response.data.meta,
          total_count: filteredData.length,
        },
      };

      return result;
    } catch (error) {
      console.error("Error fetching bookings from YClients:", error);
      
      // Fallback to database if API fails
      try {
        const dbBookings = await storage.getBookings({
          startDate: filters.startDate ? parseInt(filters.startDate) : undefined,
          endDate: filters.endDate ? parseInt(filters.endDate) : undefined,
          staffId: filters.staffId,
          clientId: filters.clientId,
          paymentType: filters.paymentType && filters.paymentType !== 'all' ? filters.paymentType : undefined,
        });

        if (dbBookings.length > 0) {
          console.log(`[YClients] API failed, returning ${dbBookings.length} bookings from DB cache`);
          const bookingRecords = dbBookings.map(b => b.fullData as unknown as BookingRecord);
          
          let filteredRecords = bookingRecords;
          if (filters.status && filters.status !== 'all') {
            filteredRecords = bookingRecords.filter(booking => {
              const status = getBookingStatus(booking);
              return status === filters.status;
            });
          }

          return {
            success: true,
            data: filteredRecords,
            meta: {
              total_count: filteredRecords.length,
              message: "Data from database (API unavailable)",
            },
          };
        }
      } catch (dbError) {
        console.error("Error fetching from database:", dbError);
      }

      throw new Error("Failed to fetch bookings");
    }
  }

  async getRecentBookings(count: number = 10): Promise<BookingRecord[]> {
    try {
      const response = await this.getBookings({ count, page: 1 });
      return response.data || [];
    } catch (error) {
      console.error("Error fetching recent bookings:", error);
      return [];
    }
  }

  async getStaff(): Promise<YClientsApiResponse<Staff[]>> {
    try {
      // Ждем получения User Token если еще не готов
      if (!this.userToken) {
        console.log("[YClients] Waiting for User Token initialization...");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      const response = await this.client.get<YClientsApiResponse<Staff[]>>(
        `/book_staff/${this.companyId}`,
        { headers: this.getAuthHeaders() }
      );
      return response.data;
    } catch (error) {
      console.error("Error fetching staff from YClients:", error);
      throw new Error("Failed to fetch staff");
    }
  }

  async getStaffByCompany(companyId: number): Promise<YClientsApiResponse<Staff[]>> {
    try {
      // Ждем получения User Token если еще не готов
      if (!this.userToken) {
        console.log("[YClients] Waiting for User Token initialization...");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      const response = await this.client.get<YClientsApiResponse<Staff[]>>(
        `/book_staff/${companyId}`,
        { headers: this.getAuthHeaders() }
      );
      return response.data;
    } catch (error) {
      console.error(`Error fetching staff from YClients for company ${companyId}:`, error);
      return {
        success: false,
        data: [],
        meta: { message: `Failed to fetch staff for company ${companyId}` }
      };
    }
  }

  async getServices(): Promise<YClientsApiResponse<Service[]>> {
    try {
      // Ждем получения User Token если еще не готов
      if (!this.userToken) {
        console.log("[YClients] Waiting for User Token initialization...");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      const response = await this.client.get<YClientsApiResponse<Service[]>>(
        `/book_services/${this.companyId}`,
        { headers: this.getAuthHeaders() }
      );
      return response.data;
    } catch (error) {
      console.error("Error fetching services from YClients:", error);
      throw new Error("Failed to fetch services");
    }
  }

  // Получить информацию о компании по ID
  async getCompanyInfo(companyId: number): Promise<any> {
    try {
      // Ждем получения User Token если еще не готов
      if (!this.userToken) {
        console.log("[YClients] Waiting for User Token initialization...");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      const response = await this.client.get(
        `/company/${companyId}`,
        { headers: this.getAuthHeaders() }
      );
      
      if (response.data?.success && response.data?.data) {
        return response.data.data;
      }
      
      return null;
    } catch (error) {
      console.error(`Error fetching company info for ID ${companyId}:`, error);
      return null;
    }
  }

  // Извлечь goods_transactions из массива bookings и сохранить в БД
  private async extractAndSaveGoodsTransactions(bookings: any[]): Promise<void> {
    try {
      const transactions: any[] = [];
      
      for (const booking of bookings) {
        // Проверяем наличие goods_transactions в записи
        if (!booking.goods_transactions || !Array.isArray(booking.goods_transactions) || booking.goods_transactions.length === 0) {
          continue;
        }

        // Извлекаем каждую транзакцию
        for (const transaction of booking.goods_transactions) {
          const isSubscription = (transaction.loyalty_abonement_id && transaction.loyalty_abonement_id > 0) || false;
          
          // Конвертируем в формат для БД
          transactions.push({
            id: transaction.id || 0,
            recordId: booking.id,
            bookingId: booking.id,
            companyId: parseInt(this.companyId),
            goodId: transaction.good_id || null,
            masterId: transaction.master_id || null, // КРИТИЧНО: администратор который продал товар
            staffId: transaction.staff_id || null,
            amount: transaction.amount || 0,
            cost: transaction.cost || 0,
            discount: transaction.discount || 0,
            isSubscription,
            loyaltyAbonementId: transaction.loyalty_abonement_id || null,
            loyaltyCertificateId: transaction.loyalty_certificate_id || null,
            operationUnitType: transaction.operation_unit_type || 0,
            createDate: transaction.create_date ? new Date(transaction.create_date).getTime() / 1000 : Math.floor(Date.now() / 1000),
          });
        }
      }

      if (transactions.length > 0) {
        console.log(`[Goods Extract] Found ${transactions.length} goods transactions in ${bookings.length} bookings`);
        await storage.upsertGoodsTransactions(transactions);
        console.log(`[Goods Extract] Saved ${transactions.length} goods transactions to DB`);
      } else {
        console.log(`[Goods Extract] No goods transactions found in ${bookings.length} bookings`);
      }
    } catch (error) {
      console.error("[Goods Extract] Error extracting goods transactions:", error);
      // Не прерываем выполнение - товары опциональны
    }
  }

  // ТЕСТОВЫЙ МЕТОД: Проверить endpoint /transactions
  async testSaleEndpoint(startDate: string, endDate: string): Promise<any> {
    try {
      console.log(`[YClients TEST] Testing /transactions endpoint for ${startDate} to ${endDate}`);
      
      if (!this.userToken) {
        console.log("[YClients TEST] Waiting for User Token initialization...");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      const params: Record<string, any> = {
        start_date: startDate,
        end_date: endDate,
        count: 200,
        page: 1,
      };

      const response = await this.client.get(
        `/transactions/${this.companyId}`,
        { 
          params,
          headers: this.getAuthHeaders()
        }
      );

      console.log(`[YClients TEST] /transactions response:`, JSON.stringify(response.data, null, 2));
      return response.data;
    } catch (error: any) {
      console.error("[YClients TEST] Error testing /transactions endpoint:", error.response?.data || error.message);
      return { success: false, error: error.message, details: error.response?.data };
    }
  }

  // Получить транзакции из /transactions endpoint (official YClients API)
  // Этот endpoint возвращает финансовые транзакции, включая продажи товаров и абонементов
  async getSales(filters: {
    startDate?: string;
    endDate?: string;
    page?: number;
    count?: number;
  } = {}): Promise<any> {
    try {
      if (!this.userToken) {
        console.log("[YClients] Waiting for User Token initialization...");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      const params: Record<string, any> = {
        count: filters.count || 300,
        page: filters.page || 1,
      };

      if (filters.startDate) params.start_date = filters.startDate;
      if (filters.endDate) params.end_date = filters.endDate;

      const response = await this.client.get(
        `/transactions/${this.companyId}`,
        { 
          params,
          headers: this.getAuthHeaders()
        }
      );

      return response.data;
    } catch (error: any) {
      console.error("[YClients] Error fetching sales:", error.response?.data || error.message);
      throw error;
    }
  }

  // Нормализация записи о транзакции/продаже из /storages/transactions API
  // Конвертирует ISO8601 даты в unix timestamps для совместимости с БД
  private normalizeSaleRecord(sale: any, companyId: number): any {
    // Функция конвертации значения в unix timestamp
    const convertToTimestamp = (value: any): number => {
      if (typeof value === 'number') return value;
      if (typeof value === 'string') {
        // Обработка ISO8601 дат (например: "2025-11-04T21:30:00+0400")
        const timestamp = Math.floor(new Date(value).getTime() / 1000);
        return isNaN(timestamp) ? Math.floor(Date.now() / 1000) : timestamp;
      }
      return Math.floor(Date.now() / 1000);
    };

    const date = convertToTimestamp(sale.create_date || sale.date || sale.datetime);
    const datetime = convertToTimestamp(sale.create_date || sale.datetime || sale.date);

    // Конвертация cost и amount в числа (могут приходить как строки)
    const cost = typeof sale.cost === 'string' ? parseFloat(sale.cost) : (sale.cost || 0);
    const amount = typeof sale.amount === 'string' ? parseInt(sale.amount) : (sale.amount || 1);

    // Извлекаем данные о товаре из объекта good
    const goodTitle = sale.good?.title || sale.title || sale.good_title || 'Неизвестный товар';
    const goodId = sale.good?.good_id || sale.good_id || null;

    // Извлекаем master_id из объекта master или напрямую из поля
    const masterId = sale.master?.id || sale.master_id || sale.user_id || null;

    return {
      transactionId: sale.id,
      companyId,
      clientId: sale.client?.id || sale.client_id || null,
      masterId,
      createdUserId: sale.user_id || sale.created_user_id || null,
      goodId,
      goodTitle,
      cost,
      amount,
      isSubscription: !!(sale.loyalty_abonement_id && sale.loyalty_abonement_id > 0),
      isCertificate: !!(sale.loyalty_certificate_id && sale.loyalty_certificate_id > 0),
      loyaltyAbonementId: sale.loyalty_abonement_id || null,
      loyaltyCertificateId: sale.loyalty_certificate_id || null,
      paymentType: sale.payment_method || sale.payment_type || null,
      date,
      datetime,
      fullData: sale,
      updatedAt: new Date(),
    };
  }

  // Загрузить продажи за диапазон дат с автоматической пагинацией и SSE прогрессом
  async loadSalesRange(
    startDate: string, 
    endDate: string,
    companyId?: number,
    onProgress?: (data: { loaded: number; total: number; percentage: number; currentPage: number }) => void
  ): Promise<{
    pagesLoaded: number;
    totalSales: number;
    dateRange: { startDate: string; endDate: string };
  }> {
    try {
      const targetCompanyId = companyId || parseInt(this.companyId as string);
      
      if (!Number.isFinite(targetCompanyId) || targetCompanyId <= 0) {
        throw new Error(`Invalid company ID: ${targetCompanyId}`);
      }
      
      console.log(`[YClients Sales] Starting load for ${startDate} to ${endDate}, company ${targetCompanyId}`);

      if (!this.userToken) {
        console.log("[YClients Sales] Waiting for User Token initialization...");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      let page = 1;
      let totalSales = 0;
      const pageSize = 500; // Лимит YClients API для storages/transactions

      // Первый запрос для определения общего количества
      const firstParams = {
        start_date: startDate,
        end_date: endDate,
        page: 1,
        count: pageSize,
      };

      const firstResponse = await this.client.get(
        `/storages/transactions/${targetCompanyId}`,
        { 
          params: firstParams,
          headers: {
            ...this.getAuthHeaders(),
            'Accept': 'application/vnd.yclients.v2+json',
          }
        }
      );

      if (!firstResponse.data.success || !firstResponse.data.data) {
        console.log(`[YClients Sales] No sales data found`);
        return {
          pagesLoaded: 0,
          totalSales: 0,
          dateRange: { startDate, endDate },
        };
      }

      const estimatedTotal = firstResponse.data.meta?.total_count || firstResponse.data.data.length;
      console.log(`[YClients Sales] Estimated total: ${estimatedTotal} sales`);

      // Обрабатываем первую страницу
      const firstSales = firstResponse.data.data;
      console.log(`[YClients Sales] Page ${page} loaded ${firstSales.length} transactions`);

      // Фильтруем только продажи товаров (исключаем MULTICARD и нулевую стоимость)
      const filteredSales = firstSales.filter((t: any) => 
        t.cost > 0 && 
        t.type === 'Продажа товара' &&
        (!t.good?.title || t.good.title.indexOf('MULTICARD') === -1)
      );
      console.log(`[YClients Sales] Filtered to ${filteredSales.length} product sales (excluded MULTICARD and zero cost)`);

      const normalizedFirstSales = filteredSales.map((s: any) => this.normalizeSaleRecord(s, targetCompanyId));
      
      await storage.saveSales(normalizedFirstSales);
      totalSales += filteredSales.length;

      // Отправляем прогресс
      if (onProgress) {
        const percentage = estimatedTotal > 0 ? Math.round((totalSales / estimatedTotal) * 100) : 100;
        onProgress({ loaded: totalSales, total: estimatedTotal, percentage, currentPage: page });
      }

      // Если все данные на первой странице - завершаем
      const allDataOnFirstPage = firstSales.length < pageSize;
      
      if (!allDataOnFirstPage) {
        page++;

        // Загружаем остальные страницы
        while (true) {
          console.log(`[YClients Sales] Loading page ${page}...`);

          // Задержка 200ms между запросами (5 запросов в секунду)
          await new Promise(resolve => setTimeout(resolve, 200));

          const params = {
            start_date: startDate,
            end_date: endDate,
            page,
            count: pageSize,
          };

          const response = await this.client.get(
            `/storages/transactions/${targetCompanyId}`,
            { 
              params,
              headers: {
                ...this.getAuthHeaders(),
                'Accept': 'application/vnd.yclients.v2+json',
              }
            }
          );

          if (!response.data.success || !response.data.data || response.data.data.length === 0) {
            console.log(`[YClients Sales] Page ${page} returned no data, stopping`);
            break;
          }

          const sales = response.data.data;
          console.log(`[YClients Sales] Page ${page} loaded ${sales.length} transactions`);

          // Фильтруем только продажи товаров
          const filteredSales = sales.filter((t: any) => 
            t.cost > 0 && 
            t.type === 'Продажа товара' &&
            (!t.good?.title || t.good.title.indexOf('MULTICARD') === -1)
          );
          console.log(`[YClients Sales] Filtered to ${filteredSales.length} product sales`);

          const normalizedSales = filteredSales.map((s: any) => this.normalizeSaleRecord(s, targetCompanyId));
          await storage.saveSales(normalizedSales);
          totalSales += filteredSales.length;

          // Отправляем прогресс
          if (onProgress) {
            const percentage = estimatedTotal > 0 ? Math.round((totalSales / estimatedTotal) * 100) : 100;
            onProgress({ loaded: totalSales, total: estimatedTotal, percentage, currentPage: page });
          }

          // Последняя страница
          if (sales.length < pageSize) {
            console.log(`[YClients Sales] Page ${page} returned ${sales.length} < ${pageSize}, last page reached`);
            break;
          }

          page++;
        }
      } else {
        console.log(`[YClients Sales] All data loaded on first page`);
      }

      console.log(`[YClients Sales] Completed! Loaded ${page} pages, ${totalSales} total sales for ${startDate} to ${endDate}`);

      return {
        pagesLoaded: page,
        totalSales,
        dateRange: { startDate, endDate },
      };
    } catch (error: any) {
      console.error("[YClients Sales] Error loading sales range:", error.response?.data || error.message);
      throw error;
    }
  }

  async getStats(): Promise<DashboardStats> {
    try {
      // Получаем записи напрямую из БД (без автоматической загрузки из API)
      const dbBookings = await storage.getBookings({});
      const bookings = dbBookings.map(b => b.fullData as unknown as BookingRecord);

      const now = new Date();
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000;
      const todayEnd = todayStart + 86400;

      const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay()).getTime() / 1000;
      const weekEnd = weekStart + 604800;

      const stats = {
        totalBookings: bookings.length,
        waitingBookings: 0,
        attendedBookings: 0,
        noShowBookings: 0,
        confirmedBookings: 0,
        todayBookings: 0,
        thisWeekBookings: 0,
        subscriptionBookings: 0,
        cashBookings: 0,
        mixedBookings: 0,
        unpaidBookings: 0,
        totalCashRevenue: 0,
        totalUnpaidAmount: 0,
      };

      bookings.forEach(booking => {
        const status = getBookingStatus(booking);
        const paymentType = getPaymentType(booking);
        
        if (status === 'waiting') stats.waitingBookings++;
        if (status === 'attended') stats.attendedBookings++;
        if (status === 'no-show') stats.noShowBookings++;
        if (status === 'confirmed') stats.confirmedBookings++;
        
        if (booking.datetime >= todayStart && booking.datetime < todayEnd) {
          stats.todayBookings++;
        }
        
        if (booking.datetime >= weekStart && booking.datetime < weekEnd) {
          stats.thisWeekBookings++;
        }
        
        // Payment statistics
        if (paymentType === 'subscription') stats.subscriptionBookings++;
        if (paymentType === 'cash') stats.cashBookings++;
        if (paymentType === 'mixed') stats.mixedBookings++;
        if (paymentType === 'unpaid') stats.unpaidBookings++;
        
        // Revenue calculation
        if (paymentType === 'cash' || paymentType === 'mixed') {
          const revenue = calculatePaymentAmount(booking.services || []);
          stats.totalCashRevenue += revenue;
        }
        
        // Unpaid amount calculation - используем cost_to_pay и конвертируем из копеек в рубли
        if (paymentType === 'unpaid') {
          const unpaidAmount = calculatePaymentAmount(booking.services || []);
          stats.totalUnpaidAmount += unpaidAmount;
        }
      });

      return stats;
    } catch (error) {
      console.error("Error calculating stats:", error);
      return {
        totalBookings: 0,
        waitingBookings: 0,
        attendedBookings: 0,
        noShowBookings: 0,
        confirmedBookings: 0,
        todayBookings: 0,
        thisWeekBookings: 0,
        subscriptionBookings: 0,
        cashBookings: 0,
        mixedBookings: 0,
        unpaidBookings: 0,
        totalCashRevenue: 0,
        totalUnpaidAmount: 0,
      };
    }
  }

  // Загрузить ВСЕ записи за вчера с использованием пагинации
  async backfillYesterday(): Promise<{
    pagesLoaded: number;
    totalBookings: number;
    dateRange: { startDate: string; endDate: string };
  }> {
    try {
      const { startDate, endDate, startTimestamp, endTimestamp } = getYesterdayRange();
      console.log(`[YClients Backfill] Starting backfill for yesterday: ${startDate} (${new Date(startTimestamp * 1000).toISOString()})`);

      // Ждем получения User Token если еще не готов
      if (!this.userToken) {
        console.log("[YClients] Waiting for User Token initialization...");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      let page = 1;
      let totalBookings = 0;
      const pageSize = 300; // Максимум на страницу
      const allBookings: BookingRecord[] = [];

      // Загружаем страницы пока есть данные
      while (true) {
        console.log(`[YClients Backfill] Loading page ${page}...`);

        const params = {
          start_date: startDate,
          end_date: endDate,
          page,
          count: pageSize,
        };

        const response = await this.client.get<YClientsApiResponse<BookingRecord[]>>(
          `/records/${this.companyId}`,
          { 
            params,
            headers: this.getAuthHeaders()
          }
        );

        if (!response.data.success || !response.data.data || response.data.data.length === 0) {
          console.log(`[YClients Backfill] Page ${page} returned no data, stopping`);
          break;
        }

        const bookings = response.data.data;
        console.log(`[YClients Backfill] Page ${page} loaded ${bookings.length} bookings`);

        // Нормализуем данные (конвертируем строковые даты в timestamps)
        const targetCompanyId = parseInt(this.companyId, 10);
        const normalizedBookings = bookings.map(b => this.normalizeBookingRecord(b, targetCompanyId));
        allBookings.push(...normalizedBookings);

        // Сохраняем в БД
        await storage.upsertBookings(normalizedBookings);
        totalBookings += bookings.length;

        // Если получили меньше чем запрашивали - это последняя страница
        if (bookings.length < pageSize) {
          console.log(`[YClients Backfill] Page ${page} returned ${bookings.length} < ${pageSize}, last page reached`);
          break;
        }

        page++;

        // Небольшая задержка между запросами для rate limiting
        await new Promise(resolve => setTimeout(resolve, 500));
      }

      console.log(`[YClients Backfill] Completed! Loaded ${page} pages, ${totalBookings} total bookings`);

      return {
        pagesLoaded: page,
        totalBookings,
        dateRange: { startDate, endDate },
      };
    } catch (error) {
      console.error("[YClients Backfill] Error during backfill:", error);
      throw new Error("Failed to backfill yesterday's bookings");
    }
  }

  // Загрузить ВСЕ записи за выбранную дату с использованием пагинации
  // ВАЖНО: Использует UPSERT - обновляет существующие записи и добавляет новые
  async backfillDate(date: string): Promise<{
    pagesLoaded: number;
    totalBookings: number;
    dateRange: { startDate: string; endDate: string };
  }> {
    try {
      const { startDate, endDate } = getDateRange(date);
      console.log(`[YClients Backfill] Starting backfill for ${startDate}`);

      // Ждем получения User Token если еще не готов
      if (!this.userToken) {
        console.log("[YClients] Waiting for User Token initialization...");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      let page = 1;
      let totalBookings = 0;
      const pageSize = 300; // Максимум на страницу
      const allBookings: BookingRecord[] = [];

      // Загружаем страницы пока есть данные
      while (true) {
        console.log(`[YClients Backfill] Loading page ${page}...`);

        const params = {
          start_date: startDate,
          end_date: endDate,
          page,
          count: pageSize,
        };

        const response = await this.client.get<YClientsApiResponse<BookingRecord[]>>(
          `/records/${this.companyId}`,
          { 
            params,
            headers: this.getAuthHeaders()
          }
        );

        if (!response.data.success || !response.data.data || response.data.data.length === 0) {
          console.log(`[YClients Backfill] Page ${page} returned no data, stopping`);
          break;
        }

        const bookings = response.data.data;
        console.log(`[YClients Backfill] Page ${page} loaded ${bookings.length} bookings`);

        // Нормализуем данные (конвертируем строковые даты в timestamps)
        const targetCompanyId = parseInt(this.companyId, 10);
        const normalizedBookings = bookings.map(b => this.normalizeBookingRecord(b, targetCompanyId));
        allBookings.push(...normalizedBookings);

        // Сохраняем в БД
        await storage.upsertBookings(normalizedBookings);
        totalBookings += bookings.length;

        // Если получили меньше чем запрашивали - это последняя страница
        if (bookings.length < pageSize) {
          console.log(`[YClients Backfill] Page ${page} returned ${bookings.length} < ${pageSize}, last page reached`);
          break;
        }

        page++;

        // Небольшая задержка между запросами для rate limiting
        await new Promise(resolve => setTimeout(resolve, 500));
      }

      console.log(`[YClients Backfill] Completed! Loaded ${page} pages, ${totalBookings} total bookings for ${startDate}`);

      return {
        pagesLoaded: page,
        totalBookings,
        dateRange: { startDate, endDate },
      };
    } catch (error) {
      console.error("[YClients Backfill] Error during backfill:", error);
      throw new Error(`Failed to backfill bookings for ${date}`);
    }
  }

  // Проверить наличие записей за дату в БД
  async checkDateStatus(date: string): Promise<{
    hasData: boolean;
    count: number;
    dateString: string;
  }> {
    try {
      const { startTimestamp, endTimestamp } = getDateRange(date);
      
      // Проверяем наличие записей в БД за эту дату
      const bookings = await storage.getBookings({
        startDate: startTimestamp,
        endDate: endTimestamp,
      });

      return {
        hasData: bookings.length > 0,
        count: bookings.length,
        dateString: date,
      };
    } catch (error) {
      console.error(`[YClients] Error checking date status for ${date}:`, error);
      return {
        hasData: false,
        count: 0,
        dateString: date,
      };
    }
  }

  // Загрузить записи для ВСЕХ филиалов последовательно
  async loadBookingsRangeForAllBranches(
    startDate: string,
    endDate: string,
    onProgress?: (data: { 
      currentBranch: string;
      branchIndex: number;
      totalBranches: number;
      loaded: number; 
      total: number; 
      percentage: number; 
      currentPage: number;
      overallLoaded: number;
    }) => void
  ): Promise<{
    totalBookings: number;
    dateRange: { startDate: string; endDate: string };
    branchResults: Array<{ branchId: number; branchName: string; bookingsLoaded: number; success: boolean; error?: string }>;
  }> {
    try {
      // Получаем список всех компаний из БД
      const companies = await storage.getAllCompanies();
      console.log(`[YClients Multi-Branch] Loading data for ${companies.length} branches from ${startDate} to ${endDate}`);

      let overallTotalBookings = 0;
      const branchResults: Array<{ branchId: number; branchName: string; bookingsLoaded: number; success: boolean; error?: string }> = [];

      // Загружаем данные последовательно для каждого филиала
      for (let i = 0; i < companies.length; i++) {
        const company = companies[i];
        const branchName = company.shortTitle || company.title;
        
        console.log(`[YClients Multi-Branch] [${i + 1}/${companies.length}] Loading branch: ${branchName} (ID: ${company.id})`);

        let retryCount = 0;
        const maxRetries = 3;
        let branchSuccess = false;
        let branchBookings = 0;
        let branchError: string | undefined;

        // Retry логика с exponential backoff
        while (retryCount < maxRetries && !branchSuccess) {
          try {
            // Задержка перед запросом (кроме первой попытки)
            if (retryCount > 0) {
              const backoffDelay = Math.min(1000 * Math.pow(2, retryCount), 10000); // 2s, 4s, 8s max
              console.log(`[YClients Multi-Branch] Retry ${retryCount}/${maxRetries} for ${branchName}, waiting ${backoffDelay}ms...`);
              await new Promise(resolve => setTimeout(resolve, backoffDelay));
            } else if (i > 0) {
              // Задержка между филиалами (1.5 секунды)
              await new Promise(resolve => setTimeout(resolve, 1500));
            }

            // Загружаем данные для филиала
            const result = await this.loadBookingsRange(
              startDate,
              endDate,
              (progressData) => {
                // Передаем прогресс с дополнительной информацией о текущем филиале
                if (onProgress) {
                  onProgress({
                    currentBranch: branchName,
                    branchIndex: i + 1,
                    totalBranches: companies.length,
                    loaded: progressData.loaded,
                    total: progressData.total,
                    percentage: progressData.percentage,
                    currentPage: progressData.currentPage,
                    overallLoaded: overallTotalBookings + progressData.loaded,
                  });
                }
              },
              company.id
            );

            branchSuccess = true;
            branchBookings = result.totalBookings;
            overallTotalBookings += branchBookings;

            console.log(`[YClients Multi-Branch] ✓ ${branchName}: ${branchBookings} bookings loaded`);

          } catch (error: any) {
            retryCount++;
            branchError = error.message || 'Unknown error';
            console.error(`[YClients Multi-Branch] ✗ ${branchName} attempt ${retryCount}/${maxRetries} failed:`, branchError);

            if (retryCount >= maxRetries) {
              console.error(`[YClients Multi-Branch] ✗ ${branchName} failed after ${maxRetries} attempts, skipping`);
            }
          }
        }

        branchResults.push({
          branchId: company.id,
          branchName,
          bookingsLoaded: branchBookings,
          success: branchSuccess,
          error: branchSuccess ? undefined : branchError,
        });
      }

      const successfulBranches = branchResults.filter(r => r.success).length;
      console.log(`[YClients Multi-Branch] Completed! ${successfulBranches}/${companies.length} branches loaded, ${overallTotalBookings} total bookings`);

      return {
        totalBookings: overallTotalBookings,
        dateRange: { startDate, endDate },
        branchResults,
      };

    } catch (error) {
      console.error("[YClients Multi-Branch] Error during multi-branch load:", error);
      throw new Error("Failed to load bookings for all branches");
    }
  }

  // Загрузить все записи за диапазон дат с пагинацией (принудительно из API)
  async loadBookingsRange(
    startDate: string, 
    endDate: string,
    onProgress?: (data: { loaded: number; total: number; percentage: number; currentPage: number }) => void,
    companyId?: number
  ): Promise<{
    pagesLoaded: number;
    totalBookings: number;
    dateRange: { startDate: string; endDate: string };
  }> {
    try {
      const targetCompanyId = companyId || parseInt(this.companyId, 10);
      console.log(`[YClients Load Range] Starting load for ${startDate} to ${endDate}, companyId: ${targetCompanyId}`);

      // Ждем получения User Token если еще не готов
      if (!this.userToken) {
        console.log("[YClients] Waiting for User Token initialization...");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      let page = 1;
      let totalBookings = 0;
      const pageSize = 300; // Максимум на страницу
      const allBookingIds: number[] = []; // Собираем все ID для удаления отсутствующих

      // Сначала делаем запрос чтобы узнать общее количество
      const firstParams = {
        start_date: startDate,
        end_date: endDate,
        page: 1,
        count: pageSize,
      };

      const firstResponse = await this.client.get<YClientsApiResponse<BookingRecord[]>>(
        `/records/${targetCompanyId}`,
        { 
          params: firstParams,
          headers: this.getAuthHeaders()
        }
      );

      if (!firstResponse.data.success || !firstResponse.data.data) {
        console.log(`[YClients Load Range] No data found`);
        return {
          pagesLoaded: 0,
          totalBookings: 0,
          dateRange: { startDate, endDate },
        };
      }

      // Получаем общее количество из meta или оцениваем
      const estimatedTotal = firstResponse.data.meta?.total_count || firstResponse.data.data.length;
      console.log(`[YClients Load Range] Estimated total: ${estimatedTotal} bookings`);

      // Обрабатываем первую страницу
      const firstBookings = firstResponse.data.data;
      console.log(`[YClients Load Range] Page ${page} loaded ${firstBookings.length} bookings`);

      const normalizedFirstBookings = firstBookings.map(b => this.normalizeBookingRecord(b, targetCompanyId));
      await storage.upsertBookings(normalizedFirstBookings);
      totalBookings += firstBookings.length;
      allBookingIds.push(...firstBookings.map(b => b.id));

      // Отправляем прогресс для первой страницы
      if (onProgress) {
        const percentage = estimatedTotal > 0 ? Math.round((totalBookings / estimatedTotal) * 100) : 100;
        onProgress({ loaded: totalBookings, total: estimatedTotal, percentage, currentPage: page });
      }

      // Если первая страница содержит все данные - не загружаем остальные страницы
      const allDataOnFirstPage = firstBookings.length < pageSize;
      
      if (!allDataOnFirstPage) {
        page++;

        // Загружаем оставшиеся страницы
        while (true) {
          console.log(`[YClients Load Range] Loading page ${page}...`);

          // Небольшая задержка между запросами для rate limiting
          await new Promise(resolve => setTimeout(resolve, 500));

          const params = {
            start_date: startDate,
            end_date: endDate,
            page,
            count: pageSize,
          };

          const response = await this.client.get<YClientsApiResponse<BookingRecord[]>>(
            `/records/${targetCompanyId}`,
            { 
              params,
              headers: this.getAuthHeaders()
            }
          );

          if (!response.data.success || !response.data.data || response.data.data.length === 0) {
            console.log(`[YClients Load Range] Page ${page} returned no data, stopping`);
            break;
          }

          const bookings = response.data.data;
          console.log(`[YClients Load Range] Page ${page} loaded ${bookings.length} bookings`);

          // Нормализуем данные (конвертируем строковые даты в timestamps)
          const normalizedBookings = bookings.map(b => this.normalizeBookingRecord(b, targetCompanyId));

          // Сохраняем в БД
          await storage.upsertBookings(normalizedBookings);
          totalBookings += bookings.length;
          allBookingIds.push(...bookings.map(b => b.id));

          // Отправляем прогресс
          if (onProgress) {
            const percentage = estimatedTotal > 0 ? Math.round((totalBookings / estimatedTotal) * 100) : 100;
            onProgress({ loaded: totalBookings, total: estimatedTotal, percentage, currentPage: page });
          }

          // Если получили меньше чем запрашивали - это последняя страница
          if (bookings.length < pageSize) {
            console.log(`[YClients Load Range] Page ${page} returned ${bookings.length} < ${pageSize}, last page reached`);
            break;
          }

          page++;
        }
      } else {
        console.log(`[YClients Load Range] All data loaded on first page`);
      }

      console.log(`[YClients Load Range] Completed! Loaded ${page} pages, ${totalBookings} total bookings for ${startDate} to ${endDate}`);

      // Удаляем из БД записи которых больше нет в API (перенесённые/удалённые)
      const { startTimestamp, endTimestamp } = getDateRange(startDate);
      // Для диапазона дат берём endTimestamp от endDate
      const endRange = getDateRange(endDate);
      const deletedCount = await storage.deleteBookingsNotInList(
        targetCompanyId,
        startTimestamp,
        endRange.endTimestamp,
        allBookingIds
      );
      if (deletedCount > 0) {
        console.log(`[YClients Load Range] Cleaned up ${deletedCount} stale bookings from DB`);
      }

      // АВТОМАТИЧЕСКОЕ ИЗВЛЕЧЕНИЕ ТОВАРНЫХ ТРАНЗАКЦИЙ из загруженных bookings
      console.log(`[YClients Load Range] Extracting goods transactions from loaded bookings...`);
      try {
        // Получаем все bookings за период из БД (они только что сохранены)
        const { startTimestamp, endTimestamp } = getDateRange(startDate);
        const dbBookings = await storage.getBookings({
          startDate: startTimestamp,
          endDate: endTimestamp,
        });
        
        // Извлекаем fullData и передаем в метод извлечения
        const bookingsData = dbBookings.map(b => b.fullData);
        await this.extractAndSaveGoodsTransactions(bookingsData);
        console.log(`[YClients Load Range] Goods transactions extracted successfully`);
      } catch (goodsError) {
        console.error(`[YClients Load Range] Failed to extract goods transactions:`, goodsError);
        // Не прерываем выполнение - товары опциональны
      }

      return {
        pagesLoaded: page,
        totalBookings,
        dateRange: { startDate, endDate },
      };
    } catch (error) {
      console.error("[YClients Load Range] Error during load:", error);
      throw new Error(`Failed to load bookings for range ${startDate} to ${endDate}`);
    }
  }

  // Обновить статус записи (attendance) через YClients API
  // attendance: 0 = waiting, 1 = attended, -1 = no-show, 2 = confirmed
  async updateRecordAttendance(recordId: number, companyId: number, attendance: number): Promise<BookingRecord> {
    try {
      console.log(`[YClients] Updating record ${recordId} attendance to ${attendance} for company ${companyId}`);
      
      if (!this.userToken) {
        console.log("[YClients] Waiting for User Token initialization...");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      // First, get the current booking data from DB to include required fields
      const existingBooking = await storage.getBooking(recordId);
      if (!existingBooking) {
        throw new Error(`Booking ${recordId} not found in database`);
      }

      // Deep clone the full booking data to preserve all fields including resource_instance_ids
      const fullData = existingBooking.fullData as any;
      const updatePayload = JSON.parse(JSON.stringify(fullData));
      
      // Update attendance
      updatePayload.attendance = attendance;
      
      // save_if_busy bypasses time conflict validation (needed when updating existing records)
      updatePayload.save_if_busy = true;
      
      // Convert datetime from Unix timestamp to string format if needed
      // YClients stores datetime as Unix timestamp in UTC, but API expects local time for the branch
      if (typeof updatePayload.datetime === 'number') {
        // Get timezone offset for this company from DB (default to 3 = Moscow)
        const company = await storage.getCompanyById(companyId);
        const timezoneOffset = company?.timezoneOffset ?? 3;
        
        // Add timezone offset (e.g., 3 hours for Moscow, 5 hours for Ufa)
        const offsetMs = timezoneOffset * 60 * 60 * 1000;
        const date = new Date(updatePayload.datetime * 1000 + offsetMs);
        const year = date.getUTCFullYear();
        const month = String(date.getUTCMonth() + 1).padStart(2, '0');
        const day = String(date.getUTCDate()).padStart(2, '0');
        const hours = String(date.getUTCHours()).padStart(2, '0');
        const minutes = String(date.getUTCMinutes()).padStart(2, '0');
        const seconds = String(date.getUTCSeconds()).padStart(2, '0');
        updatePayload.datetime = `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
        console.log(`[YClients] Using timezone offset UTC+${timezoneOffset} for company ${companyId}`);
      }

      console.log(`[YClients] Sending full payload with attendance=${attendance}, datetime=${updatePayload.datetime}`);

      const response = await this.client.put<YClientsApiResponse<BookingRecord>>(
        `/record/${companyId}/${recordId}`,
        updatePayload,
        { headers: this.getAuthHeaders() }
      );

      if (!response.data.success) {
        throw new Error(response.data.meta?.message || "Failed to update record");
      }

      const updatedRecord = this.normalizeBookingRecord(response.data.data, companyId);
      
      // Сохраняем обновленную запись в БД
      await storage.upsertBookings([updatedRecord]);
      
      console.log(`[YClients] Record ${recordId} updated successfully`);
      return updatedRecord;
    } catch (error: any) {
      console.error(`[YClients] Error updating record ${recordId}:`, error.response?.data || error.message);
      throw new Error(error.response?.data?.meta?.message || error.message || "Failed to update record");
    }
  }

  // Перенести запись на новую дату/время
  async rescheduleRecord(recordId: number, companyId: number, newDatetime: string): Promise<BookingRecord> {
    try {
      console.log(`[YClients] Rescheduling record ${recordId} to ${newDatetime} for company ${companyId}`);
      
      if (!this.userToken) {
        console.log("[YClients] Waiting for User Token initialization...");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      const response = await this.client.put<YClientsApiResponse<BookingRecord>>(
        `/record/${companyId}/${recordId}`,
        { datetime: newDatetime },
        { headers: this.getAuthHeaders() }
      );

      if (!response.data.success) {
        throw new Error(response.data.meta?.message || "Failed to reschedule record");
      }

      const updatedRecord = this.normalizeBookingRecord(response.data.data, companyId);
      
      // Сохраняем обновленную запись в БД
      await storage.upsertBookings([updatedRecord]);
      
      console.log(`[YClients] Record ${recordId} rescheduled successfully`);
      return updatedRecord;
    } catch (error: any) {
      console.error(`[YClients] Error rescheduling record ${recordId}:`, error.response?.data || error.message);
      throw new Error(error.response?.data?.meta?.message || error.message || "Failed to reschedule record");
    }
  }

}

export const yclientsService = new YClientsService();
