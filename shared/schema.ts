import { sql } from "drizzle-orm";
import { pgTable, text, varchar, integer, boolean, timestamp, jsonb, serial, real } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// YClients Booking Record Schema
export const bookings = pgTable("bookings", {
  id: integer("id").primaryKey(), // YClients booking ID (kept as original)
  userId: varchar("user_id"), // Tenant isolation (nullable for migration)
  companyId: integer("company_id").notNull(),
  staffId: integer("staff_id").notNull(), // Мастер, оказывающий услугу
  createdUserId: integer("created_user_id"), // Администратор, создавший/изменивший запись
  clientId: integer("client_id"), // YClients client ID
  localClientId: integer("local_client_id"), // FK на локальную таблицу clients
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
  paymentAmount: real("payment_amount").default(0), // Сумма оплаты в рублях (YClients API возвращает дробные значения)
  
  // Full record data as JSON
  fullData: jsonb("full_data").notNull(),
  
  // Timestamps for smart caching
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// YClients Goods Transactions (продажи товаров/абонементов)
export const goodsTransactions = pgTable("goods_transactions", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id"), // Tenant isolation (nullable for migration)
  transactionId: integer("transaction_id").unique(), // ID из YClients API (unique)
  bookingId: integer("booking_id").notNull(),
  staffId: integer("staff_id").notNull(), // Мастер, оказывающий услугу
  masterId: integer("master_id"), // АДМИНИСТРАТОР, который продал товар/абонемент
  createdUserId: integer("created_user_id"), // Администратор, работающий с записью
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

// YClients Sales (фактические продажи товаров/абонементов из /sale endpoint)
export const sales = pgTable("sales", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id"), // Tenant isolation (nullable for migration)
  transactionId: integer("transaction_id").notNull().unique(), // ID транзакции из YClients API
  companyId: integer("company_id"), // ID филиала (nullable для совместимости с существующими записями)
  
  // Участники
  clientId: integer("client_id"), // Клиент
  masterId: integer("master_id"), // Администратор, который продал
  createdUserId: integer("created_user_id"), // Администратор, создавший запись
  
  // Детали товара
  goodId: integer("good_id"), // ID товара (может быть null для manual goods)
  goodTitle: text("good_title").notNull(), // Название товара/абонемента
  cost: real("cost").default(0), // Цена в рублях (может быть дробное)
  amount: integer("amount").default(1), // Количество
  
  // Флаги типа товара
  isSubscription: boolean("is_subscription").default(false), // Абонемент
  isCertificate: boolean("is_certificate").default(false), // Сертификат
  loyaltyAbonementId: integer("loyalty_abonement_id"),
  loyaltyCertificateId: integer("loyalty_certificate_id"),
  
  // Оплата
  paymentType: varchar("payment_type", { length: 50 }), // Способ оплаты
  
  // Даты
  date: integer("date").notNull(), // Дата продажи (unix timestamp)
  datetime: integer("datetime"), // Время продажи (unix timestamp)
  
  // Полные данные транзакции из API
  fullData: jsonb("full_data").notNull(),
  
  // Timestamps для кеширования
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertSaleSchema = createInsertSchema(sales).omit({
  id: true,
});

export type InsertSale = z.infer<typeof insertSaleSchema>;
export type Sale = typeof sales.$inferSelect;

// YClients Companies (филиалы)
export const companies = pgTable("companies", {
  id: integer("id").primaryKey(), // ID компании из YClients (kept as original)
  userId: varchar("user_id"), // Tenant isolation (nullable for migration)
  title: text("title").notNull(), // Полное название
  publicTitle: text("public_title"), // Публичное название (короткое)
  shortTitle: text("short_title"), // Короткое название для UI (например, "Петровка", "Сайкина")
  city: text("city"), // Город
  address: text("address"), // Адрес
  phone: text("phone"), // Основной телефон
  timezoneOffset: integer("timezone_offset").default(3), // Смещение часового пояса от UTC (3 = Москва, 5 = Уфа)
  
  // Timestamps
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertCompanySchema = createInsertSchema(companies);

export type InsertCompany = z.infer<typeof insertCompanySchema>;
export type Company = typeof companies.$inferSelect;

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

// YClients Staff Position (роль сотрудника)
export interface StaffPosition {
  id: number;
  title: string; // "Администратор" | "Мастер" и т.д.
}

// YClients Staff Schema
export interface Staff {
  id: number;
  name: string;
  specialization?: string;
  position?: StaffPosition; // Роль сотрудника из API
  avatar?: string;
  avatar_big?: string;
  rating?: number;
  votes_count?: number;
  company_id?: number; // ID филиала где работает сотрудник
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

// YClients Goods Transaction Data (from API)
export interface GoodsTransactionData {
  id: number;
  good_id?: number | null;
  title?: string;
  cost?: number;
  amount?: number;
  loyalty_abonement_id?: number | null;
  loyalty_certificate_id?: number | null;
  master_id?: number; // Администратор, продавший товар
}

// YClients Sale Record (from /sale API endpoint)
export interface SaleRecord {
  id: number;
  client_id?: number;
  master_id?: number; // Администратор, который продал
  created_user_id?: number;
  good_id?: number | null;
  title: string;
  cost: number;
  amount?: number;
  loyalty_abonement_id?: number | null;
  loyalty_certificate_id?: number | null;
  payment_type?: string;
  date?: number; // Unix timestamp
  datetime?: number; // Unix timestamp
  [key: string]: any; // Для других полей от API
}

// Complete Booking Record from YClients API
export interface BookingRecord {
  id: number;
  company_id: number;
  staff_id: number; // Мастер, оказывающий услугу
  created_user_id?: number; // Администратор, создавший/изменивший запись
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
  // Goods transactions (purchases/subscription usage)
  goods_transactions?: GoodsTransactionData[];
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
  // YClients 4 статуса
  waitingBookings: number; // attendance = -1
  attendedBookings: number; // attendance = 1
  noShowBookings: number; // attendance = 0
  confirmedBookings: number; // attendance = 2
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
  companyId?: number;
  status?: 'all' | 'waiting' | 'attended' | 'no-show' | 'confirmed';
  paymentType?: 'all' | 'cash' | 'subscription' | 'mixed' | 'unpaid';
  page?: number;
  count?: number;
}

// Status Badge Types
// YClients имеет только 4 статуса записей:
export type BookingStatus = 'waiting' | 'attended' | 'no-show' | 'confirmed';

export function getBookingStatus(booking: BookingRecord): BookingStatus {
  // YClients API attendance/visit_attendance values:
  // 0 = Ожидание клиента (waiting)
  // 1 = Клиент пришёл (attended)
  // -1 = Клиент не пришёл (no-show)
  // 2 = Клиент подтвердил (confirmed)
  
  const att = booking.attendance ?? booking.visit_attendance ?? 0;
  
  if (att === -1) return 'no-show';
  if (att === 1) return 'attended';
  if (att === 2) return 'confirmed';
  
  // Если статус "Ожидание" (0), но дата записи уже прошла - клиент не пришел
  if (att === 0) {
    const bookingTime = booking.datetime * 1000; // Convert to milliseconds
    const now = Date.now();
    
    // Если запись была в прошлом (более часа назад для точности) - это "Не пришел"
    if (bookingTime < now - 60 * 60 * 1000) {
      return 'no-show';
    }
    return 'waiting';
  }
  
  return 'waiting'; // fallback
}

export function getBookingStatusLabel(status: BookingStatus): string {
  const labels: Record<BookingStatus, string> = {
    waiting: 'Ожидание',
    attended: 'Пришел',
    'no-show': 'Не пришел',
    confirmed: 'Подтвердил'
  };
  return labels[status];
}

// Payment Type
export type PaymentType = 'subscription' | 'cash' | 'mixed' | 'unpaid';

export function getPaymentType(booking: BookingRecord): PaymentType {
  // YClients API attendance values:
  // 0 = waiting, 1 = attended, -1 = no-show, 2 = confirmed
  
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

// Clients (локальная сущность для отслеживания клиентов)
export const clients = pgTable("clients", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id"), // Tenant isolation (nullable for migration)
  phoneNormalized: varchar("phone_normalized", { length: 20 }).notNull().unique(), // +7XXXXXXXXXX формат
  phoneRaw: text("phone_raw"), // Оригинальный телефон из API
  yclientsClientId: integer("yclients_client_id"), // ID клиента в YClients (nullable)
  name: text("name").notNull(),
  email: text("email"),
  
  // Статистика (кешированная для быстрого отображения)
  totalBookings: integer("total_bookings").default(0),
  attendedBookings: integer("attended_bookings").default(0), // Пришел
  noShowBookings: integer("no_show_bookings").default(0), // Не пришел
  confirmedBookings: integer("confirmed_bookings").default(0), // Подтвердил
  cancelledBookings: integer("cancelled_bookings").default(0), // Отменил
  
  // Даты
  firstSeenAt: timestamp("first_seen_at").defaultNow().notNull(),
  lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
  
  // Timestamps
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertClientSchema = createInsertSchema(clients).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertClient = z.infer<typeof insertClientSchema>;
export type LocalClient = typeof clients.$inferSelect;

// Users (multi-tenant auth)
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name"), // Display name
  isActive: boolean("is_active").default(true),
  onboardingComplete: boolean("onboarding_complete").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

// User YClients Credentials (encrypted)
export const userYclientsCredentials = pgTable("user_yclients_credentials", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  partnerTokenEncrypted: text("partner_token_encrypted"), // Encrypted
  userTokenEncrypted: text("user_token_encrypted"), // Encrypted
  loginEncrypted: text("login_encrypted"), // Encrypted
  passwordEncrypted: text("password_encrypted"), // Encrypted
  isConfigured: boolean("is_configured").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertUserYclientsCredentialsSchema = createInsertSchema(userYclientsCredentials).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertUserYclientsCredentials = z.infer<typeof insertUserYclientsCredentialsSchema>;
export type UserYclientsCredentials = typeof userYclientsCredentials.$inferSelect;

// User TextBee Credentials (encrypted)
export const userTextbeeCredentials = pgTable("user_textbee_credentials", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  apiKeyEncrypted: text("api_key_encrypted"), // Encrypted
  deviceIdEncrypted: text("device_id_encrypted"), // Encrypted
  isConfigured: boolean("is_configured").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertUserTextbeeCredentialsSchema = createInsertSchema(userTextbeeCredentials).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertUserTextbeeCredentials = z.infer<typeof insertUserTextbeeCredentialsSchema>;
export type UserTextbeeCredentials = typeof userTextbeeCredentials.$inferSelect;

// User Sessions
export const sessions = pgTable("sessions", {
  sid: varchar("sid").primaryKey(),
  sess: jsonb("sess").notNull(),
  expire: timestamp("expire").notNull(),
});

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

// Local Confirmations (когда администратор нажимает кнопку "Подтвердить")
export const localConfirmations = pgTable("local_confirmations", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id"), // Tenant isolation (nullable for migration)
  bookingId: integer("booking_id").notNull().unique(),
  companyId: integer("company_id").notNull(),
  confirmedAt: timestamp("confirmed_at").defaultNow().notNull(),
  confirmedBy: text("confirmed_by"), // имя администратора (опционально)
});

export const insertLocalConfirmationSchema = createInsertSchema(localConfirmations).omit({
  id: true,
  confirmedAt: true,
});

export type InsertLocalConfirmation = z.infer<typeof insertLocalConfirmationSchema>;
export type LocalConfirmation = typeof localConfirmations.$inferSelect;

// SMS Templates
export const smsTemplates = pgTable("sms_templates", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id"), // Tenant isolation (nullable for migration)
  name: text("name").notNull(),
  content: text("content").notNull(),
  isActive: boolean("is_active").default(true),
  templateType: text("template_type").default("confirmation"), // 'confirmation' | 'reminder' | 'auto_reply'
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Template types
export type SmsTemplateType = 'confirmation' | 'reminder' | 'auto_reply';

export const insertSmsTemplateSchema = createInsertSchema(smsTemplates).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertSmsTemplate = z.infer<typeof insertSmsTemplateSchema>;
export type SmsTemplate = typeof smsTemplates.$inferSelect;

// SMS Messages (sent/received)
export const smsMessages = pgTable("sms_messages", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id"), // Tenant isolation (nullable for migration)
  bookingId: integer("booking_id"),
  companyId: integer("company_id"),
  clientId: integer("client_id"),
  clientName: text("client_name"),
  phone: text("phone").notNull(),
  message: text("message").notNull(),
  direction: text("direction").notNull(), // 'outgoing' | 'incoming'
  status: text("status").default("pending"), // 'pending' | 'sent' | 'delivered' | 'failed'
  textbeeMessageId: text("textbee_message_id"), // ID from TextBee API
  actionMappings: text("action_mappings"), // JSON: {"1": "confirm", "2": "transfer", "3": "cancel"}
  isActionPending: boolean("is_action_pending").default(false), // Waiting for client response
  handledAction: text("handled_action"), // Action that was executed
  clientResponse: text("client_response"), // Client's response type: 'confirm' | 'transfer' | 'cancel'
  handledAt: timestamp("handled_at"), // When action was executed
  transferIgnored: boolean("transfer_ignored").default(false), // Transfer marked as handled/ignored
  cancelIgnored: boolean("cancel_ignored").default(false), // Cancel marked as handled/ignored
  chatRead: boolean("chat_read").default(false), // Chat marked as read by operator
  messagePurpose: text("message_purpose").default("primary"), // 'primary' | 'reminder' | 'manual' | 'auto_reply'
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Message purpose types
export type SmsPurpose = 'primary' | 'reminder' | 'manual' | 'auto_reply';

export const insertSmsMessageSchema = createInsertSchema(smsMessages).omit({
  id: true,
  createdAt: true,
  handledAt: true,
});

export type InsertSmsMessage = z.infer<typeof insertSmsMessageSchema>;
export type SmsMessage = typeof smsMessages.$inferSelect;

// Action types for SMS responses
// confirm = подтверждение (меняет запись в YClients)
// transfer = перенос (только маркировка, запись НЕ меняется)
// cancel = отмена клиентом (только маркировка, запись НЕ меняется)
export type SmsActionType = 'confirm' | 'transfer' | 'cancel';

export interface SmsActionMapping {
  [digit: string]: SmsActionType;
}

// SMS Auto-Reply Templates (branch-specific responses)
export const smsAutoReplyTemplates = pgTable("sms_auto_reply_templates", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id"), // Tenant isolation (nullable for migration)
  companyId: integer("company_id").notNull(), // Branch/company ID
  action: text("action").notNull(), // 'confirm' | 'transfer' | 'cancel'
  templateId: integer("template_id"), // Reference to sms_templates
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertSmsAutoReplyTemplateSchema = createInsertSchema(smsAutoReplyTemplates).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertSmsAutoReplyTemplate = z.infer<typeof insertSmsAutoReplyTemplateSchema>;
export type SmsAutoReplyTemplate = typeof smsAutoReplyTemplates.$inferSelect;

// AI Settings (для уникализации SMS)
export const aiSettings = pgTable("ai_settings", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id"), // Tenant isolation (nullable for migration)
  provider: text("provider").notNull().default("kimi"), // "kimi" | "openai" | "anthropic"
  model: text("model").notNull().default("kimi-k2"), // Модель ИИ
  baseUrl: text("base_url").notNull().default("https://kimi-k2.ai/api/v1"), // Base URL для API
  apiKeyEncrypted: text("api_key_encrypted"), // Зашифрованный API ключ (хранится на сервере)
  isEnabled: boolean("is_enabled").default(false), // Включена ли уникализация
  temperature: real("temperature").default(0.7), // Температура генерации
  systemPrompt: text("system_prompt").default(
    "Ты помощник для уникализации SMS сообщений. Перефразируй текст, сохраняя смысл и ключевую информацию (дату, время, адрес). Используй разговорный дружелюбный тон. Не добавляй новую информацию. Ответ должен быть не длиннее оригинала."
  ),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertAiSettingsSchema = createInsertSchema(aiSettings).omit({
  id: true,
  updatedAt: true,
});

export type InsertAiSettings = z.infer<typeof insertAiSettingsSchema>;
export type AiSettings = typeof aiSettings.$inferSelect;

// AI Uniquify History (история уникализаций)
export const aiUniquifyHistory = pgTable("ai_uniquify_history", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id"), // Tenant isolation (nullable for migration)
  originalText: text("original_text").notNull(),
  uniquifiedText: text("uniquified_text").notNull(),
  model: text("model"),
  tokensUsed: integer("tokens_used"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertAiUniquifyHistorySchema = createInsertSchema(aiUniquifyHistory).omit({
  id: true,
  createdAt: true,
});

export type InsertAiUniquifyHistory = z.infer<typeof insertAiUniquifyHistorySchema>;
export type AiUniquifyHistory = typeof aiUniquifyHistory.$inferSelect;
