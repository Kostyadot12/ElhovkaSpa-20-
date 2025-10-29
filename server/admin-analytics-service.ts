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
 * 
 * ВАЖНО: 
 * - staffId = мастер, оказывающий услугу
 * - createdUserId = администратор, работающий с записью (создает, меняет статус, продает абонементы)
 */

interface AdminData {
  adminId: number; // ID администратора (created_user_id из YClients API)
  adminName: string;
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

      // 4. Создать кэш имён администраторов из всех bookings
      const adminNamesCache = new Map<number, string>();
      for (const booking of bookings) {
        if (booking.createdUserId) {
          const name = this.getAdminName(booking);
          adminNamesCache.set(booking.createdUserId, name);
        }
      }

      // 4a. Собрать данные по администраторам
      const adminDataMap = new Map<number, AdminData>();

      // 4b. Собрать potential клиентов для каждого администратора
      for (const booking of bookings) {
        // Potential: клиент пришел (attendance = 1) И оплатил деньгами (paymentType = 'cash')
        // Это значит клиент пришел БЕЗ абонемента
        // ВАЖНО: используем createdUserId (администратор), а не staffId (мастер)
        if (booking.attendance === 1 && booking.paymentType === 'cash' && booking.clientId && booking.createdUserId) {
          const adminId = booking.createdUserId;
          
          if (!adminDataMap.has(adminId)) {
            // Получить имя администратора из fullData
            const adminName = this.getAdminName(booking);
            adminDataMap.set(adminId, {
              adminId,
              adminName,
              potentialClientIds: new Set(),
              soldTransactions: [],
            });
          }

          const adminData = adminDataMap.get(adminId)!;
          adminData.potentialClientIds.add(booking.clientId);
        }
      }

      // 4c. Добавить проданные абонементы для каждого администратора
      for (const transaction of salesTransactions) {
        const clientId = transaction.clientId;
        // ИСПОЛЬЗУЕМ masterId - администратор, который продал абонемент
        const adminId = transaction.masterId;
        
        // Пропустить транзакции без администратора или клиента
        if (!adminId || !clientId) continue;

        // Если администратор еще не в Map, создать запись
        if (!adminDataMap.has(adminId)) {
          const adminName = adminNamesCache.get(adminId) || `ID ${adminId}`;
          adminDataMap.set(adminId, {
            adminId,
            adminName,
            potentialClientIds: new Set(),
            soldTransactions: [],
          });
        }

        const adminData = adminDataMap.get(adminId)!;
        
        // ВАЖНО: Если клиент был в potential (пришел без абонемента),
        // то это конверсия - добавляем и транзакцию, и клиента
        if (adminData.potentialClientIds.has(clientId)) {
          adminData.soldTransactions.push(transaction);
        } else {
          // Клиент НЕ был в potential этого администратора
          // (возможно, запись создавал другой админ)
          // Но продажа всё равно засчитывается этому администратору
          // Добавляем клиента в potential (для корректного расчета конверсии)
          adminData.potentialClientIds.add(clientId);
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
          staffId: adminData.adminId, // Используем adminId (но поле называется staffId для обратной совместимости)
          staffName: adminData.adminName,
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
   * Администратор - это created_user, не staff (staff = мастер)
   */
  private getAdminName(booking: Booking): string {
    try {
      const fullData = booking.fullData as any;
      
      // Попробовать получить имя из created_user
      if (fullData?.created_user?.name) {
        return fullData.created_user.name;
      }
      
      // Fallback: если нет created_user, попробовать staff (на случай если данные неполные)
      if (fullData?.staff?.name) {
        return fullData.staff.name;
      }
      
      return `ID ${booking.createdUserId || booking.staffId}`;
    } catch {
      return `ID ${booking.createdUserId || booking.staffId}`;
    }
  }
}

export const adminAnalyticsService = new AdminAnalyticsService();
