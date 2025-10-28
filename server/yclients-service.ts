import axios, { AxiosInstance } from "axios";
import { BookingRecord, YClientsApiResponse, Staff, Service, BookingFilters, getBookingStatus } from "@shared/schema";
import { storage } from "./storage";

const YCLIENTS_API_BASE = "https://api.yclients.com/api/v1";
const TODAY_CACHE_MINUTES = 10; // Сегодняшние записи кэшируются на 10 минут

export class YClientsService {
  private client: AxiosInstance;
  private partnerToken: string;
  private userToken: string;
  private companyId: string;

  constructor() {
    this.partnerToken = process.env.YCLIENTS_PARTNER_TOKEN || "";
    this.userToken = process.env.YCLIENTS_USER_TOKEN || "";
    this.companyId = process.env.YCLIENTS_COMPANY_ID || "";

    if (!this.partnerToken || !this.userToken || !this.companyId) {
      console.error("YClients credentials not configured");
      console.error(`Partner Token: ${this.partnerToken ? 'set' : 'missing'}, User Token: ${this.userToken ? 'set' : 'missing'}, Company ID: ${this.companyId ? 'set' : 'missing'}`);
    }

    this.client = axios.create({
      baseURL: YCLIENTS_API_BASE,
      headers: {
        "Accept": "application/vnd.yclients.v2+json",
        "Authorization": `Bearer ${this.partnerToken}`,
        "User-Token": this.userToken,
        "Content-Type": "application/json",
      },
      timeout: 30000,
    });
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

      if (startDate) {
        params.start_date = startDate;
      } else {
        // Если не указана дата - загружаем последние 30 дней
        const thirtyDaysAgo = Math.floor((Date.now() - 30 * 24 * 60 * 60 * 1000) / 1000);
        params.start_date = thirtyDaysAgo;
      }

      if (endDate) {
        params.end_date = endDate;
      }

      if (filters.staffId) {
        params.staff_id = filters.staffId;
      }

      if (filters.clientId) {
        params.client_id = filters.clientId;
      }

      const response = await this.client.get<YClientsApiResponse<BookingRecord[]>>(
        `/records/${this.companyId}`,
        { params }
      );

      if (response.data.success && response.data.data.length > 0) {
        // Сохраняем все записи в БД
        console.log(`[YClients] Saving ${response.data.data.length} bookings to DB`);
        await storage.upsertBookings(response.data.data);
      }

      // Filter by status if needed (client-side filtering)
      let result = response.data;
      
      if (filters.status && filters.status !== 'all' && response.data.success) {
        const filteredData = response.data.data.filter(booking => {
          const status = getBookingStatus(booking);
          return status === filters.status;
        });
        
        result = {
          ...response.data,
          data: filteredData,
          meta: {
            ...response.data.meta,
            total_count: filteredData.length,
          },
        };
      }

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
      const response = await this.client.get<YClientsApiResponse<Staff[]>>(
        `/book_staff/${this.companyId}`
      );
      return response.data;
    } catch (error) {
      console.error("Error fetching staff from YClients:", error);
      throw new Error("Failed to fetch staff");
    }
  }

  async getServices(): Promise<YClientsApiResponse<Service[]>> {
    try {
      const response = await this.client.get<YClientsApiResponse<Service[]>>(
        `/book_services/${this.companyId}`
      );
      return response.data;
    } catch (error) {
      console.error("Error fetching services from YClients:", error);
      throw new Error("Failed to fetch services");
    }
  }

  async getStats(): Promise<{
    totalBookings: number;
    confirmedBookings: number;
    attendedBookings: number;
    cancelledBookings: number;
    todayBookings: number;
    thisWeekBookings: number;
  }> {
    try {
      // Получаем записи (используя умное кэширование)
      const response = await this.getBookings({ count: 300, page: 1 });
      const bookings = response.data || [];

      const now = new Date();
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000;
      const todayEnd = todayStart + 86400;

      const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay()).getTime() / 1000;
      const weekEnd = weekStart + 604800;

      const stats = {
        totalBookings: bookings.length,
        confirmedBookings: 0,
        attendedBookings: 0,
        cancelledBookings: 0,
        todayBookings: 0,
        thisWeekBookings: 0,
      };

      bookings.forEach(booking => {
        const status = getBookingStatus(booking);
        
        if (status === 'confirmed') stats.confirmedBookings++;
        if (status === 'attended') stats.attendedBookings++;
        if (status === 'cancelled') stats.cancelledBookings++;
        
        if (booking.datetime >= todayStart && booking.datetime < todayEnd) {
          stats.todayBookings++;
        }
        
        if (booking.datetime >= weekStart && booking.datetime < weekEnd) {
          stats.thisWeekBookings++;
        }
      });

      return stats;
    } catch (error) {
      console.error("Error calculating stats:", error);
      return {
        totalBookings: 0,
        confirmedBookings: 0,
        attendedBookings: 0,
        cancelledBookings: 0,
        todayBookings: 0,
        thisWeekBookings: 0,
      };
    }
  }
}

export const yclientsService = new YClientsService();
