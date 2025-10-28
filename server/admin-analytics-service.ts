import { storage } from "./storage";
import type { 
  AdminStats, 
  AdminAnalyticsSummary, 
  AdminAnalyticsResponse,
  Booking,
  GoodsTransaction 
} from "@shared/schema";

/**
 * Администратор Analytics Service
 * Анализирует эффективность администраторов в продаже абонементов walk-in клиентам
 */

interface AdminData {
  staffId: number;
  staffName: string;
  potentialClientIds: Set<number>; // Клиенты пришедшие БЕЗ абонемента
  soldTransactions: GoodsTransaction[]; // Проданные абонементы
}

export class AdminAnalyticsService {
  /**
   * Получить аналитику по администраторам за период
   */
  async getAdminAnalytics(
    startDate: number,
    endDate: number
  ): Promise<AdminAnalyticsResponse> {
    try {
      // 1. Получить все записи за период
      const bookings = await storage.getBookings({
        startDate,
        endDate,
      });

      // 2. Получить все транзакции продажи абонементов за период
      const subscriptionTransactions = await storage.getGoodsTransactions({
        startDate,
        endDate,
        isSubscription: true,
      });

      // 3. Отфильтровать транзакции - только продажи (amount > 0)
      const salesTransactions = subscriptionTransactions.filter(t => t.amount !== null && t.amount > 0);

      // 4. Собрать данные по администраторам
      const adminDataMap = new Map<number, AdminData>();

      // 4a. Собрать potential клиентов для каждого администратора
      for (const booking of bookings) {
        // Potential: клиент пришел (attendance = 1) И оплатил деньгами (paymentType = 'cash')
        // Это значит клиент пришел БЕЗ абонемента
        if (booking.attendance === 1 && booking.paymentType === 'cash' && booking.clientId) {
          const staffId = booking.staffId;
          
          if (!adminDataMap.has(staffId)) {
            // Получить имя администратора из fullData
            const staffName = this.getStaffName(booking);
            adminDataMap.set(staffId, {
              staffId,
              staffName,
              potentialClientIds: new Set(),
              soldTransactions: [],
            });
          }

          const adminData = adminDataMap.get(staffId)!;
          adminData.potentialClientIds.add(booking.clientId);
        }
      }

      // 4b. Добавить проданные абонементы для каждого администратора
      for (const transaction of salesTransactions) {
        const staffId = transaction.staffId;
        const clientId = transaction.clientId;

        // Проверить что этот клиент был в potential (пришел без абонемента)
        const adminData = adminDataMap.get(staffId);
        if (adminData && clientId && adminData.potentialClientIds.has(clientId)) {
          adminData.soldTransactions.push(transaction);
        }
      }

      // 5. Рассчитать метрики для каждого администратора
      const adminStats: AdminStats[] = [];
      let totalPotential = 0;
      let totalSold = 0;
      let totalRevenue = 0;

      for (const adminData of Array.from(adminDataMap.values())) {
        const potential = adminData.potentialClientIds.size;
        const sold = adminData.soldTransactions.length;
        const revenue = adminData.soldTransactions.reduce((sum: number, t: GoodsTransaction) => sum + (t.cost || 0), 0);
        const conversionRate = potential > 0 ? (sold / potential) * 100 : 0;
        const averageTicket = sold > 0 ? revenue / sold : 0;

        adminStats.push({
          staffId: adminData.staffId,
          staffName: adminData.staffName,
          potential,
          sold,
          conversionRate: Math.round(conversionRate * 100) / 100, // 2 знака после запятой
          revenue: Math.round(revenue),
          averageTicket: Math.round(averageTicket),
        });

        totalPotential += potential;
        totalSold += sold;
        totalRevenue += revenue;
      }

      // 6. Сортировать по revenue (desc)
      adminStats.sort((a, b) => b.revenue - a.revenue);

      // 7. Рассчитать общую статистику
      const summary: AdminAnalyticsSummary = {
        totalPotential,
        totalSold,
        conversionRate: totalPotential > 0 
          ? Math.round((totalSold / totalPotential) * 10000) / 100 
          : 0,
        totalRevenue: Math.round(totalRevenue),
        averageTicket: totalSold > 0 
          ? Math.round(totalRevenue / totalSold) 
          : 0,
      };

      return {
        success: true,
        summary,
        adminStats,
        dateRange: {
          startDate: new Date(startDate * 1000).toISOString(),
          endDate: new Date(endDate * 1000).toISOString(),
        },
      };
    } catch (error) {
      console.error('Admin analytics error:', error);
      throw error;
    }
  }

  /**
   * Извлечь имя администратора из booking.fullData
   */
  private getStaffName(booking: Booking): string {
    try {
      const fullData = booking.fullData as any;
      if (fullData?.staff?.name) {
        return fullData.staff.name;
      }
      return `ID ${booking.staffId}`;
    } catch {
      return `ID ${booking.staffId}`;
    }
  }
}

export const adminAnalyticsService = new AdminAnalyticsService();
