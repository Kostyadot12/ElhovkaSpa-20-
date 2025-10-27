import axios, { AxiosInstance } from "axios";
import { BookingRecord, YClientsApiResponse, Staff, Service, BookingFilters, getBookingStatus } from "@shared/schema";
import { cacheService } from "./cache-service";

const YCLIENTS_API_BASE = "https://api.yclients.com/api/v1";

export class YClientsService {
  private client: AxiosInstance;
  private partnerToken: string;
  private companyId: string;

  constructor() {
    this.partnerToken = process.env.YCLIENTS_PARTNER_TOKEN || "";
    this.companyId = process.env.YCLIENTS_COMPANY_ID || "";

    if (!this.partnerToken || !this.companyId) {
      console.error("YClients credentials not configured");
    }

    this.client = axios.create({
      baseURL: YCLIENTS_API_BASE,
      headers: {
        "Accept": "application/vnd.yclients.v2+json",
        "Authorization": `Bearer ${this.partnerToken}`,
        "Content-Type": "application/json",
      },
      timeout: 30000,
    });
  }

  // Generate cache key from filters
  private generateCacheKey(prefix: string, filters?: BookingFilters): string {
    if (!filters) return prefix;
    
    const parts = [prefix];
    if (filters.startDate) parts.push(`sd:${filters.startDate}`);
    if (filters.endDate) parts.push(`ed:${filters.endDate}`);
    if (filters.staffId) parts.push(`st:${filters.staffId}`);
    if (filters.clientId) parts.push(`cl:${filters.clientId}`);
    if (filters.status) parts.push(`s:${filters.status}`);
    parts.push(`p:${filters.page || 1}`);
    parts.push(`c:${filters.count || 50}`);
    
    return parts.join(":");
  }

  async getBookings(filters: BookingFilters = {}): Promise<YClientsApiResponse<BookingRecord[]>> {
    try {
      // Check cache first
      const cacheKey = this.generateCacheKey("bookings", filters);
      const cachedData = cacheService.getBookings(cacheKey);
      
      if (cachedData) {
        console.log(`[YClients] Cache hit for ${cacheKey}`);
        return cachedData;
      }

      console.log(`[YClients] Cache miss for ${cacheKey}, fetching from API`);

      const params: Record<string, any> = {
        count: filters.count || 50,
        page: filters.page || 1,
      };

      if (filters.startDate) {
        params.start_date = filters.startDate;
      }

      if (filters.endDate) {
        params.end_date = filters.endDate;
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

      // Cache the result
      cacheService.setBookings(cacheKey, result);
      
      return result;
    } catch (error) {
      console.error("Error fetching bookings from YClients:", error);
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
      // Check cache first
      const cachedData = cacheService.getStaff();
      if (cachedData) {
        console.log("[YClients] Cache hit for staff");
        return cachedData;
      }

      console.log("[YClients] Cache miss for staff, fetching from API");
      const response = await this.client.get<YClientsApiResponse<Staff[]>>(
        `/book_staff/${this.companyId}`
      );
      
      // Cache the result
      cacheService.setStaff(response.data);
      
      return response.data;
    } catch (error) {
      console.error("Error fetching staff from YClients:", error);
      throw new Error("Failed to fetch staff");
    }
  }

  async getServices(): Promise<YClientsApiResponse<Service[]>> {
    try {
      // Check cache first
      const cachedData = cacheService.getServices();
      if (cachedData) {
        console.log("[YClients] Cache hit for services");
        return cachedData;
      }

      console.log("[YClients] Cache miss for services, fetching from API");
      const response = await this.client.get<YClientsApiResponse<Service[]>>(
        `/book_services/${this.companyId}`
      );
      
      // Cache the result
      cacheService.setServices(response.data);
      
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
      // Check cache first
      const cachedStats = cacheService.getStats();
      if (cachedStats) {
        console.log("[YClients] Cache hit for stats");
        return cachedStats;
      }

      console.log("[YClients] Cache miss for stats, calculating from bookings");
      
      // Get all bookings for statistics
      const response = await this.getBookings({ count: 200, page: 1 });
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

      // Cache the stats
      cacheService.setStats(stats);
      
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

  // Cache invalidation methods
  invalidateCache() {
    cacheService.invalidateBookings();
    console.log("[YClients] Cache invalidated");
  }
}

export const yclientsService = new YClientsService();
