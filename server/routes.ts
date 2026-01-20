import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import rateLimit from "express-rate-limit";
import { encrypt, decrypt } from "./encryption";
import { yclientsService, getYClientsServiceForUser, YClientsService } from "./yclients-service";
import { storage } from "./storage";
import { BookingFilters } from "@shared/schema";
import { startSmsAutopilot, cancelSmsAutopilot, getSmsAutopilotStatus, subscribeSseClient } from "./sms-autopilot";

const DEFAULT_USER_ID = "default-user-00000000-0000-0000-0000-000000000001";

interface AuthenticatedRequest extends Request {
  userId?: string;
  yclientsService?: YClientsService;
}

async function attachYClientsService(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const userId = req.session?.userId || DEFAULT_USER_ID;
  
  const service = await getYClientsServiceForUser(userId);
  
  if (!service) {
    return res.status(403).json({ 
      error: "YClients credentials not configured", 
      needsOnboarding: true 
    });
  }
  
  req.yclientsService = service;
  req.userId = userId;
  next();
}

function getUserService(req: AuthenticatedRequest): YClientsService {
  if (req.yclientsService) {
    return req.yclientsService;
  }
  
  const userId = req.session?.userId || DEFAULT_USER_ID;
  if (userId === DEFAULT_USER_ID) {
    return yclientsService;
  }
  
  console.error(`[Security] No YClients service for user ${userId} - middleware not applied?`);
  throw new Error("YClients credentials not configured");
}

/**
 * Подставляет макросы в текст шаблона SMS
 * Все макросы заменяются: если данных нет, используются fallback значения
 */
function substituteSmsMarcos(
  template: string,
  data: {
    clientName?: string;
    visitDate?: Date;
    serviceTitle?: string;
    servicePrice?: number;
    branchName?: string;
    branchAddress?: string;
    branchPhone?: string;
    branchCity?: string;
  }
): string {
  let result = template;
  
  // Always replace all macros to avoid sending raw tokens
  result = result.replace(/{client_name}/g, data.clientName || 'Клиент');
  
  if (data.visitDate) {
    const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 
                    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
    const formattedDate = `${data.visitDate.getDate()} ${months[data.visitDate.getMonth()]}`;
    const formattedTime = `${String(data.visitDate.getHours()).padStart(2, '0')}:${String(data.visitDate.getMinutes()).padStart(2, '0')}`;
    result = result.replace(/{visit_date}/g, formattedDate);
    result = result.replace(/{visit_time}/g, formattedTime);
  } else {
    result = result.replace(/{visit_date}/g, '');
    result = result.replace(/{visit_time}/g, '');
  }
  
  // Remove service codes like A14.01.013 from service title
  let cleanServiceTitle = data.serviceTitle || 'услуга';
  // Pattern matches codes like А14.01.013, B01.002.001, etc. (cyrillic or latin letter + digits with dots)
  // Note: \b doesn't work with Cyrillic, so we use a more flexible pattern
  cleanServiceTitle = cleanServiceTitle.replace(/[A-ZА-Яа-яa-z]\d{1,2}\.\d{1,3}\.\d{1,3}\s*/gi, '').trim();
  result = result.replace(/{service_title}/g, cleanServiceTitle);
  result = result.replace(/{service_price}/g, data.servicePrice && data.servicePrice > 0 ? `${data.servicePrice} ₽` : '');
  result = result.replace(/{branch_name}/g, data.branchName || 'Клиника');
  result = result.replace(/{branch_address}/g, data.branchAddress || '');
  result = result.replace(/{branch_phone}/g, data.branchPhone || '');
  result = result.replace(/{branch_city}/g, data.branchCity || '');
  
  return result;
}

/**
 * Извлекает короткое название филиала из полного названия
 * Примеры:
 * "Миссис Лазер (Петровка) метро Трубная" → "Петровка"
 * "Миссис лазер (Сайкина) метро Технопарк" → "Сайкина"
 * "Миссис Лазер (м. Пл.Восстания)" → "Пл.Восстания"
 * "Миссис Лазер метро Ростокино" → "Ростокино"
 */
function extractShortTitle(fullTitle: string): string {
  const normalized = fullTitle.trim();
  
  // Сначала ищем текст в круглых скобках - это самое короткое название
  const parenthesesMatch = normalized.match(/\(([^)]+)\)/);
  if (parenthesesMatch) {
    let shortTitle = parenthesesMatch[1].trim();
    // Убираем префикс "м." если есть
    shortTitle = shortTitle.replace(/^м\.\s*/i, '');
    // Убираем префикс "метро " если есть
    shortTitle = shortTitle.replace(/^метро\s+/i, '');
    return shortTitle;
  }
  
  // Если скобок нет, удаляем префикс бренда
  let cleaned = normalized.replace(/^(миссис\s+лазер|missis\s+laser)\s+/i, '');
  
  // Находим текст до известных суффиксов (метро, ТРЦ, ТРК, запятые)
  const suffixMatch = cleaned.match(/^([а-яА-ЯёЁa-zA-Z0-9\s\-\.]+?)(?:\s+(?:метро|трц|трк|м\.|г\.)|,|$)/i);
  
  if (suffixMatch) {
    let shortTitle = suffixMatch[1].trim();
    // Убираем префикс "метро " если есть
    shortTitle = shortTitle.replace(/^метро\s+/i, '');
    return shortTitle;
  }
  
  // Fallback: возвращаем очищенную версию
  let fallback = cleaned || fullTitle;
  // Убираем префикс "метро " если есть
  fallback = fallback.replace(/^метро\s+/i, '');
  return fallback;
}

// Rate limiters for different endpoint types
const generalLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 120, // 120 requests per minute (increased from 30)
  message: "Too many requests, please try again later.",
  standardHeaders: true,
  legacyHeaders: false,
  // Skip polling endpoints - they have their own higher limit
  skip: (req) => {
    const pollingPaths = [
      '/api/confirmations/client-responses',
      '/api/sms/booking-status',
      '/api/bookings/light',
      '/api/confirmations/booking-ids',
    ];
    return pollingPaths.some(path => req.path === path);
  },
});

// High limit for polling endpoints (called frequently by frontend)
const pollingLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 300, // 300 requests per minute for polling
  message: "Too many polling requests.",
  standardHeaders: true,
  legacyHeaders: false,
});

const costlyLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 20, // 20 requests per minute for expensive operations (increased from 10)
  message: "Too many requests to this resource, please try again later.",
  standardHeaders: true,
  legacyHeaders: false,
});

