import { sql } from "drizzle-orm";
import { pgTable, text, varchar, integer, boolean, timestamp, jsonb, serial } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// YClients Booking Record Schema
export const bookings = pgTable("bookings", {
  id: integer("id").primaryKey(),
  companyId: integer("company_id").notNull(),
  staffId: integer("staff_id").notNull(),
  clientId: integer("client_id"),
  visitId: varchar("visit_id"),
  datetime: integer("datetime").notNull(),
  date: integer("date").notNull(),
  createDate: text("create_date"),
  comment: text("comment"),
  online: boolean("online").default(false),
  attendance: integer("attendance").default(0),
  confirmed: integer("confirmed").default(0),
  seanceLength: integer("seance_length"),
  length: integer("length"),
  deleted: boolean("deleted").default(false),
  paidFull: integer("paid_full").default(0), // Статус оплаты из API (0 = не оплачено, 1 = оплачено)
  
  // Payment information
  paymentType: varchar("payment_type", { length: 50 }), // 'subscription' | 'cash' | 'mixed' | 'unpaid'
  paymentAmount: integer("payment_amount").default(0), // Сумма оплаты в копейках
  
  // Full record data as JSON
  fullData: jsonb("full_data").notNull(),
  
  // Timestamps for smart caching
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// YClients Goods Transactions (продажи товаров/абонементов)
export const goodsTransactions = pgTable("goods_transactions", {
  id: serial("id").primaryKey(),
  transactionId: integer("transaction_id").notNull().unique(), // ID из YClients API
  bookingId: integer("booking_id").notNull(),
  staffId: integer("staff_id").notNull(),
  clientId: integer("client_id"),
  
  // Детали товара
  goodId: integer("good_id"), // Nullable - может отсутствовать для manual goods
  title: text("title").notNull(),
  cost: integer("cost").default(0), // В рублях
  amount: integer("amount").default(0), // -1 = списание, >0 = покупка
  
  // Флаги типа товара
  isSubscription: boolean("is_subscription").default(false), // loyalty_abonement_id > 0
  isCertificate: boolean("is_certificate").default(false), // loyalty_certificate_id > 0
  loyaltyAbonementId: integer("loyalty_abonement_id").default(0),
  loyaltyCertificateId: integer("loyalty_certificate_id").default(0),
  
  // Даты
  date: integer("date").notNull(), // Дата записи (из booking)
  
  // Полные данные транзакции
  fullData: jsonb("full_data").notNull(),
  
  // Timestamps
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertBookingSchema = createInsertSchema(bookings).omit({
  id: true,
});

export type InsertBooking = z.infer<typeof insertBookingSchema>;
export type Booking = typeof bookings.$inferSelect;

export const insertGoodsTransactionSchema = createInsertSchema(goodsTransactions).omit({
  id: true,
});

export type InsertGoodsTransaction = z.infer<typeof insertGoodsTransactionSchema>;
export type GoodsTransaction = typeof goodsTransactions.$inferSelect;

// YClients Service Schema
export interface Service {
  id: number;
  title: string;
  cost: number;
  manual_cost?: number;
  cost_per_unit?: number;
  cost_to_pay?: number;
  discount?: number;
  first_cost?: number;
  amount?: number;
}

// YClients Staff Schema
export interface Staff {
  id: number;
  name: string;
  specialization?: string;
  avatar?: string;
  avatar_big?: string;
  rating?: number;
  votes_count?: number;
}

// YClients Client Schema
export interface Client {
  id: number;
  name: string;
  phone: string;
  email?: string;
  card?: string;
  importance_id?: number;
  discount?: number;
  sex?: number;
}

// Complete Booking Record from YClients API
export interface BookingRecord {
  id: number;
  company_id: number;
  staff_id: number;
  staff: Staff;
  services: Service[];
  client?: Client;
  clients?: Client[];
  visit_id?: string;
  datetime: number;
  date: number;
  create_date: string;
  comment?: string;
  online: boolean;
  visit_attendance: number;
  attendance: number;
  confirmed: number;
  seance_length: number;
  length: number;
  sms_before?: number;
  email_before?: number;
  notify_by_sms?: number;
  notify_by_email?: number;
  deleted: boolean;
  paid_full?: number;
  prepaid?: number;
  prepaid_confirmed?: number;
  last_change_date?: string;
  custom_color?: string;
  record_labels?: string;
  activity_id?: number;
  // Payment information (computed from services)
  payment_type?: string;
  payment_amount?: number;
}

// API Response Types
export interface YClientsApiResponse<T> {
  success: boolean;
  data: T;
  meta?: {
    total_count?: number;
    message?: string;
  };
}

// Dashboard Statistics
export interface DashboardStats {
  totalBookings: number;
  confirmedBookings: number;
  attendedBookings: number;
  cancelledBookings: number;
  todayBookings: number;
  thisWeekBookings: number;
  // Payment statistics
  subscriptionBookings: number;
  cashBookings: number;
  mixedBookings: number;
  unpaidBookings: number;
  totalCashRevenue: number; // В рублях (уже конвертировано из копеек)
  totalUnpaidAmount: number; // В рублях - сумма неоплаченных записей
}

// Filter Parameters
export interface BookingFilters {
  startDate?: string;
  endDate?: string;
  staffId?: number;
  clientId?: number;
  status?: 'all' | 'confirmed' | 'attended' | 'cancelled' | 'pending';
  paymentType?: 'all' | 'cash' | 'subscription' | 'mixed' | 'unpaid';
  page?: number;
  count?: number;
}

// Status Badge Types
export type BookingStatus = 'confirmed' | 'attended' | 'cancelled' | 'pending' | 'no-show';

export function getBookingStatus(booking: BookingRecord): BookingStatus {
  // YClients API visit_attendance values:
  // 0 = Ожидание клиента (waiting)
  // 1 = Клиент пришел (client came/attended)
  // 2 = Клиент подтвердил (client confirmed)
  // -1 = Отменено (cancelled)
  
  if (booking.deleted) return 'cancelled';
  if (booking.attendance === -1 || booking.visit_attendance === -1) return 'cancelled';
  if (booking.attendance === 1 || booking.visit_attendance === 1) return 'attended';
  // visit_attendance = 2 означает "клиент подтвердил" = confirmed
  if (booking.attendance === 2 || booking.visit_attendance === 2) return 'confirmed';
  if (booking.confirmed === 1) return 'confirmed';
  return 'pending';
}

export function getBookingStatusLabel(status: BookingStatus): string {
  const labels: Record<BookingStatus, string> = {
    confirmed: 'Подтверждено',
    attended: 'Посещено',
    cancelled: 'Отменено',
    pending: 'Ожидает',
    'no-show': 'Не пришел'
  };
  return labels[status];
}

// Payment Type
export type PaymentType = 'subscription' | 'cash' | 'mixed' | 'unpaid';

export function getPaymentType(booking: BookingRecord): PaymentType {
  // YClients API visit_attendance values:
  // 0 = waiting, 1 = attended, 2 = confirmed, -1 = cancelled
  
  // Тип оплаты определяется только по paid_full и services, не по attendance
  // Если paid_full = 0 - запись не оплачена (долг)
  if (booking.paid_full === 0) return 'unpaid';
  
  // Если paid_full = 1 - определяем тип оплаты по services
  const services = booking.services || [];
  if (services.length === 0) return 'unpaid';
  
  let hasSubscription = false;
  let hasCash = false;
  
  for (const service of services) {
    const costToPay = service.cost_to_pay ?? service.cost ?? 0;
    if (costToPay === 0) {
      hasSubscription = true;
    } else {
      hasCash = true;
    }
  }
  
  if (hasSubscription && hasCash) return 'mixed';
  if (hasSubscription) return 'subscription';
  return 'cash';
}

export function calculatePaymentAmount(services: Service[]): number {
  if (!services || services.length === 0) return 0;
  
  return services.reduce((total, service) => {
    const costToPay = service.cost_to_pay ?? service.cost ?? 0;
    return total + costToPay;
  }, 0);
}

export function getPaymentTypeLabel(type: PaymentType): string {
  const labels: Record<PaymentType, string> = {
    subscription: 'Абонемент',
    cash: 'Деньги',
    mixed: 'Смешанная',
    unpaid: 'Не оплачено'
  };
  return labels[type];
}

// Users (keep for potential future auth)
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
});

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

// Administrator Analytics Types
export interface AdminStats {
  staffId: number;
  staffName: string;
  potential: number; // Клиенты пришедшие БЕЗ абонемента
  sold: number; // Продано абонементов
  conversionRate: number; // Процент конверсии
  revenue: number; // Выручка от продажи абонементов (руб)
  averageTicket: number; // Средний чек абонемента (руб)
}

export interface AdminAnalyticsSummary {
  totalPotential: number;
  totalSold: number;
  conversionRate: number;
  totalRevenue: number;
  averageTicket: number;
}

export interface AdminAnalyticsResponse {
  success: boolean;
  summary: AdminAnalyticsSummary;
  adminStats: AdminStats[];
  dateRange: {
    startDate: string;
    endDate: string;
  };
}
