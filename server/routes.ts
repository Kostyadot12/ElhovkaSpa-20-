import type { Express } from "express";
import { createServer, type Server } from "http";
import rateLimit from "express-rate-limit";
import { yclientsService } from "./yclients-service";
import { BookingFilters } from "@shared/schema";

// Rate limiters for different endpoint types
const generalLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30, // 30 requests per minute
  message: "Too many requests, please try again later.",
  standardHeaders: true,
  legacyHeaders: false,
});

const costlyLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10, // 10 requests per minute for expensive operations
  message: "Too many requests to this resource, please try again later.",
  standardHeaders: true,
  legacyHeaders: false,
});

export async function registerRoutes(app: Express): Promise<Server> {
  // Apply general rate limiter to all API routes
  app.use("/api", generalLimiter);
  
  // Backfill bookings for any date - загрузить ВСЕ записи за выбранную дату
  app.post("/api/bookings/backfill-date", async (req, res) => {
    try {
      const { date } = req.body;
      
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({
          success: false,
          message: "Invalid date format. Expected YYYY-MM-DD",
        });
      }

      console.log(`[API] Starting backfill for ${date}...`);
      const result = await yclientsService.backfillDate(date);
      
      res.json({
        success: true,
        pagesLoaded: result.pagesLoaded,
        totalBookings: result.totalBookings,
        dateRange: result.dateRange,
        message: `Successfully loaded ${result.totalBookings} bookings from ${result.pagesLoaded} pages for ${date}`,
      });
    } catch (error: any) {
      console.error("Error in /api/bookings/backfill-date:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to backfill bookings",
      });
    }
  });

  // Check if bookings are loaded for a specific date
  app.get("/api/bookings/date-status", async (req, res) => {
    try {
      const { date } = req.query;
      
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date as string)) {
        return res.status(400).json({
          success: false,
          message: "Invalid date format. Expected YYYY-MM-DD",
        });
      }

      const status = await yclientsService.checkDateStatus(date as string);
      res.json({
        success: true,
        ...status,
      });
    } catch (error: any) {
      console.error("Error in /api/bookings/date-status:", error);
      res.status(500).json({
        success: false,
        hasData: false,
        count: 0,
        dateString: req.query.date as string,
      });
    }
  });
  
  // Backfill yesterday's bookings - загрузить ВСЕ записи за вчера через пагинацию
  app.get("/api/bookings/backfill-yesterday", async (req, res) => {
    try {
      console.log("[API] Starting backfill for yesterday's bookings...");
      const result = await yclientsService.backfillYesterday();
      res.json({
        success: true,
        pagesLoaded: result.pagesLoaded,
        totalBookings: result.totalBookings,
        dateRange: result.dateRange,
        message: `Successfully loaded ${result.totalBookings} bookings from ${result.pagesLoaded} pages`,
      });
    } catch (error: any) {
      console.error("Error in /api/bookings/backfill-yesterday:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to backfill yesterday's bookings",
      });
    }
  });

  // Get recent bookings
  app.get("/api/bookings/recent", async (req, res) => {
    try {
      const count = req.query.count ? parseInt(req.query.count as string) : 10;
      const bookings = await yclientsService.getRecentBookings(count);
      res.json(bookings);
    } catch (error: any) {
      console.error("Error in /api/bookings/recent:", error);
      res.status(502).json([]);
    }
  });

  // Get bookings with filters (apply stricter rate limit for complex queries)
  app.get("/api/bookings", costlyLimiter, async (req, res) => {
    try {
      const filters: BookingFilters = {
        startDate: req.query.start_date as string | undefined,
        endDate: req.query.end_date as string | undefined,
        staffId: req.query.staff_id ? parseInt(req.query.staff_id as string) : undefined,
        clientId: req.query.client_id ? parseInt(req.query.client_id as string) : undefined,
        status: req.query.status as BookingFilters["status"] | undefined,
        paymentType: req.query.payment_type as BookingFilters["paymentType"] | undefined,
        page: req.query.page ? parseInt(req.query.page as string) : 1,
        count: req.query.count ? parseInt(req.query.count as string) : 50,
      };

      const result = await yclientsService.getBookings(filters);
      res.json(result);
    } catch (error: any) {
      console.error("Error in /api/bookings:", error);
      
      // Return appropriate error status
      res.status(502).json({
        success: false,
        data: [],
        meta: { message: error.message || "Unable to fetch bookings from YClients API" },
      });
    }
  });

  // Get statistics (apply stricter rate limit as it processes many bookings)
  app.get("/api/stats", costlyLimiter, async (req, res) => {
    try {
      const stats = await yclientsService.getStats();
      res.json(stats);
    } catch (error: any) {
      console.error("Error in /api/stats:", error);
      res.status(502).json({
        totalBookings: 0,
        confirmedBookings: 0,
        attendedBookings: 0,
        cancelledBookings: 0,
        todayBookings: 0,
        thisWeekBookings: 0,
      });
    }
  });

  // Get staff list
  app.get("/api/staff", async (req, res) => {
    try {
      const result = await yclientsService.getStaff();
      res.json(result);
    } catch (error: any) {
      console.error("Error in /api/staff:", error);
      res.status(502).json({
        success: false,
        data: [],
        meta: { message: "Failed to fetch staff" },
      });
    }
  });

  // Get services list
  app.get("/api/services", async (req, res) => {
    try {
      const result = await yclientsService.getServices();
      res.json(result);
    } catch (error: any) {
      console.error("Error in /api/services:", error);
      res.status(502).json({
        success: false,
        data: [],
        meta: { message: "Failed to fetch services" },
      });
    }
  });

  // ВРЕМЕННЫЙ endpoint для исследования goods_transactions
  app.get("/api/debug/goods-transactions", async (req, res) => {
    try {
      const { date } = req.query;
      const targetDate = date ? date as string : new Date().toISOString().split('T')[0];
      
      console.log(`[DEBUG] Fetching bookings for ${targetDate} to analyze goods_transactions`);
      
      // Загружаем записи за указанную дату
      const result = await yclientsService.getBookings({
        startDate: targetDate,
        endDate: targetDate,
        count: 1000,
      });

      // Фильтруем только записи с goods_transactions
      const bookingsWithGoods = result.data.filter((b: any) => 
        b.goods_transactions && b.goods_transactions.length > 0
      );

      console.log(`[DEBUG] Found ${bookingsWithGoods.length} bookings with goods_transactions out of ${result.data.length} total`);

      // Возвращаем детальную информацию
      res.json({
        success: true,
        date: targetDate,
        total_bookings: result.data.length,
        bookings_with_goods: bookingsWithGoods.length,
        examples: bookingsWithGoods.slice(0, 5).map((b: any) => ({
          id: b.id,
          staff_id: b.staff_id,
          staff_name: b.staff?.name,
          client_name: b.client?.name || b.clients?.[0]?.name,
          attendance: b.attendance,
          paid_full: b.paid_full,
          payment_type: b.payment_type,
          goods_transactions: b.goods_transactions,
          services: b.services?.map((s: any) => ({
            title: s.title,
            cost: s.cost,
            cost_to_pay: s.cost_to_pay,
          })),
        })),
      });
    } catch (error: any) {
      console.error("Error in /api/debug/goods-transactions:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to fetch goods transactions",
      });
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