export async function registerRoutes(app: Express): Promise<Server> {
  // Apply polling limiter to frequently called endpoints FIRST
  app.use("/api/confirmations/client-responses", pollingLimiter);
  app.use("/api/sms/booking-status", pollingLimiter);
  app.use("/api/bookings/light", pollingLimiter);
  app.use("/api/confirmations/booking-ids", pollingLimiter);
  
  // Apply general rate limiter to all API routes (skips polling endpoints)
  app.use("/api", generalLimiter);
  
  // Apply per-user YClients service middleware to YClients-dependent endpoints
  // This ensures each authenticated user uses their own credentials
  const yclientsEndpoints = [
    "/api/bookings",
    "/api/sales",
    "/api/stats",
    "/api/staff",
    "/api/services",
    "/api/companies",
    "/api/transfers",
    "/api/cancellations",
    "/api/confirmations",
    "/api/clients",
    "/api/admin-analytics",
    "/api/goods-transactions",
  ];
  
  yclientsEndpoints.forEach(endpoint => {
    app.use(endpoint, attachYClientsService);
  });
  
  // Получить публичную конфигурацию
  app.get("/api/config", async (req, res) => {
    res.json({
      success: true,
      data: {
        companyId: process.env.YCLIENTS_COMPANY_ID || null,
      },
    });
  });
  
  // Загрузить записи за диапазон дат с API (с пагинацией) - SSE для прогресса
  app.post("/api/bookings/load-range", costlyLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const { start_date, end_date, company_id } = req.body;
      
      if (!start_date || !/^\d{4}-\d{2}-\d{2}$/.test(start_date)) {
        return res.status(400).json({
          success: false,
          message: "Invalid start_date format. Expected YYYY-MM-DD",
        });
      }

      if (!end_date || !/^\d{4}-\d{2}-\d{2}$/.test(end_date)) {
        return res.status(400).json({
          success: false,
          message: "Invalid end_date format. Expected YYYY-MM-DD",
        });
      }

      // Конвертируем company_id в число если передан
      const companyId = company_id ? parseInt(company_id, 10) : undefined;
      
      // Use per-user YClients service
      const userYclientsService = req.yclientsService || yclientsService;

      // Настроим SSE заголовки с отключением буферизации
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no'); // Nginx
      res.setHeader('Transfer-Encoding', 'chunked');
      // Отключаем gzip сжатие для SSE
      res.setHeader('Content-Encoding', 'identity');
      res.flushHeaders();

      console.log(`[API] Starting load for range ${start_date} to ${end_date}, companyId: ${companyId || 'default'}, userId: ${req.userId || 'default'}...`);

      // Callback для отправки прогресса и данных
      const sendProgress = (data: { loaded: number; total: number; percentage: number; currentPage: number; batchRecords?: any[] }) => {
        // Отправляем прогресс
        const progressMessage = {
          type: 'progress',
          loaded: data.loaded,
          total: data.total,
          percentage: data.percentage,
          currentPage: data.currentPage,
        };
        res.write(`data: ${JSON.stringify(progressMessage)}\n\n`);
        // Принудительно сбрасываем буфер для мгновенной отправки
        if (typeof (res as any).flush === 'function') {
          (res as any).flush();
        }
        
        // Отправляем загруженные записи если есть
        if (data.batchRecords && data.batchRecords.length > 0) {
          const batchMessage = {
            type: 'batch',
            records: data.batchRecords,
            count: data.batchRecords.length,
          };
          res.write(`data: ${JSON.stringify(batchMessage)}\n\n`);
          if (typeof (res as any).flush === 'function') {
            (res as any).flush();
          }
        }
      };

      try {
        const result = await userYclientsService.loadBookingsRange(start_date, end_date, sendProgress, companyId);
        
        // Отправляем финальное сообщение
        const finalMessage = {
          type: 'complete',
          success: true,
          pagesLoaded: result.pagesLoaded,
          totalBookings: result.totalBookings,
          dateRange: result.dateRange,
          message: `Successfully loaded ${result.totalBookings} bookings from ${result.pagesLoaded} pages`,
        };
        res.write(`data: ${JSON.stringify(finalMessage)}\n\n`);
        res.end();
      } catch (error: any) {
        console.error("Error in /api/bookings/load-range:", error);
        const errorMessage = {
          type: 'error',
          success: false,
          message: error.message || "Failed to load bookings from API",
        };
        res.write(`data: ${JSON.stringify(errorMessage)}\n\n`);
        res.end();
      }
    } catch (error: any) {
      console.error("Error setting up /api/bookings/load-range:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to setup loading stream",
      });
    }
  });

  // Endpoint для загрузки записей для ВСЕХ филиалов последовательно (POST с SSE)
  app.post("/api/bookings/load-range-all-branches", costlyLimiter, async (req, res) => {
    try {
      const { start_date, end_date } = req.body;
      
      if (!start_date || !/^\d{4}-\d{2}-\d{2}$/.test(start_date)) {
        return res.status(400).json({
          success: false,
          message: "Invalid start_date format. Expected YYYY-MM-DD",
        });
      }

      if (!end_date || !/^\d{4}-\d{2}-\d{2}$/.test(end_date)) {
        return res.status(400).json({
          success: false,
          message: "Invalid end_date format. Expected YYYY-MM-DD",
        });
      }

      // Настроим SSE заголовки с отключением буферизации
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no'); // Nginx
      res.setHeader('Transfer-Encoding', 'chunked');
      res.setHeader('Content-Encoding', 'identity');
      res.flushHeaders();

      console.log(`[API Multi-Branch] Starting load for ALL branches: ${start_date} to ${end_date}`);

      // Callback для отправки прогресса и данных (расширенный для мульти-филиального режима)
      const sendProgress = (data: { 
        currentBranch: string;
        branchIndex: number;
        totalBranches: number;
        loaded: number; 
        total: number; 
        percentage: number; 
        currentPage: number;
        overallLoaded: number;
        batchRecords?: any[];
      }) => {
        // Отправляем прогресс
        const progressMessage = {
          type: 'progress',
          currentBranch: data.currentBranch,
          branchIndex: data.branchIndex,
          totalBranches: data.totalBranches,
          loaded: data.loaded,
          total: data.total,
          percentage: data.percentage,
          currentPage: data.currentPage,
          overallLoaded: data.overallLoaded,
        };
        res.write(`data: ${JSON.stringify(progressMessage)}\n\n`);
        // Принудительно сбрасываем буфер
        if (typeof (res as any).flush === 'function') {
          (res as any).flush();
        }
        
        // Отправляем загруженные записи если есть
        if (data.batchRecords && data.batchRecords.length > 0) {
          const batchMessage = {
            type: 'batch',
            records: data.batchRecords,
            count: data.batchRecords.length,
            currentBranch: data.currentBranch,
          };
          res.write(`data: ${JSON.stringify(batchMessage)}\n\n`);
          if (typeof (res as any).flush === 'function') {
            (res as any).flush();
          }
        }
      };

      try {
        const result = await getUserService(req as AuthenticatedRequest).loadBookingsRangeForAllBranches(start_date, end_date, sendProgress);
        
        // Отправляем финальное сообщение
        const successfulBranches = result.branchResults.filter(b => b.success).length;
        const failedBranches = result.branchResults.filter(b => !b.success);
        
        const finalMessage = {
          type: 'complete',
          success: true,
          totalBookings: result.totalBookings,
          dateRange: result.dateRange,
          successfulBranches,
          totalBranches: result.branchResults.length,
          failedBranches: failedBranches.map(b => ({ branchName: b.branchName, error: b.error })),
          branchResults: result.branchResults,
          message: `Successfully loaded ${result.totalBookings} bookings from ${successfulBranches}/${result.branchResults.length} branches`,
        };
        res.write(`data: ${JSON.stringify(finalMessage)}\n\n`);
        res.end();
      } catch (error: any) {
        console.error("Error in /api/bookings/load-range-all-branches:", error);
        const errorMessage = {
          type: 'error',
          success: false,
          message: error.message || "Failed to load bookings for all branches",
        };
        res.write(`data: ${JSON.stringify(errorMessage)}\n\n`);
        res.end();
      }
    } catch (error: any) {
      console.error("Error setting up /api/bookings/load-range-all-branches:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to setup multi-branch loading stream",
      });
    }
  });

  // ТЕСТОВЫЙ endpoint: проверить /sale API
  app.get("/api/test/sale", async (req, res) => {
    try {
      const { start_date, end_date } = req.query;
      
      if (!start_date || typeof start_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(start_date)) {
        return res.status(400).json({
          success: false,
          message: "Invalid start_date format. Expected YYYY-MM-DD",
        });
      }

      if (!end_date || typeof end_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(end_date)) {
        return res.status(400).json({
          success: false,
          message: "Invalid end_date format. Expected YYYY-MM-DD",
        });
      }

      console.log(`[API TEST] Testing /sale endpoint for ${start_date} to ${end_date}`);
      const result = await getUserService(req as AuthenticatedRequest).testSaleEndpoint(start_date, end_date);
      
      res.json(result);
    } catch (error: any) {
      console.error("Error in /api/test/sale:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to test sale endpoint",
      });
    }
  });

  // Получить продажи из БД с фильтрацией
  app.get("/api/sales", costlyLimiter, async (req, res) => {
    try {
      const filters: {
        startDate?: number;
        endDate?: number;
        masterId?: number;
        companyId?: number;
      } = {};

      if (req.query.start_date && typeof req.query.start_date === 'string') {
        const match = req.query.start_date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (match) {
          const [, year, month, day] = match;
          const date = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
          filters.startDate = Math.floor(date.getTime() / 1000);
        }
      }

      if (req.query.end_date && typeof req.query.end_date === 'string') {
        const match = req.query.end_date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (match) {
          const [, year, month, day] = match;
          const date = new Date(parseInt(year), parseInt(month) - 1, parseInt(day), 23, 59, 59);
          filters.endDate = Math.floor(date.getTime() / 1000);
        }
      }

      if (req.query.master_id) {
        filters.masterId = parseInt(req.query.master_id as string);
      }

      if (req.query.company_id) {
        filters.companyId = parseInt(req.query.company_id as string);
      }

      const sales = await storage.getSales(filters);
      
      res.json({
        success: true,
        data: sales,
        meta: { total_count: sales.length },
      });
    } catch (error: any) {
      console.error("Error in /api/sales:", error);
      res.status(500).json({
        success: false,
        data: [],
        meta: { message: error.message || "Failed to fetch sales" },
      });
    }
  });

  // Загрузить продажи за диапазон дат с API (с пагинацией) - SSE для прогресса
  app.post("/api/sales/load-range", costlyLimiter, async (req, res) => {
    try {
      const { start_date, end_date, company_id } = req.body;
      
      if (!start_date || !/^\d{4}-\d{2}-\d{2}$/.test(start_date)) {
        return res.status(400).json({
          success: false,
          message: "Invalid start_date format. Expected YYYY-MM-DD",
        });
      }

      if (!end_date || !/^\d{4}-\d{2}-\d{2}$/.test(end_date)) {
        return res.status(400).json({
          success: false,
          message: "Invalid end_date format. Expected YYYY-MM-DD",
        });
      }

      // Настроим SSE заголовки
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      const companyIdNum = company_id ? parseInt(company_id) : undefined;
      
      // Если company_id не указан, загружаем для ВСЕХ филиалов
      if (!companyIdNum) {
        console.log(`[API Sales] Loading for ALL branches for ${start_date} to ${end_date}...`);
        
        try {
          // Получаем список всех компаний
          const companies = await storage.getCompanies();
          console.log(`[API Sales] Found ${companies.length} companies to load`);
          
          let totalPagesLoaded = 0;
          let totalSalesLoaded = 0;
          let processedCompanies = 0;
          
          // Загружаем для каждой компании
          for (const company of companies) {
            console.log(`[API Sales] Loading for company ${company.id} (${company.publicTitle || company.title})...`);
            
            // Callback для отправки прогресса по всем компаниям
            const sendProgress = (data: { loaded: number; total: number; percentage: number; currentPage: number }) => {
              const overallPercentage = Math.round(
                ((processedCompanies + (data.percentage / 100)) / companies.length) * 100
              );
              const message = {
                type: 'progress',
                loaded: totalSalesLoaded + data.loaded,
                total: data.total,
                percentage: overallPercentage,
                currentPage: data.currentPage,
                currentCompany: company.publicTitle || company.title,
                companiesProcessed: processedCompanies + 1,
                companiesTotal: companies.length,
              };
              res.write(`data: ${JSON.stringify(message)}\n\n`);
            };
            
            const result = await getUserService(req as AuthenticatedRequest).loadSalesRange(start_date, end_date, company.id, sendProgress);
            totalPagesLoaded += result.pagesLoaded;
            totalSalesLoaded += result.totalSales;
            processedCompanies++;
            
            console.log(`[API Sales] Loaded ${result.totalSales} sales from company ${company.id}`);
          }
          
          // Отправляем финальное сообщение
          const finalMessage = {
            type: 'complete',
            success: true,
            pagesLoaded: totalPagesLoaded,
            totalSales: totalSalesLoaded,
            companiesProcessed: companies.length,
            dateRange: { start_date, end_date },
            message: `Successfully loaded ${totalSalesLoaded} sales from ${companies.length} branches (${totalPagesLoaded} pages)`,
          };
          res.write(`data: ${JSON.stringify(finalMessage)}\n\n`);
          res.end();
        } catch (error: any) {
          console.error("Error in /api/sales/load-range (all companies):", error);
          const errorMessage = {
            type: 'error',
            success: false,
            message: error.message || "Failed to load sales from API",
          };
          res.write(`data: ${JSON.stringify(errorMessage)}\n\n`);
          res.end();
        }
      } else {
        // Загружаем для одного конкретного филиала
        console.log(`[API Sales] Starting load for range ${start_date} to ${end_date}, company ${companyIdNum}...`);

        // Callback для отправки прогресса
        const sendProgress = (data: { loaded: number; total: number; percentage: number; currentPage: number }) => {
          const message = {
            type: 'progress',
            loaded: data.loaded,
            total: data.total,
            percentage: data.percentage,
            currentPage: data.currentPage,
          };
          res.write(`data: ${JSON.stringify(message)}\n\n`);
        };

        try {
          const result = await getUserService(req as AuthenticatedRequest).loadSalesRange(start_date, end_date, companyIdNum, sendProgress);
          
          // Отправляем финальное сообщение
          const finalMessage = {
            type: 'complete',
            success: true,
            pagesLoaded: result.pagesLoaded,
            totalSales: result.totalSales,
            dateRange: result.dateRange,
            message: `Successfully loaded ${result.totalSales} sales from ${result.pagesLoaded} pages`,
          };
          res.write(`data: ${JSON.stringify(finalMessage)}\n\n`);
          res.end();
        } catch (error: any) {
          console.error("Error in /api/sales/load-range:", error);
          const errorMessage = {
            type: 'error',
            success: false,
            message: error.message || "Failed to load sales from API",
          };
          res.write(`data: ${JSON.stringify(errorMessage)}\n\n`);
          res.end();
        }
      }
    } catch (error: any) {
      console.error("Error setting up /api/sales/load-range:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to setup loading stream",
      });
    }
  });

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
      const result = await getUserService(req as AuthenticatedRequest).backfillDate(date);
      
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

      const status = await getUserService(req as AuthenticatedRequest).checkDateStatus(date as string);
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
      const result = await getUserService(req as AuthenticatedRequest).backfillYesterday();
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

  // Get bookings (lightweight - without fullData JSON)
  app.get("/api/bookings/light", async (req, res) => {
    try {
      const startDate = req.query.start_date ? parseInt(req.query.start_date as string) : undefined;
      const endDate = req.query.end_date ? parseInt(req.query.end_date as string) : undefined;
      const companyId = req.query.company_id ? parseInt(req.query.company_id as string) : undefined;
      
      const bookings = await storage.getBookingsLight({
        startDate,
        endDate,
        companyId,
      });
      
      console.log(`[API] Light bookings query: ${bookings.length} results`);
      
      res.json({
        success: true,
        data: bookings,
        meta: { total_count: bookings.length },
      });
    } catch (error: any) {
      console.error("Error in /api/bookings/light:", error);
      res.status(500).json({
        success: false,
        data: [],
        meta: { message: error.message },
      });
    }
  });

  // Get recent bookings
  app.get("/api/bookings/recent", async (req, res) => {
    try {
      const count = req.query.count ? parseInt(req.query.count as string) : 10;
      const bookings = await getUserService(req as AuthenticatedRequest).getRecentBookings(count);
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
        companyId: req.query.company_id ? parseInt(req.query.company_id as string) : undefined,
        status: req.query.status as BookingFilters["status"] | undefined,
        paymentType: req.query.payment_type as BookingFilters["paymentType"] | undefined,
        page: req.query.page ? parseInt(req.query.page as string) : 1,
        count: req.query.count ? parseInt(req.query.count as string) : 50,
      };

      const result = await getUserService(req as AuthenticatedRequest).getBookings(filters);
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

  // Get bookings by IDs
  app.post("/api/bookings/by-ids", async (req, res) => {
    try {
      const { ids } = req.body;
      
      if (!Array.isArray(ids) || ids.length === 0) {
        return res.json({ success: true, data: [] });
      }

      // Fetch bookings from local database by IDs
      const bookings = await storage.getBookingsByIds(ids);
      
      res.json({
        success: true,
        data: bookings,
      });
    } catch (error: any) {
      console.error("Error in /api/bookings/by-ids:", error);
      res.status(500).json({
        success: false,
        data: [],
        message: error.message,
      });
    }
  });

  // Update booking attendance status
  app.put("/api/bookings/:id/status", async (req, res) => {
    try {
      const recordId = parseInt(req.params.id);
      const { attendance, company_id } = req.body;

      if (isNaN(recordId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid record ID",
        });
      }

      if (attendance === undefined || ![-1, 0, 1, 2].includes(attendance)) {
        return res.status(400).json({
          success: false,
          message: "Invalid attendance value. Must be -1, 0, 1, or 2",
        });
      }

      if (!company_id) {
        return res.status(400).json({
          success: false,
          message: "company_id is required",
        });
      }

      const updatedRecord = await getUserService(req as AuthenticatedRequest).updateRecordAttendance(
        recordId,
        parseInt(company_id),
        attendance
      );

      res.json({
        success: true,
        data: updatedRecord,
      });
    } catch (error: any) {
      console.error("Error in PUT /api/bookings/:id/status:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to update booking status",
      });
    }
  });

  // Reschedule booking to new datetime
  app.put("/api/bookings/:id/reschedule", async (req, res) => {
    try {
      const recordId = parseInt(req.params.id);
      const { datetime, company_id } = req.body;

      if (isNaN(recordId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid record ID",
        });
      }

      if (!datetime) {
        return res.status(400).json({
          success: false,
          message: "datetime is required (format: YYYY-MM-DD HH:mm:ss)",
        });
      }

      if (!company_id) {
        return res.status(400).json({
          success: false,
          message: "company_id is required",
        });
      }

      const updatedRecord = await getUserService(req as AuthenticatedRequest).rescheduleRecord(
        recordId,
        parseInt(company_id),
        datetime
      );

      res.json({
        success: true,
        data: updatedRecord,
      });
    } catch (error: any) {
      console.error("Error in PUT /api/bookings/:id/reschedule:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to reschedule booking",
      });
    }
  });

  // Get statistics (apply stricter rate limit as it processes many bookings)
  app.get("/api/stats", costlyLimiter, async (req, res) => {
    try {
      const stats = await getUserService(req as AuthenticatedRequest).getStats();
      res.json(stats);
    } catch (error: any) {
      console.error("Error in /api/stats:", error);
      res.status(502).json({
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
      });
    }
  });

  // Get staff list from all companies
  app.get("/api/staff", async (req, res) => {
    try {
      // Получаем список всех филиалов
      const companies = await storage.getCompanies();
      
      if (!companies || companies.length === 0) {
        console.error("[API Staff] No companies found in database");
        return res.status(502).json({
          success: false,
          data: [],
          meta: { message: "No companies found" },
        });
      }

      console.log(`[API Staff] Loading staff from ${companies.length} companies...`);

      // Параллельно загружаем сотрудников со всех филиалов
      // Создаем пары (company, promise) чтобы правильно связать результаты
      const userService = getUserService(req as AuthenticatedRequest);
      const staffPromises = companies.map(company => ({
        company,
        promise: userService.getStaffByCompany(Number(company.id))
      }));

      const staffResponses = await Promise.allSettled(
        staffPromises.map(item => item.promise)
      );

      // Объединяем результаты и убираем дубликаты по ID
      const staffMap = new Map();
      let successCount = 0;
      let failCount = 0;

      staffResponses.forEach((result, index) => {
        const company = staffPromises[index].company; // Берем компанию из исходного массива
        
        if (result.status === 'fulfilled' && result.value.success && result.value.data) {
          const companyId = company.id;
          result.value.data.forEach(staff => {
            if (!staffMap.has(staff.id)) {
              // Добавляем company_id к данным сотрудника
              staffMap.set(staff.id, {
                ...staff,
                company_id: companyId,
              });
            }
          });
          console.log(`[API Staff] Company ${company.id}: ${result.value.data.length} staff members`);
          successCount++;
        } else {
          const reason = result.status === 'rejected' ? result.reason : 'API returned no data';
          console.warn(`[API Staff] Failed to load staff for company ${company.id}:`, reason);
          failCount++;
        }
      });

      const allStaff = Array.from(staffMap.values());
      console.log(`[API Staff] Total unique staff: ${allStaff.length} (${successCount}/${companies.length} companies succeeded)`);

      res.json({
        success: true,
        data: allStaff,
        meta: { 
          total_count: allStaff.length,
          message: `Loaded from ${successCount}/${companies.length} companies`
        },
      });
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
      const result = await getUserService(req as AuthenticatedRequest).getServices();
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

  // Get goods transactions (товарные операции) за период
  app.get("/api/goods-transactions", costlyLimiter, async (req, res) => {
    try {
      const startDate = req.query.start_date as string | undefined;
      const endDate = req.query.end_date as string | undefined;
      const isSubscription = req.query.is_subscription === 'true' ? true : req.query.is_subscription === 'false' ? false : undefined;

      // Парсим timestamps из строк YYYY-MM-DD
      let startTimestamp: number | undefined;
      let endTimestamp: number | undefined;

      if (startDate) {
        const date = new Date(startDate);
        startTimestamp = Math.floor(date.getTime() / 1000);
      }

      if (endDate) {
        const date = new Date(endDate);
        // Конец дня (23:59:59)
        endTimestamp = Math.floor(date.getTime() / 1000) + 86399;
      }

      const transactions = await storage.getGoodsTransactions({
        startDate: startTimestamp,
        endDate: endTimestamp,
        isSubscription,
      });

      res.json({
        success: true,
        data: transactions,
        meta: {
          total_count: transactions.length,
        },
      });
    } catch (error: any) {
      console.error("Error in /api/goods-transactions:", error);
      res.status(500).json({
        success: false,
        data: [],
        meta: { message: error.message || "Failed to fetch goods transactions" },
      });
    }
  });

  // Get admin sales analytics - администраторы с фактическими продажами абонементов
  app.get("/api/admin-analytics/sales", costlyLimiter, async (req, res) => {
    try {
      const startDate = req.query.start_date as string | undefined;
      const endDate = req.query.end_date as string | undefined;

      if (!startDate || !endDate) {
        return res.status(400).json({
          success: false,
          message: "start_date and end_date parameters are required (format: YYYY-MM-DD)",
        });
      }

      // Validate date format
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
        return res.status(400).json({
          success: false,
          message: "Invalid date format. Expected YYYY-MM-DD",
        });
      }

      // Convert to unix timestamps
      const startTimestamp = Math.floor(new Date(startDate).getTime() / 1000);
      const endTimestamp = Math.floor(new Date(endDate + " 23:59:59").getTime() / 1000);

      console.log(`[API Admin Sales] Fetching subscription sales from ${startDate} to ${endDate}`);

      // Получаем все продажи за период
      const allSales = await storage.getSales({
        startDate: startTimestamp,
        endDate: endTimestamp,
      });

      // Фильтруем только абонементы с валидным masterId
      // YClients API: продажи имеют отрицательный amount (расход со склада)
      const subscriptionSales = allSales.filter(sale => 
        sale.isSubscription && 
        sale.masterId && 
        sale.masterId > 0 &&
        sale.cost != null &&
        sale.cost > 0 &&
        sale.amount != null &&
        sale.amount !== 0  // Исключаем только нулевые записи
      );

      console.log(`[API Admin Sales] Found ${subscriptionSales.length} subscription sales`);

      // Группируем по masterId и вычисляем метрики
      const adminStats = new Map<number, {
        masterId: number;
        count: number;
        totalRevenue: number;
      }>();

      for (const sale of subscriptionSales) {
        const masterId = sale.masterId!;
        const amount = Math.abs(sale.amount!); // YClients: amount отрицательный, берем абсолютное значение
        const cost = sale.cost!; // Уже проверено в фильтре
        const revenue = cost * amount;

        if (!adminStats.has(masterId)) {
          adminStats.set(masterId, {
            masterId,
            count: 0,
            totalRevenue: 0,
          });
        }

        const stats = adminStats.get(masterId)!;
        stats.count += amount;
        stats.totalRevenue += revenue;
      }

      // Преобразуем в массив и вычисляем средний чек
      const adminList = Array.from(adminStats.values()).map(admin => ({
        masterId: admin.masterId,
        count: admin.count,
        totalRevenue: admin.totalRevenue,
        averageCheck: admin.count > 0 ? admin.totalRevenue / admin.count : 0,
      }));

      // Сортируем по выручке (от большего к меньшему)
      adminList.sort((a, b) => b.totalRevenue - a.totalRevenue);

      console.log(`[API Admin Sales] Aggregated data for ${adminList.length} administrators`);

      res.json({
        success: true,
        data: adminList,
        meta: {
          total_admins: adminList.length,
          total_sales: subscriptionSales.length,
          date_range: {
            start_date: startDate,
            end_date: endDate,
          },
        },
      });
    } catch (error: any) {
      console.error("Error in /api/admin-analytics/sales:", error);
      res.status(500).json({
        success: false,
        data: [],
        message: error.message || "Failed to calculate admin sales analytics",
      });
    }
  });

  // Get all companies
  app.get("/api/companies", async (req, res) => {
    try {
      const companies = await storage.getCompanies();
      res.json({
        success: true,
        data: companies,
        meta: {
          total_count: companies.length,
        },
      });
    } catch (error: any) {
      console.error("Error in /api/companies:", error);
      res.status(500).json({
        success: false,
        data: [],
        message: error.message || "Failed to fetch companies",
      });
    }
  });

  // Sync all company data from YClients API
  app.post("/api/companies/sync", async (req, res) => {
    try {
      console.log("[API Companies] Starting sync of all branches...");
      
      // Список всех ID компаний/филиалов
      const companyIds = [387989, 430265, 231157, 341734, 291422, 524700, 524702, 1343763];
      
      const results = {
        success: [] as number[],
        failed: [] as { id: number; error: string }[],
        total: companyIds.length,
      };

      // Синхронизируем каждую компанию с обработкой ошибок
      for (const companyId of companyIds) {
        try {
          const companyData = await getUserService(req as AuthenticatedRequest).getCompanyInfo(companyId);
          
          if (companyData) {
            // Нормализуем данные для вставки
            const fullTitle = companyData.title || '';
            const shortTitle = extractShortTitle(fullTitle);
            
            await storage.upsertCompany({
              id: companyData.id,
              title: fullTitle,
              publicTitle: companyData.public_title || fullTitle,
              shortTitle: shortTitle,
              city: companyData.city || null,
              address: companyData.address || null,
              phone: companyData.phone || (companyData.phones?.[0]) || null,
            });
            
            results.success.push(companyId);
            console.log(`[API Companies] Synced company ${companyId}: ${companyData.public_title || companyData.title} (short: ${shortTitle})`);
          } else {
            results.failed.push({
              id: companyId,
              error: "No data returned from API",
            });
            console.warn(`[API Companies] No data for company ${companyId}`);
          }
        } catch (error: any) {
          results.failed.push({
            id: companyId,
            error: error.message || "Unknown error",
          });
          console.error(`[API Companies] Error syncing company ${companyId}:`, error.message);
        }
      }

      const successCount = results.success.length;
      const failedCount = results.failed.length;

      res.json({
        success: failedCount === 0,
        message: `Synced ${successCount}/${results.total} companies${failedCount > 0 ? `, ${failedCount} failed` : ''}`,
        data: results,
      });
    } catch (error: any) {
      console.error("Error in /api/companies/sync:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to sync companies",
      });
    }
  });

  // Search client by phone number
  app.get("/api/clients/search-by-phone", async (req, res) => {
    try {
      const { phone } = req.query;
      
      if (!phone || typeof phone !== 'string') {
        return res.status(400).json({
          success: false,
          message: "Phone number is required",
        });
      }

      const client = await storage.searchClientByPhone(phone);
      
      res.json({
        success: true,
        data: client,
      });
    } catch (error: any) {
      console.error("Error in /api/clients/search-by-phone:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to search client",
      });
    }
  });

  // Batch search clients by phone numbers
  app.post("/api/clients/search-by-phones", async (req, res) => {
    try {
      const { phones } = req.body;
      
      if (!phones || !Array.isArray(phones)) {
        return res.status(400).json({
          success: false,
          message: "Array of phone numbers is required",
        });
      }

      const results: Record<string, { id: number; name: string; phone: string } | null> = {};
      
      for (const phone of phones) {
        results[phone] = await storage.searchClientByPhone(phone);
      }
      
      res.json({
        success: true,
        data: results,
      });
    } catch (error: any) {
      console.error("Error in /api/clients/search-by-phones:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to search clients",
      });
    }
  });

  // ============ Clients API ============
  
  // Get clients statistics (total counts across all clients)
  app.get("/api/clients/stats", async (req, res) => {
    try {
      const stats = await storage.getClientsStats();
      res.json({
        success: true,
        data: stats,
      });
    } catch (error: any) {
      console.error("Error in /api/clients/stats:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to get clients stats",
      });
    }
  });

  // Get all clients with search and pagination
  app.get("/api/clients", async (req, res) => {
    try {
      const { search, limit, offset } = req.query;
      
      const clients = await storage.getClients({
        search: search as string | undefined,
        limit: limit ? parseInt(limit as string) : 100,
        offset: offset ? parseInt(offset as string) : 0,
      });
      
      res.json({
        success: true,
        data: clients,
      });
    } catch (error: any) {
      console.error("Error in /api/clients:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to get clients",
      });
    }
  });

  // Get client by ID with bookings
  app.get("/api/clients/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      
      if (isNaN(id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid client ID",
        });
      }
      
      const result = await storage.getClientWithBookings(id);
      
      if (!result) {
        return res.status(404).json({
          success: false,
          message: "Client not found",
        });
      }
      
      res.json({
        success: true,
        data: result,
      });
    } catch (error: any) {
      console.error("Error in /api/clients/:id:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to get client",
      });
    }
  });

  // Migrate clients from existing bookings
  app.post("/api/clients/migrate", async (req, res) => {
    try {
      const result = await storage.migrateClientsFromBookings();
      
      res.json({
        success: true,
        message: `Migration completed: ${result.created} clients created, ${result.updated} already existed`,
        data: result,
      });
    } catch (error: any) {
      console.error("Error in /api/clients/migrate:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to migrate clients",
      });
    }
  });

  // Update client statistics
  app.post("/api/clients/:id/update-stats", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      
      if (isNaN(id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid client ID",
        });
      }
      
      await storage.updateClientStats(id);
      const client = await storage.getClientById(id);
      
      res.json({
        success: true,
        data: client,
      });
    } catch (error: any) {
      console.error("Error in /api/clients/:id/update-stats:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to update client stats",
      });
    }
  });

  // ============ SMS Templates API ============
  
  // Get all SMS templates
  app.get("/api/sms/templates", async (req, res) => {
    try {
      const templates = await storage.getSmsTemplates();
      res.json({ success: true, data: templates });
    } catch (error: any) {
      console.error("Error getting SMS templates:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Create SMS template
  app.post("/api/sms/templates", async (req, res) => {
    try {
      const { name, content, isActive } = req.body;
      if (!name || !content) {
        return res.status(400).json({ success: false, message: "Name and content are required" });
      }
      const template = await storage.createSmsTemplate({ name, content, isActive: isActive ?? true });
      res.json({ success: true, data: template });
    } catch (error: any) {
      console.error("Error creating SMS template:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Update SMS template
  app.put("/api/sms/templates/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const { name, content, isActive } = req.body;
      const template = await storage.updateSmsTemplate(id, { name, content, isActive });
      res.json({ success: true, data: template });
    } catch (error: any) {
      console.error("Error updating SMS template:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Delete SMS template
  app.delete("/api/sms/templates/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      await storage.deleteSmsTemplate(id);
      res.json({ success: true });
    } catch (error: any) {
      console.error("Error deleting SMS template:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // ============ SMS Auto-Reply Templates API ============
  
  // Get all auto-reply templates
  app.get("/api/sms/auto-replies", async (req, res) => {
    try {
      const templates = await storage.getSmsAutoReplyTemplates();
      res.json({ success: true, data: templates });
    } catch (error: any) {
      console.error("Error getting auto-reply templates:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Create/Update auto-reply template
  app.post("/api/sms/auto-replies", async (req, res) => {
    try {
      const { companyId, action, templateId } = req.body;
      if (!companyId || !action) {
        return res.status(400).json({ success: false, message: "companyId and action are required" });
      }
      const template = await storage.upsertSmsAutoReplyTemplate({ 
        companyId, 
        action, 
        templateId: templateId || null 
      });
      res.json({ success: true, data: template });
    } catch (error: any) {
      console.error("Error saving auto-reply template:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // ============ SMS Messages API ============
  
  // Get SMS messages (optionally filtered by phone)
  app.get("/api/sms/messages", async (req, res) => {
    try {
      const { phone, direction } = req.query;
      const messages = await storage.getSmsMessages({
        phone: phone as string | undefined,
        direction: direction as string | undefined,
      });
      res.json({ success: true, data: messages });
    } catch (error: any) {
      console.error("Error getting SMS messages:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Get SMS chats grouped by phone
  app.get("/api/sms/chats", async (req, res) => {
    try {
      const chats = await storage.getSmsChatsByPhone();
      res.json({ success: true, data: chats });
    } catch (error: any) {
      console.error("Error getting SMS chats:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.post("/api/sms/chats/:phone/read", async (req, res) => {
    try {
      const { phone } = req.params;
      if (!phone) {
        return res.status(400).json({ success: false, message: "Phone is required" });
      }
      await storage.markChatAsRead(phone);
      res.json({ success: true });
    } catch (error: any) {
      console.error("Error marking chat as read:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Get bookings by client phone number
  app.get("/api/bookings/by-phone/:phone", async (req, res) => {
    try {
      const { phone } = req.params;
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 10;
      
      if (!phone) {
        return res.status(400).json({ success: false, message: "Phone is required" });
      }
      
      const bookings = await storage.getBookingsByPhone(phone, limit);
      
      // Transform to BookingRecord format
      const records = bookings.map(b => b.fullData);
      
      res.json({ success: true, data: records });
    } catch (error: any) {
      console.error("Error getting bookings by phone:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Get last SMS status for bookings
  app.post("/api/sms/booking-status", async (req, res) => {
    try {
      const { bookingIds } = req.body;
      
      if (!bookingIds || !Array.isArray(bookingIds)) {
        return res.status(400).json({ success: false, message: "bookingIds array is required" });
      }
      
      const smsStatusMap = await storage.getLastSmsForBookings(bookingIds);
      
      // Convert Map to object for JSON serialization
      const data: Record<number, { sentAt: string; status: string }> = {};
      smsStatusMap.forEach((value, key) => {
        data[key] = {
          sentAt: value.sentAt.toISOString(),
          status: value.status,
        };
      });
      
      res.json({ success: true, data });
    } catch (error: any) {
      console.error("Error getting SMS status for bookings:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Send SMS via TextBee API
  app.post("/api/sms/send", async (req, res) => {
    try {
      const { phone, message, bookingId, clientId, clientName, companyId, actionMappings, skipUniquify, messagePurpose } = req.body;
      
      if (!phone || !message) {
        return res.status(400).json({ success: false, message: "Phone and message are required" });
      }
      
      // Validate companyId is present if actionMappings are provided
      const hasActions = actionMappings && Object.keys(actionMappings).length > 0;
      if (hasActions && !companyId) {
        return res.status(400).json({ 
          success: false, 
          message: "companyId is required when actionMappings are provided" 
        });
      }
      if (hasActions && !bookingId) {
        return res.status(400).json({ 
          success: false, 
          message: "bookingId is required when actionMappings are provided" 
        });
      }

      // AI Uniquification - перефразирование сообщения через ИИ
      let finalMessage = message;
      let wasUniquified = false;
      
      if (!skipUniquify) {
        try {
          const aiSettings = await storage.getAiSettings();
          if (aiSettings?.isEnabled && aiSettings?.apiKeyEncrypted) {
            console.log(`[AI Uniquify] Processing SMS message...`);
            
            let decryptedKey: string;
            try {
              decryptedKey = decrypt(aiSettings.apiKeyEncrypted);
            } catch (e) {
              console.warn(`[AI Uniquify] Failed to decrypt API key, using original message`);
              decryptedKey = '';
            }
            
            if (decryptedKey) {
              const controller = new AbortController();
              const timeoutId = setTimeout(() => controller.abort(), 15000); // 15s timeout
              
              const aiResponse = await fetch(`${aiSettings.baseUrl}/chat/completions`, {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${decryptedKey}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  model: aiSettings.model,
                  messages: [
                    { role: 'system', content: aiSettings.systemPrompt || "Перефразируй текст SMS, сохраняя смысл." },
                    { role: 'user', content: message }
                  ],
                  temperature: aiSettings.temperature || 0.7,
                  max_tokens: 200,
                  stream: false,
                }),
                signal: controller.signal,
              });
              clearTimeout(timeoutId);
            
            if (aiResponse.ok) {
              // Add timeout for response body reading (OpenRouter can hang)
              const readTimeout = 10000; // 10 seconds
              const aiDataText = await Promise.race([
                aiResponse.text(),
                new Promise<string>((_, reject) => 
                  setTimeout(() => reject(new Error('Response body read timeout')), readTimeout)
                )
              ]);
              const aiData = JSON.parse(aiDataText);
              const uniquifiedText = aiData.choices?.[0]?.message?.content?.trim();
              const tokensUsed = aiData.usage?.total_tokens || 0;
              
              if (uniquifiedText && uniquifiedText !== message) {
                finalMessage = uniquifiedText;
                wasUniquified = true;
                
                // Сохраняем в историю
                await storage.saveAiUniquifyHistory({
                  originalText: message,
                  uniquifiedText,
                  model: aiSettings.model,
                  tokensUsed,
                });
                
                console.log(`[AI Uniquify] Message uniquified (${tokensUsed} tokens)`);
              }
            } else {
              console.warn(`[AI Uniquify] API error, using original message:`, aiResponse.status);
            }
            }
          }
        } catch (aiError) {
          console.warn(`[AI Uniquify] Error, using original message:`, aiError);
        }
      }

      // Normalize phone number - ensure it starts with +7
      let normalizedPhone = phone.replace(/\D/g, '');
      
      // Handle Russian phone formats:
      // 89991234567 -> 79991234567
      // 79991234567 -> 79991234567  
      // 9991234567 -> 79991234567
      if (normalizedPhone.startsWith('8') && normalizedPhone.length === 11) {
        normalizedPhone = '7' + normalizedPhone.slice(1);
      } else if (normalizedPhone.length === 10 && !normalizedPhone.startsWith('7')) {
        normalizedPhone = '7' + normalizedPhone;
      }
      
      const formattedPhone = `+${normalizedPhone}`;
      
      const apiKey = process.env.TEXTBEE_API_KEY;
      const deviceId = process.env.TEXTBEE_DEVICE_ID;
      
      if (!apiKey || !deviceId) {
        // Fallback to test mode if API credentials not configured
        const smsMessage = await storage.createSmsMessage({
          phone: normalizedPhone,
          message: finalMessage,
          direction: 'outgoing',
          status: 'sent',
          bookingId: bookingId || null,
          companyId: companyId || null,
          clientId: clientId || null,
          clientName: clientName || null,
          textbeeMessageId: `test_${Date.now()}`,
          actionMappings: hasActions ? JSON.stringify(actionMappings) : null,
          isActionPending: hasActions,
          messagePurpose: messagePurpose || 'primary',
        });

        console.log(`[TEST MODE] SMS saved (API not configured):`);
        console.log(`  To: ${normalizedPhone}`);
        if (wasUniquified) console.log(`  [AI Uniquified]`);
        if (hasActions) console.log(`  Actions: ${JSON.stringify(actionMappings)}`);
        
        return res.json({ 
          success: true, 
          data: smsMessage,
          testMode: true,
          wasUniquified,
          originalMessage: wasUniquified ? message : undefined,
          message: "SMS saved (test mode - API not configured)"
        });
      }

      // Send via TextBee API
      const textbeeUrl = `https://api.textbee.dev/api/v1/gateway/devices/${deviceId}/send-sms`;
      
      console.log(`[TextBee] Sending SMS to ${formattedPhone}...`);
      if (wasUniquified) console.log(`[TextBee] Message was AI-uniquified`);
      
      const textbeeResponse = await fetch(textbeeUrl, {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          recipients: [formattedPhone],
          message: finalMessage,
        }),
      });

      const textbeeResult = await textbeeResponse.json();
      
      if (!textbeeResponse.ok) {
        console.error('[TextBee] API Error:', textbeeResult);
        throw new Error(textbeeResult.message || 'Failed to send SMS via TextBee');
      }

      console.log(`[TextBee] SMS sent successfully:`, textbeeResult);
      if (hasActions) console.log(`[TextBee] Waiting for action response, mappings: ${JSON.stringify(actionMappings)}`);

      // Save message to database with success status
      const smsMessage = await storage.createSmsMessage({
        phone: normalizedPhone,
        message: finalMessage,
        direction: 'outgoing',
        status: 'sent',
        bookingId: bookingId || null,
        companyId: companyId || null,
        clientId: clientId || null,
        clientName: clientName || null,
        textbeeMessageId: textbeeResult.data?.messageId || textbeeResult.messageId || null,
        actionMappings: hasActions ? JSON.stringify(actionMappings) : null,
        isActionPending: hasActions,
        messagePurpose: messagePurpose || 'primary',
      });

      res.json({ 
        success: true, 
        data: smsMessage,
        testMode: false,
        wasUniquified,
        originalMessage: wasUniquified ? message : undefined,
        message: "SMS отправлена успешно"
      });
    } catch (error: any) {
      console.error("Error sending SMS:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // ============ SMS Autopilot API (Server-Side Queue) ============
  
  // Start SMS autopilot - server handles the queue processing
  app.post("/api/sms/autopilot/start", async (req, res) => {
    try {
      const { bookings, templateName, messagePurpose, delayMin, delayMax } = req.body;
      
      if (!bookings || !Array.isArray(bookings) || bookings.length === 0) {
        return res.status(400).json({ success: false, message: "Bookings array is required" });
      }
      
      if (!templateName) {
        return res.status(400).json({ success: false, message: "Template name is required" });
      }
      
      const result = startSmsAutopilot({
        bookings,
        templateName,
        messagePurpose: messagePurpose || 'primary',
        delayMin: delayMin || 10,
        delayMax: delayMax || 120,
      });
      
      console.log(`[SMS Autopilot] Started job ${result.jobId} with ${bookings.length} bookings`);
      
      res.json({ 
        success: true, 
        jobId: result.jobId,
        total: bookings.length,
      });
    } catch (error: any) {
      console.error("Error starting SMS autopilot:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });
  
  // Cancel SMS autopilot
  app.post("/api/sms/autopilot/cancel", async (req, res) => {
    try {
      const { jobId } = req.body;
      
      if (!jobId) {
        return res.status(400).json({ success: false, message: "Job ID is required" });
      }
      
      const cancelled = cancelSmsAutopilot(jobId);
      
      if (!cancelled) {
        return res.status(404).json({ success: false, message: "Job not found or already completed" });
      }
      
      console.log(`[SMS Autopilot] Cancelled job ${jobId}`);
      res.json({ success: true });
    } catch (error: any) {
      console.error("Error cancelling SMS autopilot:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });
  
  // Get SMS autopilot status
  app.get("/api/sms/autopilot/status/:jobId", async (req, res) => {
    try {
      const { jobId } = req.params;
      const job = getSmsAutopilotStatus(jobId);
      
      if (!job) {
        return res.status(404).json({ success: false, message: "Job not found" });
      }
      
      res.json({
        success: true,
        data: {
          jobId: job.id,
          status: job.status,
          total: job.total,
          sent: job.sent,
          failed: job.failed,
          currentIndex: job.currentIndex,
          lastResult: job.lastResult,
        },
      });
    } catch (error: any) {
      console.error("Error getting SMS autopilot status:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });
  
  // SSE stream for SMS autopilot progress
  app.get("/api/sms/autopilot/stream/:jobId", async (req, res) => {
    const { jobId } = req.params;
    
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('Content-Encoding', 'identity');
    res.flushHeaders();
    
    const subscribed = subscribeSseClient(jobId, res);
    
    if (!subscribed) {
      res.write(`event: error\ndata: ${JSON.stringify({ message: "Job not found" })}\n\n`);
      res.end();
      return;
    }
    
    // Keep connection alive
    const keepAliveInterval = setInterval(() => {
      res.write(`: keepalive\n\n`);
    }, 30000);
    
    req.on('close', () => {
      clearInterval(keepAliveInterval);
    });
  });

  // Bulk SMS sending endpoint
  app.post("/api/sms/send-bulk", async (req, res) => {
    try {
      const { bookings, message, actionMappings } = req.body;
      
      if (!bookings || !Array.isArray(bookings) || bookings.length === 0) {
        return res.status(400).json({ success: false, message: "Bookings array is required" });
      }
      
      if (!message || !message.trim()) {
        return res.status(400).json({ success: false, message: "Message is required" });
      }

      const apiKey = process.env.TEXTBEE_API_KEY;
      const deviceId = process.env.TEXTBEE_DEVICE_ID;
      const isTestMode = !apiKey || !deviceId;

      const hasActions = actionMappings && Object.keys(actionMappings).length > 0;
      let successCount = 0;
      let failCount = 0;
      const results: any[] = [];

      if (isTestMode) {
        console.log(`[TextBee Bulk TEST MODE] Starting bulk SMS (API not configured) to ${bookings.length} recipients...`);
      } else {
        console.log(`[TextBee Bulk] Starting bulk SMS send to ${bookings.length} recipients...`);
      }

      // Send SMS to each booking with a small delay to avoid rate limiting
      for (const booking of bookings) {
        try {
          const { bookingId, companyId, phone, clientId, clientName } = booking;
          
          if (!phone) {
            // Save failed attempt to DB for audit trail
            await storage.createSmsMessage({
              phone: '',
              message,
              direction: 'outgoing',
              status: 'failed',
              bookingId: bookingId || null,
              companyId: companyId || null,
              clientId: clientId || null,
              clientName: clientName || null,
              actionMappings: hasActions ? JSON.stringify(actionMappings) : null,
              isActionPending: false,
            });
            failCount++;
            results.push({ bookingId, success: false, error: "No phone number" });
            continue;
          }

          // Normalize phone number
          let normalizedPhone = phone.replace(/\D/g, '');
          if (normalizedPhone.startsWith('8') && normalizedPhone.length === 11) {
            normalizedPhone = '7' + normalizedPhone.slice(1);
          } else if (normalizedPhone.length === 10 && !normalizedPhone.startsWith('7')) {
            normalizedPhone = '7' + normalizedPhone;
          }
          
          const formattedPhone = `+${normalizedPhone}`;

          // Test mode: save to DB without sending
          if (isTestMode) {
            const smsMessage = await storage.createSmsMessage({
              phone: normalizedPhone,
              message,
              direction: 'outgoing',
              status: 'sent',
              bookingId: bookingId || null,
              companyId: companyId || null,
              clientId: clientId || null,
              clientName: clientName || null,
              textbeeMessageId: `test_bulk_${Date.now()}_${bookingId}`,
              actionMappings: hasActions ? JSON.stringify(actionMappings) : null,
              isActionPending: hasActions,
            });

            console.log(`[TextBee Bulk TEST] SMS saved for ${formattedPhone} booking ${bookingId}`);
            successCount++;
            results.push({ bookingId, success: true, smsId: smsMessage.id, testMode: true });
            continue;
          }

          // Send via TextBee API
          const textbeeUrl = `https://api.textbee.dev/api/v1/gateway/devices/${deviceId}/send-sms`;
          
          const textbeeResponse = await fetch(textbeeUrl, {
            method: 'POST',
            headers: {
              'x-api-key': apiKey!,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              recipients: [formattedPhone],
              message: message,
            }),
          });

          const textbeeResult = await textbeeResponse.json();
          
          if (!textbeeResponse.ok) {
            console.error(`[TextBee Bulk] Failed to send to ${formattedPhone}:`, textbeeResult);
            // Save failed attempt to DB
            await storage.createSmsMessage({
              phone: normalizedPhone,
              message,
              direction: 'outgoing',
              status: 'failed',
              bookingId: bookingId || null,
              companyId: companyId || null,
              clientId: clientId || null,
              clientName: clientName || null,
              actionMappings: hasActions ? JSON.stringify(actionMappings) : null,
              isActionPending: false,
            });
            failCount++;
            results.push({ bookingId, success: false, error: textbeeResult.message });
            continue;
          }

          // Save message to database
          const smsMessage = await storage.createSmsMessage({
            phone: normalizedPhone,
            message,
            direction: 'outgoing',
            status: 'sent',
            bookingId: bookingId || null,
            companyId: companyId || null,
            clientId: clientId || null,
            clientName: clientName || null,
            textbeeMessageId: textbeeResult.data?.smsBatchId || textbeeResult.data?.messageId || null,
            actionMappings: hasActions ? JSON.stringify(actionMappings) : null,
            isActionPending: hasActions,
          });

          console.log(`[TextBee Bulk] SMS sent to ${formattedPhone} for booking ${bookingId}`);
          successCount++;
          results.push({ bookingId, success: true, smsId: smsMessage.id });

          // Small delay between messages to avoid rate limiting (200ms)
          await new Promise(resolve => setTimeout(resolve, 200));
        } catch (err: any) {
          console.error(`[TextBee Bulk] Error sending to booking ${booking.bookingId}:`, err);
          // Save failed attempt to DB
          try {
            await storage.createSmsMessage({
              phone: booking.phone?.replace(/\D/g, '') || '',
              message,
              direction: 'outgoing',
              status: 'failed',
              bookingId: booking.bookingId || null,
              companyId: booking.companyId || null,
              clientId: booking.clientId || null,
              clientName: booking.clientName || null,
              actionMappings: hasActions ? JSON.stringify(actionMappings) : null,
              isActionPending: false,
            });
          } catch (saveErr) {
            console.error(`[TextBee Bulk] Failed to save error record:`, saveErr);
          }
          failCount++;
          results.push({ bookingId: booking.bookingId, success: false, error: err.message });
        }
      }

      console.log(`[TextBee Bulk] Completed: ${successCount} success, ${failCount} failed${isTestMode ? ' (TEST MODE)' : ''}`);

      res.json({ 
        success: true, 
        data: {
          successCount,
          failCount,
          results,
          testMode: isTestMode,
        },
        message: isTestMode 
          ? `[TEST MODE] Сохранено: ${successCount}, Ошибок: ${failCount}`
          : `Отправлено: ${successCount}, Ошибок: ${failCount}`
      });
    } catch (error: any) {
      console.error("Error in bulk SMS send:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Helper function to process auto-action for digit responses
  async function processAutoAction(normalizedPhone: string, messageText: string) {
    const trimmedMessage = messageText.trim();
    if (!['1', '2', '3'].includes(trimmedMessage)) return;
    
    console.log(`[Auto-Action] Processing digit response "${trimmedMessage}" from ${normalizedPhone}`);
    
    // Find pending action for this phone
    const pendingAction = await storage.findPendingActionByPhone(normalizedPhone);
    
    if (!pendingAction || !pendingAction.actionMappings) {
      console.log(`[Auto-Action] No pending action found for phone ${normalizedPhone}`);
      return;
    }
    
    try {
      const mappings = JSON.parse(pendingAction.actionMappings);
      const action = mappings[trimmedMessage];
      
      if (!action || !pendingAction.bookingId || !pendingAction.companyId) {
        console.log(`[Auto-Action] Missing action or booking data for ${normalizedPhone}`);
        return;
      }
      
      console.log(`[Auto-Action] Executing action "${action}" for booking ${pendingAction.bookingId}`);
      
      let actionSuccess = false;
      
      // Execute action based on mapping
      // Note: This is a background process, using default service for legacy tenant
      if (action === 'confirm') {
        await yclientsService.updateRecordAttendance(
          pendingAction.bookingId,
          pendingAction.companyId,
          2 // attendance: 2 = confirmed
        );
        console.log(`[Auto-Action] Booking ${pendingAction.bookingId} confirmed via SMS`);
        actionSuccess = true;
      } else if (action === 'transfer') {
        console.log(`[Auto-Action] Transfer requested for booking ${pendingAction.bookingId}`);
        actionSuccess = true;
      } else if (action === 'cancel') {
        console.log(`[Auto-Action] Cancel requested by client for booking ${pendingAction.bookingId}`);
        actionSuccess = true;
      }
      
      if (actionSuccess) {
        await storage.markActionHandled(pendingAction.id, action, action);
        console.log(`[Auto-Action] Action "${action}" completed for SMS ${pendingAction.id}`);
        
        // Send auto-reply SMS if configured - ОБЯЗАТЕЛЬНО с уникализацией
        try {
          const autoReply = await storage.getSmsAutoReplyByCompanyAndAction(pendingAction.companyId, action);
          if (autoReply && autoReply.templateId) {
            const template = await storage.getSmsTemplateById(autoReply.templateId);
            if (template && template.isActive) {
              console.log(`[Auto-Reply] Found template "${template.name}" for action "${action}"`);
              
              const aiSettings = await storage.getAiSettings();
              if (!aiSettings?.apiKeyEncrypted || !aiSettings.isEnabled) {
                console.error(`[Auto-Reply] AI disabled - NOT sending template SMS to avoid non-unique content`);
                return; // НЕ отправляем без уникализации
              }
              
              let decryptedKey: string;
              try {
                decryptedKey = decrypt(aiSettings.apiKeyEncrypted);
              } catch (e) {
                console.error(`[Auto-Reply] Failed to decrypt API key - NOT sending`);
                return; // НЕ отправляем без уникализации
              }
              
              const templateSystemPrompt = `Ты - помощник для перефразирования SMS сообщений клиникам.

ВАЖНО: При перефразировании текста ты ОБЯЗАТЕЛЬНО должен:
1. СОХРАНИТЬ ВСЕ МАКРОСЫ без изменений: {client_name}, {visit_date}, {visit_time}, {service_title}, {service_price}, {branch_address}
2. НИКОГДА НЕ ИСПОЛЬЗУЙ слова "стоимость", "цена", "оплата", "заплатить", "платёж", "тариф"
3. НИКОГДА НЕ ИСПОЛЬЗУЙ эмодзи или смайлики
4. Сохранить смысл сообщения
5. Немного изменить формулировки чтобы текст был уникальным
6. Сохранить вежливый и деловой тон

Верни ТОЛЬКО перефразированный текст, без пояснений.`;

              const MAX_RETRIES = 3;
              const RETRY_DELAYS = [0, 3000, 5000];
              let uniquifiedContent: string | null = null;
              let lastError = '';
              
              for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
                if (attempt > 1) {
                  console.log(`[Auto-Reply] Retry ${attempt}/${MAX_RETRIES}...`);
                  await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS[attempt-1]));
                }
                
                console.log(`[Auto-Reply] AI attempt ${attempt}/${MAX_RETRIES}`);
                
                try {
                  const controller = new AbortController();
                  const timeoutId = setTimeout(() => controller.abort(), 60000);
                  
                  const aiResponse = await fetch(`${aiSettings.baseUrl}/chat/completions`, {
                    method: 'POST',
                    headers: {
                      'Authorization': `Bearer ${decryptedKey}`,
                      'Content-Type': 'application/json',
                      'HTTP-Referer': 'https://yclients-dashboard.replit.app',
                      'X-Title': 'YClients SMS Auto-Reply Uniquify',
                    },
                    body: JSON.stringify({
                      model: aiSettings.model,
                      messages: [
                        { role: 'system', content: templateSystemPrompt },
                        { role: 'user', content: template.content }
                      ],
                      temperature: aiSettings.temperature || 0.7,
                      max_tokens: 300,
                      stream: false,
                    }),
                    signal: controller.signal,
                  });
                  clearTimeout(timeoutId);
                  
                  if (!aiResponse.ok) {
                    lastError = `API error ${aiResponse.status}`;
                    console.error(`[Auto-Reply] Attempt ${attempt}: ${lastError}`);
                    continue;
                  }
                  
                  // Read response with 30s timeout
                  const aiDataText = await Promise.race([
                    aiResponse.text(),
                    new Promise<string>((_, reject) => 
                      setTimeout(() => reject(new Error('Read timeout')), 30000)
                    )
                  ]);
                  const aiData = JSON.parse(aiDataText);
                  const uniquified = aiData.choices?.[0]?.message?.content?.trim();
                  
                  if (!uniquified) {
                    lastError = 'Empty response';
                    console.error(`[Auto-Reply] Attempt ${attempt}: ${lastError}`);
                    continue;
                  }
                  
                  // Verify macros preserved
                  const macros = ['{client_name}', '{visit_date}', '{visit_time}', '{service_title}', '{service_price}', '{branch_address}'];
                  let macrosOk = true;
                  for (const macro of macros) {
                    if (template.content.includes(macro) && !uniquified.includes(macro)) {
                      lastError = `Lost macro ${macro}`;
                      macrosOk = false;
                      break;
                    }
                  }
                  if (!macrosOk) {
                    console.error(`[Auto-Reply] Attempt ${attempt}: ${lastError}`);
                    continue;
                  }
                  
                  // Success!
                  uniquifiedContent = uniquified;
                  console.log(`[Auto-Reply] AI SUCCESS on attempt ${attempt}`);
                  
                  storage.saveAiUniquifyHistory({
                    originalText: template.content,
                    uniquifiedText: uniquified,
                    model: aiSettings.model,
                    tokensUsed: aiData.usage?.total_tokens || 0,
                  }).catch(err => console.error('[Auto-Reply] History save failed:', err));
                  
                  break;
                  
                } catch (attemptError: any) {
                  lastError = attemptError.message;
                  console.error(`[Auto-Reply] Attempt ${attempt} exception: ${lastError}`);
                  continue;
                }
              }
              
              // Если уникализация провалилась - НЕ отправляем
              if (!uniquifiedContent) {
                console.error(`[Auto-Reply] All ${MAX_RETRIES} attempts failed. NOT sending template SMS. Last error: ${lastError}`);
                return; // НЕ отправляем без уникализации
              }
              
              const booking = await storage.getBooking(pendingAction.bookingId);
              const company = await storage.getCompanyById(pendingAction.companyId);
              
              const fullData = booking?.fullData as any;
              const macroData = {
                clientName: fullData?.client?.name || fullData?.clients?.[0]?.name || pendingAction.clientName || undefined,
                visitDate: booking?.datetime ? new Date(booking.datetime * 1000) : undefined,
                serviceTitle: fullData?.services?.[0]?.title,
                servicePrice: fullData?.services?.[0]?.cost || undefined,
                branchName: company?.shortTitle || company?.publicTitle || company?.title,
                branchAddress: company?.address || undefined,
                branchPhone: company?.phone || undefined,
                branchCity: company?.city || undefined,
              };
              
              // Apply macros to uniquified template
              const replyMessage = substituteSmsMarcos(uniquifiedContent, macroData);
              console.log(`[Auto-Reply] Sending uniquified: "${replyMessage.substring(0, 50)}..."`);
              
              const apiKey = process.env.TEXTBEE_API_KEY;
              const deviceId = process.env.TEXTBEE_DEVICE_ID;
              
              if (apiKey && deviceId) {
                const textbeeUrl = `https://api.textbee.dev/api/v1/gateway/devices/${deviceId}/send-sms`;
                const textbeeResponse = await fetch(textbeeUrl, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': apiKey,
                  },
                  body: JSON.stringify({
                    recipients: [normalizedPhone.startsWith('+') ? normalizedPhone : `+${normalizedPhone}`],
                    message: replyMessage,
                  }),
                });
                
                if (textbeeResponse.ok) {
                  const textbeeResult = await textbeeResponse.json();
                  await storage.createSmsMessage({
                    phone: normalizedPhone,
                    message: replyMessage,
                    direction: 'outgoing',
                    status: 'sent',
                    clientName: pendingAction.clientName || null,
                    clientId: pendingAction.clientId || null,
                    bookingId: pendingAction.bookingId,
                    companyId: pendingAction.companyId,
                    textbeeMessageId: textbeeResult.data?.messageId || null,
                  });
                  console.log(`[Auto-Reply] Sent successfully to ${normalizedPhone}`);
                } else {
                  console.error(`[Auto-Reply] Failed to send:`, await textbeeResponse.text());
                }
              }
            }
          }
        } catch (autoReplyError: any) {
          console.error(`[Auto-Reply] Error sending auto-reply:`, autoReplyError.message);
        }
      }
    } catch (parseError) {
      console.error(`[Auto-Action] Error parsing action mappings:`, parseError);
    }
  }

  // Internal function to sync SMS (used by both API endpoint and auto-polling)
  let smsSyncStructureLogged = false;
  async function syncReceivedSmsInternal(): Promise<{ total: number; new: number }> {
    const apiKey = process.env.TEXTBEE_API_KEY;
    const deviceId = process.env.TEXTBEE_DEVICE_ID;
    
    if (!apiKey || !deviceId) {
      return { total: 0, new: 0 };
    }

    const textbeeUrl = `https://api.textbee.dev/api/v1/gateway/devices/${deviceId}/get-received-sms`;
    
    const textbeeResponse = await fetch(textbeeUrl, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
      },
    });

    const textbeeResult = await textbeeResponse.json();
    
    if (!textbeeResponse.ok) {
      const errorMessage = textbeeResult.message || 'Failed to fetch SMS from TextBee';
      // Include status code in error for throttle detection
      throw new Error(`${textbeeResponse.status}: ${errorMessage}`);
    }

    const receivedMessages = textbeeResult.data || [];
    let newCount = 0;
    
    // Log first message structure once for debugging (to find direction/type field)
    if (receivedMessages.length > 0 && !smsSyncStructureLogged) {
      console.log('[SMS Sync] Sample message structure:', JSON.stringify(receivedMessages[0], null, 2));
      smsSyncStructureLogged = true;
    }
    
    for (const msg of receivedMessages) {
      const senderPhone = msg.sender || msg.from || '';
      const normalizedPhone = senderPhone.replace(/\D/g, '');
      const messageText = msg.message || msg.body || '';
      const messageId = msg._id || msg.id || msg.messageId;
      
      if (!normalizedPhone || !messageText) continue;
      
      // Skip outgoing messages if TextBee provides type/direction field
      const msgType = msg.type || msg.direction || msg.messageType;
      if (msgType === 'outgoing' || msgType === 'sent' || msgType === 'outbox') {
        continue;
      }
      
      // Check if message already exists by textbeeMessageId only
      const existingMessages = await storage.getSmsMessages({ phone: normalizedPhone });
      
      // Check 1: Same textbeeMessageId
      const existsByMessageId = messageId && existingMessages.some(m => m.textbeeMessageId === messageId);
      
      // Check 2: Same text already exists as OUTGOING (prevent duplicating our own messages)
      const existsAsOutgoing = existingMessages.some(m => 
        m.direction === 'outgoing' && m.message === messageText
      );
      
      if (existsByMessageId || existsAsOutgoing) {
        continue;
      }
      
      const client = await storage.searchClientByPhone(normalizedPhone);
      
      await storage.createSmsMessage({
        phone: normalizedPhone,
        message: messageText,
        direction: 'incoming',
        status: 'delivered',
        clientName: client?.name || null,
        clientId: client?.id || null,
        textbeeMessageId: messageId,
      });
      newCount++;
      
      // Process auto-action for digit responses
      await processAutoAction(normalizedPhone, messageText);
    }

    return { total: receivedMessages.length, new: newCount };
  }

  // Dynamic SMS polling with exponential backoff on throttling
  const BASE_POLL_INTERVAL = 30000; // 30 seconds base
  const MAX_POLL_INTERVAL = 300000; // 5 minutes max
  let currentPollInterval = BASE_POLL_INTERVAL;
  let smsPollingActive = false;
  let pollTimeoutId: NodeJS.Timeout | null = null;
  
  async function pollSms() {
    if (smsPollingActive) {
      schedulePoll();
      return;
    }
    
    const apiKey = process.env.TEXTBEE_API_KEY;
    const deviceId = process.env.TEXTBEE_DEVICE_ID;
    if (!apiKey || !deviceId) {
      schedulePoll();
      return;
    }
    
    smsPollingActive = true;
    try {
      const result = await syncReceivedSmsInternal();
      if (result.new > 0) {
        console.log(`[SMS Polling] Synced ${result.new} new messages`);
      }
      // Success - reset to base interval
      if (currentPollInterval > BASE_POLL_INTERVAL) {
        console.log(`[SMS Polling] Success, resetting interval to ${BASE_POLL_INTERVAL/1000}s`);
        currentPollInterval = BASE_POLL_INTERVAL;
      }
    } catch (error: any) {
      // Check for throttling errors
      const isThrottled = error.message?.includes('Too Many Requests') || 
                          error.message?.includes('ThrottlerException') ||
                          error.message?.includes('429');
      
      if (isThrottled) {
        // Exponential backoff - double the interval up to max
        currentPollInterval = Math.min(currentPollInterval * 2, MAX_POLL_INTERVAL);
        console.log(`[SMS Polling] Throttled, backing off to ${currentPollInterval/1000}s`);
      } else {
        console.error('[SMS Polling] Error:', error.message);
      }
    } finally {
      smsPollingActive = false;
      schedulePoll();
    }
  }
  
  function schedulePoll() {
    if (pollTimeoutId) clearTimeout(pollTimeoutId);
    pollTimeoutId = setTimeout(pollSms, currentPollInterval);
  }
  
  // Start polling
  schedulePoll();
  console.log('[SMS Polling] Started automatic SMS sync with dynamic interval (30s-5min)');

  // Fetch received SMS from TextBee API (for manual sync)
  app.post("/api/sms/sync-received", async (req, res) => {
    try {
      const apiKey = process.env.TEXTBEE_API_KEY;
      const deviceId = process.env.TEXTBEE_DEVICE_ID;
      
      if (!apiKey || !deviceId) {
        return res.status(400).json({ 
          success: false, 
          message: "TextBee API credentials not configured" 
        });
      }

      console.log('[TextBee] Manual sync requested...');
      const result = await syncReceivedSmsInternal();
      console.log(`[TextBee] Manual sync: ${result.new} new messages`);

      res.json({ 
        success: true, 
        data: result,
        message: `Синхронизировано ${result.new} новых сообщений`
      });
    } catch (error: any) {
      console.error("Error syncing received SMS:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Get TextBee connection status
  app.get("/api/sms/status", async (req, res) => {
    try {
      const apiKey = process.env.TEXTBEE_API_KEY;
      const deviceId = process.env.TEXTBEE_DEVICE_ID;
      
      if (!apiKey || !deviceId) {
        return res.json({ 
          success: true, 
          data: { 
            connected: false, 
            testMode: true,
            message: "API credentials not configured" 
          }
        });
      }

      // Test connection by fetching device info
      const textbeeUrl = `https://api.textbee.dev/api/v1/gateway/devices/${deviceId}/get-received-sms?limit=1`;
      
      const textbeeResponse = await fetch(textbeeUrl, {
        method: 'GET',
        headers: {
          'x-api-key': apiKey,
        },
      });

      const connected = textbeeResponse.ok;

      res.json({ 
        success: true, 
        data: { 
          connected,
          testMode: false,
          deviceId: deviceId.slice(0, 8) + '...',
          message: connected ? "Connected to TextBee" : "Connection failed"
        }
      });
    } catch (error: any) {
      console.error("Error checking TextBee status:", error);
      res.json({ 
        success: true, 
        data: { 
          connected: false, 
          testMode: true,
          message: error.message 
        }
      });
    }
  });

  // Webhook for incoming SMS from TextBee
  app.post("/api/sms/webhook", async (req, res) => {
    try {
      console.log("Received SMS webhook:", req.body);
      
      const { webhookEvent, from, message, messageId, smsId, recipient, status, sender } = req.body;
      
      // Handle delivery status updates
      if (webhookEvent === 'MESSAGE_DELIVERED' || webhookEvent === 'MESSAGE_SENT') {
        // Update existing message status if needed
        console.log(`SMS ${webhookEvent}: ${recipient}, status: ${status}`);
        return res.json({ success: true, message: `Status update received: ${webhookEvent}` });
      }
      
      // Handle incoming SMS (MESSAGE_RECEIVED event)
      // TextBee uses 'sender' field for incoming SMS
      const senderPhone = sender || from || recipient;
      const smsMessage = message;
      
      if (!senderPhone || !smsMessage) {
        console.log("Missing data - sender:", senderPhone, "message:", smsMessage);
        return res.status(400).json({ success: false, message: "Invalid webhook data - missing phone or message" });
      }

      // Normalize phone number
      const normalizedPhone = senderPhone.replace(/\D/g, '');
      
      // Try to find client name
      const client = await storage.searchClientByPhone(normalizedPhone);
      
      // Save incoming message
      const savedMessage = await storage.createSmsMessage({
        phone: normalizedPhone,
        message: smsMessage,
        direction: 'incoming',
        status: 'delivered',
        clientName: client?.name || null,
        clientId: client?.id || null,
        textbeeMessageId: messageId || smsId || null,
      });

      // Process auto-action for digit responses (1, 2, 3) using shared function
      await processAutoAction(normalizedPhone, smsMessage);

      res.json({ success: true, data: savedMessage });
    } catch (error: any) {
      console.error("Error processing SMS webhook:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Transfer API routes
  app.get("/api/transfers", async (req, res) => {
    try {
      const transfers = await storage.getAllTransfers();
      res.json({ success: true, data: transfers });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.post("/api/transfers/:bookingId/ignore", async (req, res) => {
    try {
      const bookingId = parseInt(req.params.bookingId, 10);
      if (isNaN(bookingId)) {
        return res.status(400).json({ success: false, message: "Invalid booking ID" });
      }
      await storage.ignoreTransfer(bookingId);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Cancellation API routes
  app.get("/api/cancellations", async (req, res) => {
    try {
      const cancellations = await storage.getAllCancellations();
      res.json({ success: true, data: cancellations });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.post("/api/cancellations/:bookingId/ignore", async (req, res) => {
    try {
      const bookingId = parseInt(req.params.bookingId, 10);
      if (isNaN(bookingId)) {
        return res.status(400).json({ success: false, message: "Invalid booking ID" });
      }
      await storage.ignoreCancellation(bookingId);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Local Confirmation API routes
  app.get("/api/confirmations", async (req, res) => {
    try {
      const { start_date, end_date, company_id } = req.query;
      
      const filters: { startDate?: Date; endDate?: Date; companyId?: number } = {};
      
      if (start_date) {
        filters.startDate = new Date(start_date as string);
      }
      if (end_date) {
        filters.endDate = new Date(end_date as string);
      }
      if (company_id && company_id !== "all") {
        filters.companyId = Number(company_id);
      }
      
      const confirmations = await storage.getLocalConfirmations(filters);
      res.json({ success: true, data: confirmations });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.get("/api/confirmations/booking-ids", async (req, res) => {
    try {
      const { start_date, end_date, company_id } = req.query;
      
      const filters: { startDate?: Date; endDate?: Date; companyId?: number } = {};
      
      if (start_date) {
        filters.startDate = new Date(start_date as string);
      }
      if (end_date) {
        filters.endDate = new Date(end_date as string);
      }
      if (company_id && company_id !== "all") {
        filters.companyId = Number(company_id);
      }
      
      const bookingIds = await storage.getConfirmedBookingIds(filters);
      res.json({ success: true, data: bookingIds });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Get client responses for bookings (transfer/cancel from SMS)
  app.post("/api/confirmations/client-responses", async (req, res) => {
    try {
      const { bookingIds } = req.body;
      
      if (!bookingIds || !Array.isArray(bookingIds)) {
        return res.status(400).json({ success: false, message: "bookingIds array is required" });
      }
      
      const responses = await storage.getBookingClientResponses(bookingIds);
      // Convert Map to object for JSON
      const data: Record<number, string> = {};
      responses.forEach((value, key) => {
        data[key] = value;
      });
      
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.post("/api/confirmations", async (req, res) => {
    try {
      const { bookingId, companyId, confirmedBy } = req.body;
      
      if (!bookingId || !companyId) {
        return res.status(400).json({ success: false, message: "bookingId and companyId are required" });
      }
      
      const confirmation = await storage.createLocalConfirmation({
        bookingId,
        companyId,
        confirmedBy: confirmedBy || null,
      });
      
      res.json({ success: true, data: confirmation });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.delete("/api/confirmations/:bookingId", async (req, res) => {
    try {
      const bookingId = Number(req.params.bookingId);
      await storage.deleteLocalConfirmation(bookingId);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // AI Uniquify Settings (уникализатор)
  app.get("/api/ai/settings", async (req, res) => {
    try {
      const settings = await storage.getAiSettings();
      if (!settings) {
        return res.json({ 
          success: true, 
          data: {
            provider: 'moonshot',
            model: 'kimi-k2-0711-preview',
            baseUrl: 'https://api.moonshot.ai/v1',
            isEnabled: false,
            isConfigured: false,
            temperature: 0.7,
            systemPrompt: "Ты помощник для уникализации SMS сообщений. Перефразируй текст, сохраняя смысл и ключевую информацию (дату, время, адрес). Используй разговорный дружелюбный тон. Не добавляй новую информацию. Ответ должен быть не длиннее оригинала."
          }
        });
      }
      // Не возвращаем API ключ на клиент, только флаг isConfigured
      res.json({ 
        success: true, 
        data: {
          provider: settings.provider,
          model: settings.model,
          baseUrl: settings.baseUrl,
          isEnabled: settings.isEnabled,
          isConfigured: !!settings.apiKeyEncrypted,
          temperature: settings.temperature,
          systemPrompt: settings.systemPrompt,
        }
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.post("/api/ai/settings", async (req, res) => {
    try {
      const { provider, model, baseUrl, apiKey, isEnabled, temperature, systemPrompt, clearApiKey } = req.body;
      
      const updateData: any = {};
      if (provider !== undefined) updateData.provider = provider;
      if (model !== undefined) updateData.model = model;
      if (baseUrl !== undefined) updateData.baseUrl = baseUrl;
      
      // Обработка API ключа: можно установить новый, очистить, или оставить без изменений
      if (clearApiKey === true) {
        // Явная очистка ключа - также отключаем уникализацию
        updateData.apiKeyEncrypted = null;
        updateData.isEnabled = false;
      } else if (apiKey !== undefined && apiKey.trim()) {
        updateData.apiKeyEncrypted = encrypt(apiKey.trim());
      }
      
      if (isEnabled !== undefined && !updateData.hasOwnProperty('isEnabled')) {
        updateData.isEnabled = isEnabled;
      }
      if (temperature !== undefined) updateData.temperature = temperature;
      if (systemPrompt !== undefined) updateData.systemPrompt = systemPrompt;
      
      const settings = await storage.saveAiSettings(updateData);
      
      res.json({ 
        success: true, 
        data: {
          provider: settings.provider,
          model: settings.model,
          baseUrl: settings.baseUrl,
          isEnabled: settings.isEnabled,
          isConfigured: !!settings.apiKeyEncrypted,
          temperature: settings.temperature,
          systemPrompt: settings.systemPrompt,
        }
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // AI Uniquify - обработка текста
  app.post("/api/ai/uniquify", async (req, res) => {
    try {
      const { text } = req.body;
      
      if (!text) {
        return res.status(400).json({ success: false, message: "Text is required" });
      }
      
      const settings = await storage.getAiSettings();
      if (!settings?.apiKeyEncrypted) {
        return res.status(400).json({ success: false, message: "AI API key not configured" });
      }
      
      if (!settings.isEnabled) {
        return res.status(400).json({ success: false, message: "AI uniquify is disabled" });
      }
      
      // Расшифровываем API ключ
      let decryptedKey: string;
      try {
        decryptedKey = decrypt(settings.apiKeyEncrypted);
      } catch (e) {
        return res.status(500).json({ success: false, message: "Failed to decrypt API key" });
      }
      
      // Вызов Moonshot.ai Kimi API с таймаутом 60 секунд
      console.log(`[AI Uniquify] Starting request to ${settings.baseUrl} with model ${settings.model}...`);
      const startTime = Date.now();
      
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 60000); // 60 секунд таймаут
      
      let response;
      try {
        response = await fetch(`${settings.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${decryptedKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: settings.model,
            messages: [
              { role: 'system', content: settings.systemPrompt || `Перефразируй текст SMS, сохраняя смысл.
ВАЖНО:
- НИКОГДА НЕ ИСПОЛЬЗУЙ слова "стоимость", "цена", "оплата", "заплатить", "платёж", "тариф" - для цены используй только макрос {service_price}
- НИКОГДА НЕ ИСПОЛЬЗУЙ эмодзи и смайлики` },
              { role: 'user', content: text }
            ],
            temperature: settings.temperature || 0.7,
            max_tokens: 200,
          }),
          signal: controller.signal,
        });
      } catch (fetchError: any) {
        clearTimeout(timeoutId);
        if (fetchError.name === 'AbortError') {
          console.error(`[AI Uniquify] Request timed out after 60 seconds`);
          return res.status(504).json({ success: false, message: "AI API request timed out (60s)" });
        }
        throw fetchError;
      }
      clearTimeout(timeoutId);
      
      console.log(`[AI Uniquify] Response received in ${Date.now() - startTime}ms, status: ${response.status}`);
      
      if (!response.ok) {
        const errorText = await response.text();
        console.error('[AI Uniquify] API error:', response.status, errorText);
        return res.status(500).json({ success: false, message: `AI API error: ${response.status}` });
      }
      
      const data = await response.json();
      const uniquifiedText = data.choices?.[0]?.message?.content?.trim() || text;
      const tokensUsed = data.usage?.total_tokens || 0;
      
      // Сохраняем в историю
      await storage.saveAiUniquifyHistory({
        originalText: text,
        uniquifiedText,
        model: settings.model,
        tokensUsed,
      });
      
      res.json({ 
        success: true, 
        data: {
          original: text,
          uniquified: uniquifiedText,
          tokensUsed,
        }
      });
    } catch (error: any) {
      console.error('[AI Uniquify] Error:', error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // AI Uniquify Template - специальный endpoint для уникализации SMS шаблонов
  // Сохраняет макросы {client_name}, {visit_date} и блок с цифрами 1-2-3
  // ВАЖНО: Не отправляем SMS без успешной уникализации - делаем 3 попытки
  app.post("/api/ai/uniquify-template", async (req, res) => {
    try {
      const { template, preserveDigitBlock = true } = req.body;
      
      if (!template) {
        return res.status(400).json({ success: false, message: "Template is required" });
      }
      
      // Медицинские коды типа "А14.01.013" удаляются при подстановке макроса {service_title}
      // в функции substituteSmsMarcos, а не здесь
      
      const settings = await storage.getAiSettings();
      if (!settings?.apiKeyEncrypted || !settings.isEnabled) {
        // AI выключен - возвращаем ОШИБКУ, не разрешаем отправку без уникализации
        return res.status(400).json({ 
          success: false, 
          message: "AI уникализация отключена. Включите AI в настройках для отправки SMS."
        });
      }
      
      // Расшифровываем API ключ
      let decryptedKey: string;
      try {
        decryptedKey = decrypt(settings.apiKeyEncrypted);
      } catch (e) {
        return res.status(500).json({ 
          success: false, 
          message: "Не удалось расшифровать API ключ. Проверьте настройки AI."
        });
      }
      
      // Обязательные правила которые ВСЕГДА добавляются (не редактируемые)
      const mandatoryRules = `
КРИТИЧЕСКИ ВАЖНЫЕ ПРАВИЛА (НАРУШАТЬ НЕЛЬЗЯ):
1. СОХРАНИ ВСЕ МАКРОСЫ без изменений: {client_name}, {visit_date}, {visit_time}, {service_title}, {service_price}, {branch_address} - эти конструкции в фигурных скобках НЕЛЬЗЯ менять, удалять или переводить
${preserveDigitBlock ? `2. СОХРАНИ БЛОК С ЦИФРАМИ ДОСЛОВНО БЕЗ ЛЮБЫХ ИЗМЕНЕНИЙ:
"Для подтверждения/отмены или переноса записи - ответьте одной цифрой:

1 - Подтвердить запись
2 - Перенести запись  
3 - Отменить запись"

ЭТОТ БЛОК ДОЛЖЕН ОСТАТЬСЯ ТОЧНО ТАКИМ ЖЕ, СЛОВО В СЛОВО!` : ''}
3. НИКОГДА НЕ ИСПОЛЬЗУЙ слова "стоимость", "цена", "оплата", "заплатить", "платёж", "тариф" и любые слова о деньгах
4. НИКОГДА НЕ ИСПОЛЬЗУЙ эмодзи и смайлики

Верни ТОЛЬКО перефразированный текст, без пояснений и комментариев.`;
      
      // Пользовательский промпт (стиль/тон) + обязательные правила
      const userPrompt = settings.systemPrompt || 'Перефразируй текст SMS, сохраняя смысл. Используй вежливый деловой тон.';
      const templateSystemPrompt = `${userPrompt}\n\n${mandatoryRules}`;

      const MAX_RETRIES = 3;
      const RETRY_DELAYS = [0, 3000, 5000]; // Первая попытка сразу, потом 3с, потом 5с
      
      let lastError = '';
      
      for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        // Пауза перед повторной попыткой
        if (attempt > 1) {
          console.log(`[AI Template Uniquify] Retry ${attempt}/${MAX_RETRIES} after ${RETRY_DELAYS[attempt-1]}ms...`);
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS[attempt-1]));
        }
        
        console.log(`[AI Template Uniquify] Attempt ${attempt}/${MAX_RETRIES} starting...`);
        const startTime = Date.now();
        
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 60000); // 60 секунд на запрос
          
          let response;
          try {
            response = await fetch(`${settings.baseUrl}/chat/completions`, {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${decryptedKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                model: settings.model,
                messages: [
                  { role: 'system', content: templateSystemPrompt },
                  { role: 'user', content: template }
                ],
                temperature: settings.temperature || 0.7,
                max_tokens: 500,
                stream: false,
              }),
              signal: controller.signal,
            });
          } catch (fetchError: any) {
            clearTimeout(timeoutId);
            lastError = fetchError.name === 'AbortError' ? 'Таймаут запроса (60с)' : fetchError.message;
            console.error(`[AI Template Uniquify] Attempt ${attempt} fetch error:`, lastError);
            continue; // Следующая попытка
          }
          clearTimeout(timeoutId);
          
          console.log(`[AI Template Uniquify] Response in ${Date.now() - startTime}ms, status: ${response.status}`);
          
          if (!response.ok) {
            const errorText = await response.text();
            lastError = `API ошибка ${response.status}: ${errorText.substring(0, 100)}`;
            console.error(`[AI Template Uniquify] Attempt ${attempt} API error:`, response.status);
            continue; // Следующая попытка
          }
          
          // Читаем тело ответа с таймаутом 30 секунд
          let data;
          try {
            const textPromise = response.text();
            const timeoutPromise = new Promise<never>((_, reject) => 
              setTimeout(() => reject(new Error('Response body read timeout')), 30000)
            );
            
            const responseText = await Promise.race([textPromise, timeoutPromise]);
            console.log(`[AI Template Uniquify] Raw response length: ${responseText.length}`);
            data = JSON.parse(responseText);
          } catch (parseError: any) {
            lastError = `Ошибка чтения ответа: ${parseError.message}`;
            console.error(`[AI Template Uniquify] Attempt ${attempt} parse error:`, parseError.message);
            continue; // Следующая попытка
          }
          
          const uniquifiedText = data.choices?.[0]?.message?.content?.trim();
          const tokensUsed = data.usage?.total_tokens || 0;
          
          if (!uniquifiedText) {
            lastError = 'AI вернул пустой ответ';
            console.error(`[AI Template Uniquify] Attempt ${attempt}: empty response`);
            continue; // Следующая попытка
          }
          
          console.log(`[AI Template Uniquify] Tokens: ${tokensUsed}, length: ${uniquifiedText.length}`);
          
          // Проверяем что макросы сохранились
          const macros = ['{client_name}', '{visit_date}', '{visit_time}', '{service_title}', '{service_price}', '{branch_address}'];
          let macrosOk = true;
          for (const macro of macros) {
            if (template.includes(macro) && !uniquifiedText.includes(macro)) {
              lastError = `AI потерял макрос ${macro}`;
              console.warn(`[AI Template Uniquify] Attempt ${attempt}: Macro ${macro} lost`);
              macrosOk = false;
              break;
            }
          }
          if (!macrosOk) continue; // Следующая попытка
          
          // Проверяем что блок с цифрами сохранился
          if (preserveDigitBlock) {
            const digitPatterns = [
              /1\s*[-–—]\s*[Пп]одтвердить/,
              /2\s*[-–—]\s*[Пп]еренести/,
              /3\s*[-–—]\s*[Оо]тменить/
            ];
            let digitBlockOk = true;
            for (const pattern of digitPatterns) {
              if (pattern.test(template) && !pattern.test(uniquifiedText)) {
                lastError = 'AI изменил блок с цифрами 1-2-3';
                console.warn(`[AI Template Uniquify] Attempt ${attempt}: digit block modified`);
                digitBlockOk = false;
                break;
              }
            }
            if (!digitBlockOk) continue; // Следующая попытка
          }
          
          // Успех! Уникализация прошла корректно
          console.log(`[AI Template Uniquify] SUCCESS on attempt ${attempt}`);
          
          // Сохраняем в историю асинхронно
          storage.saveAiUniquifyHistory({
            originalText: template,
            uniquifiedText,
            model: settings.model,
            tokensUsed,
          }).catch(err => console.error('[AI Template Uniquify] Failed to save history:', err));
          
          return res.json({ 
            success: true, 
            data: {
              original: template,
              uniquified: uniquifiedText,
              tokensUsed,
              aiUsed: true,
              attempts: attempt,
            }
          });
          
        } catch (attemptError: any) {
          lastError = attemptError.message;
          console.error(`[AI Template Uniquify] Attempt ${attempt} exception:`, attemptError.message);
          continue; // Следующая попытка
        }
      }
      
      // Все попытки провалились - возвращаем ОШИБКУ, НЕ отправляем шаблон
      console.error(`[AI Template Uniquify] All ${MAX_RETRIES} attempts failed. Last error: ${lastError}`);
      return res.status(500).json({ 
        success: false, 
        message: `Не удалось уникализировать SMS после ${MAX_RETRIES} попыток. ${lastError}. SMS не будет отправлено.`
      });
      
    } catch (error: any) {
      console.error('[AI Template Uniquify] Fatal error:', error);
      return res.status(500).json({ 
        success: false, 
        message: `Критическая ошибка уникализации: ${error.message}. SMS не будет отправлено.`
      });
    }
  });

  // AI Uniquify History
  app.get("/api/ai/history", async (req, res) => {
    try {
      const limit = Number(req.query.limit) || 50;
      const history = await storage.getAiUniquifyHistory(limit);
      res.json({ success: true, data: history });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Test AI connection
  app.post("/api/ai/test", async (req, res) => {
    try {
      const settings = await storage.getAiSettings();
      if (!settings?.apiKeyEncrypted) {
        return res.status(400).json({ success: false, message: "API key not configured" });
      }
      
      let decryptedKey: string;
      try {
        decryptedKey = decrypt(settings.apiKeyEncrypted);
      } catch (e) {
        return res.json({ success: false, message: "Failed to decrypt API key" });
      }
      
      const response = await fetch(`${settings.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${decryptedKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: settings.model,
          messages: [
            { role: 'user', content: 'Привет! Скажи "OK" если всё работает.' }
          ],
          max_tokens: 10,
        }),
      });
      
      if (!response.ok) {
        const errorText = await response.text();
        return res.json({ success: false, message: `API error: ${response.status}`, details: errorText });
      }
      
      const data = await response.json();
      const reply = data.choices?.[0]?.message?.content || '';
      
      res.json({ success: true, message: "Connection successful", reply });
    } catch (error: any) {
      res.json({ success: false, message: error.message });
    }
  });

  // ============================================
  // SMS CONFIRMATION ANALYTICS
  // ============================================
  
  app.get("/api/analytics/sms-confirmation", async (req, res) => {
    try {
      const { startDate, endDate, companyId } = req.query;
      
      if (!startDate || !endDate) {
        return res.status(400).json({ 
          success: false, 
          message: "startDate and endDate are required" 
        });
      }
      
      // Parse dates to Unix timestamps
      const start = new Date(startDate as string);
      const end = new Date(endDate as string);
      // Set end date to end of day
      end.setHours(23, 59, 59, 999);
      const startTs = Math.floor(start.getTime() / 1000);
      const endTs = Math.floor(end.getTime() / 1000);
      
      // Get bookings for the period
      const bookings = await storage.getBookings({
        startDate: startTs,
        endDate: endTs,
        companyId: companyId ? Number(companyId) : undefined,
      });
      
      // Get all SMS messages for these bookings
      const bookingIds = bookings.map(b => b.id);
      
      // Query SMS stats from database
      const { db } = await import("./db");
      const { smsMessages } = await import("@shared/schema");
      const { eq, and, inArray, sql, isNotNull } = await import("drizzle-orm");
      
      // Get outgoing messages (confirmations sent) linked to bookings
      let smsQuery = db.select({
        bookingId: smsMessages.bookingId,
        handledAction: smsMessages.handledAction,
        direction: smsMessages.direction,
        isActionPending: smsMessages.isActionPending,
      }).from(smsMessages);
      
      if (bookingIds.length > 0) {
        smsQuery = smsQuery.where(inArray(smsMessages.bookingId, bookingIds)) as any;
      }
      
      const allSmsForBookings = await smsQuery;
      
      // Calculate stats by UNIQUE bookings (not message count)
      const outgoingMessages = allSmsForBookings.filter(m => m.direction === 'outgoing');
      const bookingsWithSms = new Set(outgoingMessages.map(m => m.bookingId).filter(Boolean));
      
      // Get unique bookings with each response type
      const bookingsConfirmed = new Set(
        allSmsForBookings.filter(m => m.handledAction === 'confirm').map(m => m.bookingId).filter(Boolean)
      );
      const bookingsTransferred = new Set(
        allSmsForBookings.filter(m => m.handledAction === 'transfer').map(m => m.bookingId).filter(Boolean)
      );
      const bookingsCancelled = new Set(
        allSmsForBookings.filter(m => m.handledAction === 'cancel').map(m => m.bookingId).filter(Boolean)
      );
      
      // All bookings that received any response
      const bookingsWithResponse = new Set<number | null>();
      bookingsConfirmed.forEach(id => bookingsWithResponse.add(id));
      bookingsTransferred.forEach(id => bookingsWithResponse.add(id));
      bookingsCancelled.forEach(id => bookingsWithResponse.add(id));
      
      const confirmResponses = bookingsConfirmed.size;
      const transferResponses = bookingsTransferred.size;
      const cancelResponses = bookingsCancelled.size;
      
      // Calculate booking status breakdown
      const statusBreakdown = {
        waiting: bookings.filter(b => b.attendance === 0 && !b.confirmed).length,
        confirmed: bookings.filter(b => b.confirmed || b.attendance === 2).length,
        attended: bookings.filter(b => b.attendance === 1).length,
        noShow: bookings.filter(b => b.attendance === -1).length,
      };
      
      // Response rate calculation
      const totalSentToClients = bookingsWithSms.size;
      const totalResponses = confirmResponses + transferResponses + cancelResponses;
      const responseRate = totalSentToClients > 0 
        ? Math.round((totalResponses / totalSentToClients) * 100) 
        : 0;
      
      res.json({
        success: true,
        data: {
          period: {
            startDate: start.toISOString(),
            endDate: end.toISOString(),
          },
          bookings: {
            total: bookings.length,
            withSmsSent: totalSentToClients,
            withoutSms: bookings.length - totalSentToClients,
          },
          statuses: statusBreakdown,
          smsStats: {
            totalSent: outgoingMessages.length,
            responses: {
              confirm: confirmResponses,
              transfer: transferResponses,
              cancel: cancelResponses,
              total: totalResponses,
            },
            noResponse: totalSentToClients - bookingsWithResponse.size,
          },
          rates: {
            responseRate: responseRate,
            confirmRate: totalResponses > 0 
              ? Math.round((confirmResponses / totalResponses) * 100) 
              : 0,
          },
        },
      });
    } catch (error: any) {
      console.error('[Analytics] Error:', error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
