import axios, { AxiosInstance } from "axios";
import { BookingRecord, YClientsApiResponse, Staff, Service, BookingFilters, getBookingStatus, getPaymentType, calculatePaymentAmount, DashboardStats, StorageOperation } from "@shared/schema";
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
  private normalizeBookingRecord(booking: any): BookingRecord {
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
        const normalizedBookings = response.data.data.map(b => this.normalizeBookingRecord(b));
        
        // Сохраняем все записи в БД
        console.log(`[YClients] Saving ${normalizedBookings.length} bookings to DB`);
        await storage.upsertBookings(normalizedBookings);
      }

      // Нормализуем данные для возврата
      const normalizedData = response.data.success 
        ? response.data.data.map(b => this.normalizeBookingRecord(b))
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

  // Загрузить товарные операции (storage operations) за период
  async getStorageOperations(filters: {
    startDate: string; // YYYY-MM-DD
    endDate: string; // YYYY-MM-DD
    page?: number;
    count?: number;
  }): Promise<YClientsApiResponse<StorageOperation[]>> {
    try {
      // Ждем получения User Token если еще не готов
      if (!this.userToken) {
        console.log("[YClients] Waiting for User Token initialization...");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      const params: any = {
        start_date: filters.startDate,
        end_date: filters.endDate,
        page: filters.page || 1,
        count: filters.count || 300,
      };

      console.log(`[YClients] Loading storage operations: ${filters.startDate} to ${filters.endDate}, page ${params.page}`);

      const response = await this.client.get<YClientsApiResponse<StorageOperation[]>>(
        `/storage_operations/${this.companyId}`,
        { 
          params,
          headers: this.getAuthHeaders()
        }
      );

      console.log(`[YClients] Loaded ${response.data.data?.length || 0} storage operations`);
      return response.data;
    } catch (error: any) {
      console.error("Error fetching storage operations from YClients:", error?.response?.data || error.message);
      // Не бросаем ошибку - просто возвращаем пустой результат
      return {
        success: false,
        data: [],
        meta: {
          total_count: 0,
          message: error?.response?.data?.meta?.message || "Failed to fetch storage operations",
        },
      };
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
        const normalizedBookings = bookings.map(b => this.normalizeBookingRecord(b));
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
        const normalizedBookings = bookings.map(b => this.normalizeBookingRecord(b));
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

  // Загрузить все записи за диапазон дат с пагинацией (принудительно из API)
  async loadBookingsRange(
    startDate: string, 
    endDate: string,
    onProgress?: (data: { loaded: number; total: number; percentage: number; currentPage: number }) => void
  ): Promise<{
    pagesLoaded: number;
    totalBookings: number;
    dateRange: { startDate: string; endDate: string };
  }> {
    try {
      console.log(`[YClients Load Range] Starting load for ${startDate} to ${endDate}`);

      // Ждем получения User Token если еще не готов
      if (!this.userToken) {
        console.log("[YClients] Waiting for User Token initialization...");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      let page = 1;
      let totalBookings = 0;
      const pageSize = 300; // Максимум на страницу

      // Сначала делаем запрос чтобы узнать общее количество
      const firstParams = {
        start_date: startDate,
        end_date: endDate,
        page: 1,
        count: pageSize,
      };

      const firstResponse = await this.client.get<YClientsApiResponse<BookingRecord[]>>(
        `/records/${this.companyId}`,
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

      const normalizedFirstBookings = firstBookings.map(b => this.normalizeBookingRecord(b));
      await storage.upsertBookings(normalizedFirstBookings);
      totalBookings += firstBookings.length;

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
            `/records/${this.companyId}`,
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
          const normalizedBookings = bookings.map(b => this.normalizeBookingRecord(b));

          // Сохраняем в БД
          await storage.upsertBookings(normalizedBookings);
          totalBookings += bookings.length;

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

      // АВТОМАТИЧЕСКАЯ ЗАГРУЗКА ТОВАРНЫХ ОПЕРАЦИЙ за тот же период
      console.log(`[YClients Load Range] Starting storage operations load for same period...`);
      try {
        await this.loadStorageOperationsForRange(startDate, endDate);
        console.log(`[YClients Load Range] Storage operations loaded successfully`);
      } catch (storageError) {
        console.error(`[YClients Load Range] Failed to load storage operations:`, storageError);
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

  // Загрузить все товарные операции за диапазон дат с пагинацией
  private async loadStorageOperationsForRange(
    startDate: string, 
    endDate: string
  ): Promise<void> {
    try {
      let page = 1;
      let totalOperations = 0;
      const pageSize = 300;

      console.log(`[YClients Storage] Loading operations for ${startDate} to ${endDate}`);

      // Загружаем первую страницу
      const firstResponse = await this.getStorageOperations({
        startDate,
        endDate,
        page: 1,
        count: pageSize,
      });

      if (!firstResponse.success || !firstResponse.data || firstResponse.data.length === 0) {
        console.log(`[YClients Storage] No operations found for this period`);
        return;
      }

      // Конвертируем и сохраняем первую страницу
      const firstTransactions = this.convertStorageOperationsToTransactions(firstResponse.data);
      if (firstTransactions.length > 0) {
        await storage.upsertGoodsTransactions(firstTransactions);
        totalOperations += firstTransactions.length;
        console.log(`[YClients Storage] Page 1: saved ${firstTransactions.length} transactions`);
      }

      // Если все данные на первой странице - выходим
      if (firstResponse.data.length < pageSize) {
        console.log(`[YClients Storage] All operations loaded. Total: ${totalOperations}`);
        return;
      }

      // Загружаем остальные страницы
      page = 2;
      while (true) {
        await new Promise(resolve => setTimeout(resolve, 500)); // Rate limiting

        const response = await this.getStorageOperations({
          startDate,
          endDate,
          page,
          count: pageSize,
        });

        if (!response.success || !response.data || response.data.length === 0) {
          break;
        }

        const transactions = this.convertStorageOperationsToTransactions(response.data);
        if (transactions.length > 0) {
          await storage.upsertGoodsTransactions(transactions);
          totalOperations += transactions.length;
          console.log(`[YClients Storage] Page ${page}: saved ${transactions.length} transactions`);
        }

        if (response.data.length < pageSize) {
          break; // Последняя страница
        }

        page++;
      }

      console.log(`[YClients Storage] Completed! Total ${totalOperations} transactions saved`);
    } catch (error) {
      console.error("[YClients Storage] Error loading operations:", error);
      throw error;
    }
  }

  // Конвертировать StorageOperations в GoodsTransactions для сохранения в БД
  private convertStorageOperationsToTransactions(operations: StorageOperation[]): any[] {
    const transactions: any[] = [];

    for (const operation of operations) {
      // Для каждого товара в операции создаем транзакцию
      for (const item of operation.items || []) {
        const isSubscription = (item.loyalty_abonement_id && item.loyalty_abonement_id > 0) || false;
        const isCertificate = (item.loyalty_certificate_id && item.loyalty_certificate_id > 0) || false;

        // Парсим дату операции в timestamp
        const dateTimestamp = Math.floor(new Date(operation.create_date).getTime() / 1000);

        transactions.push({
          transactionId: item.id,
          bookingId: operation.record_id || 0, // Может быть null для прямых продаж
          staffId: 0, // У storage operations нет staff_id
          masterId: operation.master_id || null, // Администратор, выполнивший операцию
          createdUserId: operation.master_id || null,
          clientId: operation.client_id || null,
          goodId: item.good_id || null,
          title: item.good_title || "Неизвестный товар",
          cost: item.cost || 0,
          amount: item.amount || 0,
          isSubscription,
          isCertificate,
          loyaltyAbonementId: item.loyalty_abonement_id || 0,
          loyaltyCertificateId: item.loyalty_certificate_id || 0,
          date: dateTimestamp,
          fullData: operation, // Сохраняем всю операцию
        });
      }
    }

    return transactions;
  }
}

export const yclientsService = new YClientsService();
