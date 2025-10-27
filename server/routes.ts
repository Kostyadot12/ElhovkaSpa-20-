import type { Express } from "express";
import { createServer, type Server } from "http";
import { yclientsService } from "./yclients-service";
import { BookingFilters } from "@shared/schema";

export async function registerRoutes(app: Express): Promise<Server> {
  // Get bookings with filters
  app.get("/api/bookings", async (req, res) => {
    try {
      const filters: BookingFilters = {
        startDate: req.query.start_date as string | undefined,
        endDate: req.query.end_date as string | undefined,
        staffId: req.query.staff_id ? parseInt(req.query.staff_id as string) : undefined,
        clientId: req.query.client_id ? parseInt(req.query.client_id as string) : undefined,
        status: req.query.status as BookingFilters["status"] | undefined,
        page: req.query.page ? parseInt(req.query.page as string) : 1,
        count: req.query.count ? parseInt(req.query.count as string) : 50,
      };

      const result = await yclientsService.getBookings(filters);
      res.json(result);
    } catch (error) {
      console.error("Error in /api/bookings:", error);
      res.status(500).json({
        success: false,
        data: [],
        meta: { message: "Failed to fetch bookings" },
      });
    }
  });

  // Get recent bookings
  app.get("/api/bookings/recent", async (req, res) => {
    try {
      const count = req.query.count ? parseInt(req.query.count as string) : 10;
      const bookings = await yclientsService.getRecentBookings(count);
      res.json(bookings);
    } catch (error) {
      console.error("Error in /api/bookings/recent:", error);
      res.status(500).json([]);
    }
  });

  // Get statistics
  app.get("/api/stats", async (req, res) => {
    try {
      const stats = await yclientsService.getStats();
      res.json(stats);
    } catch (error) {
      console.error("Error in /api/stats:", error);
      res.status(500).json({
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
    } catch (error) {
      console.error("Error in /api/staff:", error);
      res.status(500).json({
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
    } catch (error) {
      console.error("Error in /api/services:", error);
      res.status(500).json({
        success: false,
        data: [],
        meta: { message: "Failed to fetch services" },
      });
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
