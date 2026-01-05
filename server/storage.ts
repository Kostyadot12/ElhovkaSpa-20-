import { drizzle } from "drizzle-orm/neon-serverless";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { eq, and, gte, lte, sql, desc, or, notInArray, inArray } from "drizzle-orm";
import ws from "ws";
import { 
  type User, 
  type InsertUser, 
  type Booking,
  type BookingRecord,
  type GoodsTransaction,
  type InsertGoodsTransaction,
  type Sale,
  type InsertSale,
  type Company,
  type InsertCompany,
  type SmsTemplate,
  type InsertSmsTemplate,
  type SmsMessage,
  type InsertSmsMessage,
  type LocalConfirmation,
  type InsertLocalConfirmation,
  type SmsAutoReplyTemplate,
  type InsertSmsAutoReplyTemplate,
  type LocalClient,
  type InsertClient,
  type AiSettings,
  type InsertAiSettings,
  type AiUniquifyHistory,
  type InsertAiUniquifyHistory,
  bookings,
  goodsTransactions,
  sales,
  companies,
  users,
  smsTemplates,
  smsMessages,
  localConfirmations,
  smsAutoReplyTemplates,
  clients,
  aiSettings,
  aiUniquifyHistory
} from "@shared/schema";

// Configure WebSocket for Neon
neonConfig.webSocketConstructor = ws;

// Database connection - use shared URL for both dev and production
const databaseUrl = process.env.SHARED_DATABASE_URL || process.env.DATABASE_URL;
const pool = new Pool({ connectionString: databaseUrl });
const db = drizzle(pool);

export interface IStorage {
  // User methods (keep for potential future auth)
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  
  // Booking methods
  getBooking(id: number): Promise<Booking | undefined>;
  getBookings(filters: {
    startDate?: number;
    endDate?: number;
    staffId?: number;
    clientId?: number;
    companyId?: number;
    paymentType?: 'cash' | 'subscription' | 'mixed' | 'unpaid';
  }): Promise<Booking[]>;
  upsertBooking(booking: BookingRecord): Promise<Booking>;
  upsertBookings(bookings: BookingRecord[]): Promise<Booking[]>;
  getBookingsUpdatedBefore(timestamp: Date): Promise<Booking[]>;
  getBookingsForDate(date: number): Promise<Booking[]>;
  deleteBookingsNotInList(companyId: number, startDate: number, endDate: number, keepIds: number[]): Promise<number>;
  getBookingsLight(filters: {
    startDate?: number;
    endDate?: number;
    companyId?: number;
  }): Promise<any[]>;
  getBookingsByIds(ids: number[]): Promise<Booking[]>;
  
  // Goods Transactions methods
  getGoodsTransactions(filters: {
    startDate?: number;
    endDate?: number;
    staffId?: number;
    isSubscription?: boolean;
  }): Promise<GoodsTransaction[]>;
  upsertGoodsTransaction(transaction: InsertGoodsTransaction): Promise<GoodsTransaction>;
  upsertGoodsTransactions(transactions: InsertGoodsTransaction[]): Promise<GoodsTransaction[]>;
  
  // Sales methods
  getSales(filters?: {
    startDate?: number;
    endDate?: number;
    masterId?: number;
  }): Promise<Sale[]>;
  saveSales(salesRecords: any[]): Promise<Sale[]>;
  getSalesByDateRange(startDate: number, endDate: number): Promise<Sale[]>;
  
  // Company methods
  getCompanies(): Promise<Company[]>;
  getAllCompanies(): Promise<Company[]>; // Alias для совместимости
  getCompanyById(id: number): Promise<Company | undefined>;
  upsertCompany(data: InsertCompany): Promise<Company>;
  
  // Client search methods
  searchClientByPhone(phone: string): Promise<{ id: number; name: string; phone: string } | null>;
  getBookingsByPhone(phone: string, limit?: number): Promise<Booking[]>;
  
  // SMS Template methods
  getSmsTemplates(): Promise<SmsTemplate[]>;
  getSmsTemplatesByType(templateType: string): Promise<SmsTemplate[]>;
  getSmsTemplateById(id: number): Promise<SmsTemplate | undefined>;
  createSmsTemplate(data: InsertSmsTemplate): Promise<SmsTemplate>;
  updateSmsTemplate(id: number, data: Partial<InsertSmsTemplate>): Promise<SmsTemplate | undefined>;
  deleteSmsTemplate(id: number): Promise<void>;
  
  // Reminder-specific SMS methods
  getBookingsWithPrimarySmsButNoResponse(bookingIds: number[]): Promise<number[]>;
  hasReminderBeenSent(bookingId: number): Promise<boolean>;
  
  // SMS Message methods
  getSmsMessages(filters?: { phone?: string; direction?: string }): Promise<SmsMessage[]>;
  createSmsMessage(data: InsertSmsMessage): Promise<SmsMessage>;
  updateSmsMessageStatus(id: number, status: string): Promise<void>;
  getSmsChatsByPhone(): Promise<{ phone: string; clientName: string | null; lastMessage: string; lastMessageAt: Date; unreadCount: number }[]>;
  markChatAsRead(phone: string): Promise<void>;
  findPendingActionByPhone(phone: string): Promise<SmsMessage | null>;
  markActionHandled(id: number, action: string, clientResponse?: string): Promise<void>;
  getLastSmsForBookings(bookingIds: number[]): Promise<Map<number, { sentAt: Date; status: string }>>;
  getBookingClientResponses(bookingIds: number[]): Promise<Map<number, string>>;
  
  // Transfer management methods
  getAllTransfers(): Promise<SmsMessage[]>;
  ignoreTransfer(bookingId: number): Promise<void>;
  
  // Cancel management methods
  getAllCancellations(): Promise<SmsMessage[]>;
  ignoreCancellation(bookingId: number): Promise<void>;
  
  // Local Confirmation methods
  getLocalConfirmations(filters?: { startDate?: Date; endDate?: Date; companyId?: number }): Promise<LocalConfirmation[]>;
  getLocalConfirmationByBookingId(bookingId: number): Promise<LocalConfirmation | undefined>;
  createLocalConfirmation(data: InsertLocalConfirmation): Promise<LocalConfirmation>;
  deleteLocalConfirmation(bookingId: number): Promise<void>;
  getConfirmedBookingIds(filters?: { startDate?: Date; endDate?: Date; companyId?: number }): Promise<number[]>;
  
  // SMS Auto-Reply Template methods
  getSmsAutoReplyTemplates(): Promise<SmsAutoReplyTemplate[]>;
  getSmsAutoReplyByCompanyAndAction(companyId: number, action: string): Promise<SmsAutoReplyTemplate | undefined>;
  upsertSmsAutoReplyTemplate(data: InsertSmsAutoReplyTemplate): Promise<SmsAutoReplyTemplate>;
  
  // Client methods
  getClients(filters?: { search?: string; limit?: number; offset?: number }): Promise<LocalClient[]>;
  getClientById(id: number): Promise<LocalClient | undefined>;
  getClientByPhone(phoneNormalized: string): Promise<LocalClient | undefined>;
  upsertClient(data: { phoneRaw: string; name: string; email?: string; yclientsClientId?: number }): Promise<LocalClient>;
  updateClientStats(clientId: number): Promise<void>;
  migrateClientsFromBookings(): Promise<{ created: number; updated: number }>;
  getClientWithBookings(clientId: number): Promise<{ client: LocalClient; bookings: Booking[] } | undefined>;
  
  // AI Settings methods
  getAiSettings(): Promise<AiSettings | undefined>;
  saveAiSettings(data: Partial<InsertAiSettings>): Promise<AiSettings>;
  getAiApiKey(): Promise<string | null>;
  
  // AI Uniquify History methods
  getAiUniquifyHistory(limit?: number): Promise<AiUniquifyHistory[]>;
  saveAiUniquifyHistory(data: InsertAiUniquifyHistory): Promise<AiUniquifyHistory>;
}

// Helper function to convert datetime to unix timestamp
function convertToTimestamp(value: any): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const timestamp = Math.floor(new Date(value).getTime() / 1000);
    return timestamp;
  }
  return 0;
}

// Нормализация телефона к формату +7XXXXXXXXXX
export function normalizePhone(phone: string | undefined | null): string | null {
  if (!phone) return null;
  
  // Убираем всё кроме цифр
  let digits = phone.replace(/\D/g, '');
  
  if (digits.length === 0) return null;
  
  // Обработка российских номеров
  // 8XXXXXXXXXX -> 7XXXXXXXXXX
  if (digits.length === 11 && digits.startsWith('8')) {
    digits = '7' + digits.slice(1);
  }
  
  // XXXXXXXXXX (10 цифр) -> 7XXXXXXXXXX
  if (digits.length === 10) {
    digits = '7' + digits;
  }
  
  // Проверка валидности
  if (digits.length !== 11) {
    return null; // Невалидный номер
  }
  
  return '+' + digits;
}

// Helper function to parse goods_transactions from booking record
function parseGoodsTransactions(bookingRecord: BookingRecord): InsertGoodsTransaction[] {
  const transactions: InsertGoodsTransaction[] = [];
  const goodsTransactionsData = bookingRecord.goods_transactions || [];
  
  for (const transaction of goodsTransactionsData) {
    const isSubscription = (transaction.loyalty_abonement_id && transaction.loyalty_abonement_id > 0) || false;
    const isCertificate = (transaction.loyalty_certificate_id && transaction.loyalty_certificate_id > 0) || false;
    
    // Извлекаем master_id из транзакции (администратор, который продал товар)
    const transactionData = transaction as any;
    const masterId = transactionData.master_id || null;
    
    transactions.push({
      transactionId: transaction.id,
      bookingId: bookingRecord.id,
      staffId: bookingRecord.staff_id,
      masterId: masterId, // АДМИНИСТРАТОР, продавший товар
      createdUserId: bookingRecord.created_user_id || null,
      clientId: bookingRecord.client?.id || bookingRecord.clients?.[0]?.id || null,
      goodId: transaction.good_id || null,
      title: transaction.title || '',
      cost: transaction.cost || 0,
      amount: transaction.amount || 0,
      isSubscription,
      isCertificate,
      loyaltyAbonementId: transaction.loyalty_abonement_id || null,
      loyaltyCertificateId: transaction.loyalty_certificate_id || null,
      date: convertToTimestamp(bookingRecord.datetime),
      fullData: transaction as any,
    });
  }
  
  return transactions;
}

export class DbStorage implements IStorage {
  // User methods
  async getUser(id: string): Promise<User | undefined> {
    const result = await db.select().from(users).where(eq(users.id, id)).limit(1);
    return result[0];
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const result = await db.select().from(users).where(eq(users.email, username)).limit(1);
    return result[0];
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const result = await db.insert(users).values(insertUser).returning();
    return result[0];
  }

  // Booking methods
  async getBooking(id: number): Promise<Booking | undefined> {
    const result = await db.select().from(bookings).where(eq(bookings.id, id)).limit(1);
    return result[0];
  }

  async getBookings(filters: {
    startDate?: number;
    endDate?: number;
    staffId?: number;
    clientId?: number;
    companyId?: number;
    paymentType?: 'cash' | 'subscription' | 'mixed' | 'unpaid';
  }): Promise<Booking[]> {
    const conditions = [];
    
    // Всегда фильтруем удаленные записи
    conditions.push(eq(bookings.deleted, false));
    
    if (filters.startDate) {
      conditions.push(gte(bookings.datetime, filters.startDate));
    }
    if (filters.endDate) {
      conditions.push(lte(bookings.datetime, filters.endDate));
    }
    if (filters.staffId) {
      conditions.push(eq(bookings.staffId, filters.staffId));
    }
    if (filters.clientId) {
      conditions.push(eq(bookings.clientId, filters.clientId));
    }
    if (filters.companyId) {
      conditions.push(eq(bookings.companyId, filters.companyId));
    }
    if (filters.paymentType) {
      conditions.push(eq(bookings.paymentType, filters.paymentType));
    }

    return await db.select().from(bookings)
      .where(and(...conditions))
      .orderBy(bookings.datetime);
  }

  async upsertBooking(bookingRecord: BookingRecord): Promise<Booking> {
    // Получаем/создаём клиента по телефону
    let localClientId: number | null = null;
    const clientPhone = bookingRecord.client?.phone || bookingRecord.clients?.[0]?.phone;
    const clientName = bookingRecord.client?.name || bookingRecord.clients?.[0]?.name;
    const clientEmail = bookingRecord.client?.email || bookingRecord.clients?.[0]?.email;
    const yclientsClientId = bookingRecord.client?.id || bookingRecord.clients?.[0]?.id;
    
    if (clientPhone) {
      try {
        const client = await this.upsertClient({
          phoneRaw: clientPhone,
          name: clientName || 'Неизвестный',
          email: clientEmail,
          yclientsClientId: yclientsClientId,
        });
        localClientId = client.id;
      } catch (e) {
        // Игнорируем ошибки - запись сохраняется без привязки к клиенту
      }
    }
    
    const bookingData = {
      id: bookingRecord.id,
      companyId: bookingRecord.company_id,
      staffId: bookingRecord.staff_id,
      createdUserId: bookingRecord.created_user_id || null,
      clientId: bookingRecord.client?.id || bookingRecord.clients?.[0]?.id || null,
      localClientId: localClientId,
      visitId: bookingRecord.visit_id || null,
      datetime: convertToTimestamp(bookingRecord.datetime),
      date: convertToTimestamp(bookingRecord.date),
      createDate: bookingRecord.create_date,
      comment: bookingRecord.comment || null,
      online: bookingRecord.online,
      attendance: bookingRecord.attendance,
      confirmed: bookingRecord.confirmed,
      seanceLength: bookingRecord.seance_length,
      length: bookingRecord.length,
      deleted: bookingRecord.deleted,
      paidFull: bookingRecord.paid_full ?? 0,
      paymentType: (bookingRecord as any).payment_type || null,
      paymentAmount: (bookingRecord as any).payment_amount || 0,
      fullData: bookingRecord as any,
      updatedAt: new Date(),
    };

    const result = await db
      .insert(bookings)
      .values(bookingData)
      .onConflictDoUpdate({
        target: bookings.id,
        set: {
          ...bookingData,
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  }

  async upsertBookings(bookingRecords: BookingRecord[]): Promise<Booking[]> {
    if (bookingRecords.length === 0) return [];

    // Get current attendance values BEFORE upsert to detect downgrades
    const bookingIds = bookingRecords.map(b => b.id);
    const previousAttendance = new Map<number, number>();
    
    if (bookingIds.length > 0) {
      const existingBookings = await db
        .select({ id: bookings.id, attendance: bookings.attendance })
        .from(bookings)
        .where(inArray(bookings.id, bookingIds));
      
      for (const b of existingBookings) {
        previousAttendance.set(b.id, b.attendance ?? 0);
      }
    }

    const bookingsData = bookingRecords.map(bookingRecord => ({
      id: bookingRecord.id,
      companyId: bookingRecord.company_id,
      staffId: bookingRecord.staff_id,
      createdUserId: bookingRecord.created_user_id || null,
      clientId: bookingRecord.client?.id || bookingRecord.clients?.[0]?.id || null,
      visitId: bookingRecord.visit_id || null,
      datetime: convertToTimestamp(bookingRecord.datetime),
      date: convertToTimestamp(bookingRecord.date),
      createDate: bookingRecord.create_date,
      comment: bookingRecord.comment || null,
      online: bookingRecord.online,
      attendance: bookingRecord.attendance,
      confirmed: bookingRecord.confirmed,
      seanceLength: bookingRecord.seance_length,
      length: bookingRecord.length,
      deleted: bookingRecord.deleted,
      paidFull: bookingRecord.paid_full ?? 0,
      paymentType: (bookingRecord as any).payment_type || null,
      paymentAmount: (bookingRecord as any).payment_amount || 0,
      fullData: bookingRecord as any,
      updatedAt: new Date(),
    }));

    // Insert in batches for better performance
    const batchSize = 100;
    const results: Booking[] = [];

    for (let i = 0; i < bookingsData.length; i += batchSize) {
      const batch = bookingsData.slice(i, i + batchSize);
      const batchResults = await db
        .insert(bookings)
        .values(batch)
        .onConflictDoUpdate({
          target: bookings.id,
          set: {
            companyId: sql`excluded.company_id`,
            staffId: sql`excluded.staff_id`,
            createdUserId: sql`excluded.created_user_id`,
            clientId: sql`excluded.client_id`,
            visitId: sql`excluded.visit_id`,
            datetime: sql`excluded.datetime`,
            date: sql`excluded.date`,
            createDate: sql`excluded.create_date`,
            comment: sql`excluded.comment`,
            online: sql`excluded.online`,
            attendance: sql`excluded.attendance`,
            confirmed: sql`excluded.confirmed`,
            seanceLength: sql`excluded.seance_length`,
            length: sql`excluded.length`,
            paidFull: sql`excluded.paid_full`,
            paymentType: sql`excluded.payment_type`,
            paymentAmount: sql`excluded.payment_amount`,
            deleted: sql`excluded.deleted`,
            fullData: sql`excluded.full_data`,
            updatedAt: sql`now()`,
          },
        })
        .returning();
      
      results.push(...batchResults);
    }

    // Reset clientResponse in smsMessages for bookings where attendance CHANGED to waiting (0)
    // This ensures cards move back to confirmation section when status is reset in YClients
    // Only reset if there was an actual downgrade (previous attendance != 0, new attendance == 0)
    const downgradedIds = bookingRecords
      .filter(b => {
        const prevAtt = previousAttendance.get(b.id);
        // Downgrade: was confirmed (2) or attended (1), now waiting (0)
        return b.attendance === 0 && prevAtt !== undefined && prevAtt !== 0;
      })
      .map(b => b.id);
    
    if (downgradedIds.length > 0) {
      await db
        .update(smsMessages)
        .set({ clientResponse: null })
        .where(inArray(smsMessages.bookingId, downgradedIds));
      console.log(`[Sync] Reset clientResponse for ${downgradedIds.length} downgraded bookings:`, downgradedIds);
    }

    // Parse and save goods_transactions from all booking records
    const allTransactions: InsertGoodsTransaction[] = [];
    for (const bookingRecord of bookingRecords) {
      const transactions = parseGoodsTransactions(bookingRecord);
      allTransactions.push(...transactions);
    }
    
    // Save all transactions in one batch
    if (allTransactions.length > 0) {
      await this.upsertGoodsTransactions(allTransactions);
    }

    // Создаём/обновляем клиентов и связываем с записями
    // Собираем уникальные телефоны из загруженных записей
    const clientsToProcess = new Map<string, { phoneRaw: string; name: string; email?: string; yclientsClientId?: number; bookingIds: number[] }>();
    
    for (const bookingRecord of bookingRecords) {
      const clientPhone = bookingRecord.client?.phone || bookingRecord.clients?.[0]?.phone;
      if (!clientPhone) continue;
      
      const phoneNormalized = normalizePhone(clientPhone);
      if (!phoneNormalized) continue;
      
      const clientName = bookingRecord.client?.name || bookingRecord.clients?.[0]?.name || 'Неизвестный';
      const clientEmail = bookingRecord.client?.email || bookingRecord.clients?.[0]?.email;
      const yclientsClientId = bookingRecord.client?.id || bookingRecord.clients?.[0]?.id;
      
      if (!clientsToProcess.has(phoneNormalized)) {
        clientsToProcess.set(phoneNormalized, {
          phoneRaw: clientPhone,
          name: clientName,
          email: clientEmail,
          yclientsClientId: yclientsClientId,
          bookingIds: [bookingRecord.id],
        });
      } else {
        const existing = clientsToProcess.get(phoneNormalized)!;
        existing.bookingIds.push(bookingRecord.id);
        // Обновляем данные клиента на более свежие (последняя запись имеет приоритет)
        if (clientName && clientName !== 'Неизвестный') {
          existing.name = clientName;
        }
        if (clientEmail) {
          existing.email = clientEmail;
        }
        if (yclientsClientId) {
          existing.yclientsClientId = yclientsClientId;
        }
      }
    }
    
    // Создаём/обновляем клиентов и обновляем записи
    for (const [phoneNormalized, clientData] of Array.from(clientsToProcess.entries())) {
      try {
        const client = await this.upsertClient({
          phoneRaw: clientData.phoneRaw,
          name: clientData.name,
          email: clientData.email,
          yclientsClientId: clientData.yclientsClientId,
        });
        
        // Обновляем local_client_id в записях
        await db.update(bookings)
          .set({ localClientId: client.id })
          .where(inArray(bookings.id, clientData.bookingIds));
      } catch (e) {
        console.error(`[Storage] Failed to link client ${phoneNormalized} to ${clientData.bookingIds.length} bookings:`, e);
      }
    }

    return results;
  }

  async getBookingsUpdatedBefore(timestamp: Date): Promise<Booking[]> {
    return await db.select().from(bookings)
      .where(lte(bookings.updatedAt, timestamp))
      .orderBy(bookings.datetime);
  }

  async getBookingsForDate(date: number): Promise<Booking[]> {
    return await db.select().from(bookings)
      .where(eq(bookings.date, date))
      .orderBy(bookings.datetime);
  }

  async deleteBookingsNotInList(companyId: number, startDate: number, endDate: number, keepIds: number[]): Promise<number> {
    const conditions = [
      eq(bookings.companyId, companyId),
      gte(bookings.datetime, startDate),
      lte(bookings.datetime, endDate)
    ];
    
    if (keepIds.length > 0) {
      conditions.push(notInArray(bookings.id, keepIds));
    }
    
    const deleted = await db
      .delete(bookings)
      .where(and(...conditions))
      .returning({ id: bookings.id });
    
    if (deleted.length > 0) {
      console.log(`[Storage] Deleted ${deleted.length} bookings not in API response for company ${companyId}`);
    }
    
    return deleted.length;
  }

  async getBookingsLight(filters: {
    startDate?: number;
    endDate?: number;
    companyId?: number;
  }): Promise<any[]> {
    const conditions: string[] = ["deleted = false"];
    const params: any[] = [];
    let paramIndex = 1;
    
    if (filters.startDate) {
      conditions.push(`datetime >= $${paramIndex}`);
      params.push(filters.startDate);
      paramIndex++;
    }
    if (filters.endDate) {
      conditions.push(`datetime <= $${paramIndex}`);
      params.push(filters.endDate);
      paramIndex++;
    }
    if (filters.companyId) {
      conditions.push(`company_id = $${paramIndex}`);
      params.push(filters.companyId);
      paramIndex++;
    }
    
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    
    const query = `
      SELECT 
        id,
        company_id,
        staff_id,
        created_user_id,
        client_id,
        datetime,
        date,
        attendance,
        confirmed,
        seance_length,
        deleted,
        paid_full,
        payment_type,
        payment_amount,
        COALESCE(full_data->'client'->>'name', full_data->'clients'->0->>'name', '') as client_name,
        COALESCE(full_data->'client'->>'phone', full_data->'clients'->0->>'phone', '') as client_phone,
        COALESCE(full_data->'services', '[]'::jsonb) as services,
        COALESCE(full_data->>'comment', '') as comment
      FROM bookings
      ${whereClause}
      ORDER BY datetime
    `;
    
    const result = await pool.query(query, params);
    return result.rows;
  }

  async getBookingsByIds(ids: number[]): Promise<Booking[]> {
    if (ids.length === 0) return [];
    
    return db.select().from(bookings)
      .where(sql`${bookings.id} IN (${sql.join(ids.map(id => sql`${id}`), sql`, `)})`)
      .orderBy(desc(bookings.datetime));
  }

  // Goods Transactions methods
  async getGoodsTransactions(filters: {
    startDate?: number;
    endDate?: number;
    staffId?: number;
    isSubscription?: boolean;
  }): Promise<GoodsTransaction[]> {
    const conditions = [];
    
    if (filters.startDate) {
      conditions.push(gte(goodsTransactions.date, filters.startDate));
    }
    if (filters.endDate) {
      conditions.push(lte(goodsTransactions.date, filters.endDate));
    }
    if (filters.staffId) {
      conditions.push(eq(goodsTransactions.staffId, filters.staffId));
    }
    if (filters.isSubscription !== undefined) {
      conditions.push(eq(goodsTransactions.isSubscription, filters.isSubscription));
    }

    if (conditions.length === 0) {
      return await db.select().from(goodsTransactions).orderBy(goodsTransactions.date);
    }

    return await db.select().from(goodsTransactions)
      .where(and(...conditions))
      .orderBy(goodsTransactions.date);
  }

  async upsertGoodsTransaction(transaction: InsertGoodsTransaction): Promise<GoodsTransaction> {
    const result = await db
      .insert(goodsTransactions)
      .values(transaction)
      .onConflictDoUpdate({
        target: goodsTransactions.transactionId,
        set: {
          ...transaction,
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  }

  async upsertGoodsTransactions(transactions: InsertGoodsTransaction[]): Promise<GoodsTransaction[]> {
    if (transactions.length === 0) return [];

    // Фильтруем транзакции без transactionId (не можем делать upsert без уникального ключа)
    const validTransactions = transactions.filter(t => t.transactionId != null);
    
    if (validTransactions.length === 0) {
      console.log('[Goods Transactions] Skipping - all transactions have null transactionId');
      return [];
    }

    if (validTransactions.length < transactions.length) {
      console.log(`[Goods Transactions] Filtered out ${transactions.length - validTransactions.length} transactions with null transactionId`);
    }

    // Insert in batches for better performance
    const batchSize = 100;
    const results: GoodsTransaction[] = [];

    for (let i = 0; i < validTransactions.length; i += batchSize) {
      const batch = validTransactions.slice(i, i + batchSize);
      const batchResults = await db
        .insert(goodsTransactions)
        .values(batch)
        .onConflictDoUpdate({
          target: goodsTransactions.transactionId,
          set: {
            bookingId: sql`excluded.booking_id`,
            staffId: sql`excluded.staff_id`,
            masterId: sql`excluded.master_id`,
            createdUserId: sql`excluded.created_user_id`,
            clientId: sql`excluded.client_id`,
            goodId: sql`excluded.good_id`,
            title: sql`excluded.title`,
            cost: sql`excluded.cost`,
            amount: sql`excluded.amount`,
            isSubscription: sql`excluded.is_subscription`,
            isCertificate: sql`excluded.is_certificate`,
            loyaltyAbonementId: sql`excluded.loyalty_abonement_id`,
            loyaltyCertificateId: sql`excluded.loyalty_certificate_id`,
            date: sql`excluded.date`,
            fullData: sql`excluded.full_data`,
            updatedAt: new Date(),
          },
        })
        .returning();
      
      results.push(...batchResults);
    }

    return results;
  }

  // Sales methods
  async getSales(filters: {
    startDate?: number;
    endDate?: number;
    masterId?: number;
    companyId?: number;
  } = {}): Promise<Sale[]> {
    const conditions = [];

    if (filters.startDate) {
      conditions.push(gte(sales.date, filters.startDate));
    }
    if (filters.endDate) {
      conditions.push(lte(sales.date, filters.endDate));
    }
    if (filters.masterId) {
      conditions.push(eq(sales.masterId, filters.masterId));
    }
    if (filters.companyId) {
      conditions.push(eq(sales.companyId, filters.companyId));
    }

    if (conditions.length === 0) {
      return await db.select().from(sales).orderBy(sales.date);
    }

    return await db.select().from(sales)
      .where(and(...conditions))
      .orderBy(sales.date);
  }

  async saveSales(salesRecords: any[]): Promise<Sale[]> {
    if (salesRecords.length === 0) return [];

    const salesData: InsertSale[] = salesRecords.map(sale => ({
      transactionId: sale.transactionId,
      companyId: sale.companyId || null,
      clientId: sale.clientId || null,
      masterId: sale.masterId || null,
      createdUserId: sale.createdUserId || null,
      goodId: sale.goodId || null,
      goodTitle: sale.goodTitle,
      cost: sale.cost || 0,
      amount: sale.amount || 1,
      isSubscription: sale.isSubscription || false,
      isCertificate: sale.isCertificate || false,
      loyaltyAbonementId: sale.loyaltyAbonementId || null,
      loyaltyCertificateId: sale.loyaltyCertificateId || null,
      paymentType: sale.paymentType || null,
      date: sale.date,
      datetime: sale.datetime || null,
      fullData: sale.fullData,
      updatedAt: sale.updatedAt || new Date(),
    }));

    // Insert in batches for better performance
    const batchSize = 100;
    const results: Sale[] = [];

    for (let i = 0; i < salesData.length; i += batchSize) {
      const batch = salesData.slice(i, i + batchSize);
      const batchResults = await db
        .insert(sales)
        .values(batch)
        .onConflictDoUpdate({
          target: sales.transactionId,
          set: {
            companyId: sql`excluded.company_id`,
            clientId: sql`excluded.client_id`,
            masterId: sql`excluded.master_id`,
            createdUserId: sql`excluded.created_user_id`,
            goodId: sql`excluded.good_id`,
            goodTitle: sql`excluded.good_title`,
            cost: sql`excluded.cost`,
            amount: sql`excluded.amount`,
            isSubscription: sql`excluded.is_subscription`,
            isCertificate: sql`excluded.is_certificate`,
            loyaltyAbonementId: sql`excluded.loyalty_abonement_id`,
            loyaltyCertificateId: sql`excluded.loyalty_certificate_id`,
            paymentType: sql`excluded.payment_type`,
            date: sql`excluded.date`,
            datetime: sql`excluded.datetime`,
            fullData: sql`excluded.full_data`,
            updatedAt: new Date(),
          },
        })
        .returning();
      
      results.push(...batchResults);
    }

    return results;
  }

  async getSalesByDateRange(startDate: number, endDate: number): Promise<Sale[]> {
    return await db.select().from(sales)
      .where(and(
        gte(sales.date, startDate),
        lte(sales.date, endDate)
      ))
      .orderBy(sales.date);
  }

  // Company methods
  async getCompanies(): Promise<Company[]> {
    return await db.select().from(companies).orderBy(companies.id);
  }

  async getAllCompanies(): Promise<Company[]> {
    return this.getCompanies(); // Alias для совместимости
  }

  async getCompanyById(id: number): Promise<Company | undefined> {
    const result = await db.select().from(companies).where(eq(companies.id, id)).limit(1);
    return result[0];
  }

  async upsertCompany(data: InsertCompany): Promise<Company> {
    const result = await db
      .insert(companies)
      .values({
        ...data,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: companies.id,
        set: {
          title: sql`excluded.title`,
          publicTitle: sql`excluded.public_title`,
          shortTitle: sql`excluded.short_title`,
          city: sql`excluded.city`,
          address: sql`excluded.address`,
          phone: sql`excluded.phone`,
          updatedAt: new Date(),
        },
      })
      .returning();
    
    return result[0];
  }

  // Search client by phone number in bookings
  async searchClientByPhone(phone: string): Promise<{ id: number; name: string; phone: string } | null> {
    // Normalize phone - extract last 10 digits
    const digitsOnly = phone.replace(/\D/g, '');
    const last10 = digitsOnly.slice(-10);
    
    if (last10.length < 10) {
      return null;
    }
    
    // Use SQL LIKE to search in JSONB field
    const result = await db.select({ fullData: bookings.fullData })
      .from(bookings)
      .where(sql`full_data->'client'->>'phone' LIKE ${'%' + last10}`)
      .limit(1);
    
    if (result.length > 0) {
      const data = result[0].fullData as any;
      const client = data?.client;
      
      if (client) {
        return {
          id: client.id,
          name: client.name || 'Без имени',
          phone: client.phone,
        };
      }
    }
    
    // Try clients array as fallback
    const result2 = await db.select({ fullData: bookings.fullData })
      .from(bookings)
      .where(sql`full_data->'clients'->0->>'phone' LIKE ${'%' + last10}`)
      .limit(1);
    
    if (result2.length > 0) {
      const data = result2[0].fullData as any;
      const client = data?.clients?.[0];
      
      if (client) {
        return {
          id: client.id,
          name: client.name || 'Без имени',
          phone: client.phone,
        };
      }
    }
    
    return null;
  }

  // Get bookings by client phone number
  async getBookingsByPhone(phone: string, limit: number = 10): Promise<Booking[]> {
    // Normalize phone - extract last 10 digits
    const digitsOnly = phone.replace(/\D/g, '');
    const last10 = digitsOnly.slice(-10);
    
    if (last10.length < 10) {
      return [];
    }
    
    // Search in client.phone or clients[0].phone, order by datetime descending
    const result = await db.select()
      .from(bookings)
      .where(
        or(
          sql`full_data->'client'->>'phone' LIKE ${'%' + last10}`,
          sql`full_data->'clients'->0->>'phone' LIKE ${'%' + last10}`
        )
      )
      .orderBy(desc(bookings.datetime))
      .limit(limit);
    
    return result;
  }

  // SMS Template methods
  async getSmsTemplates(): Promise<SmsTemplate[]> {
    return db.select().from(smsTemplates).orderBy(smsTemplates.createdAt);
  }

  async getSmsTemplatesByType(templateType: string): Promise<SmsTemplate[]> {
    return db.select().from(smsTemplates)
      .where(eq(smsTemplates.templateType, templateType))
      .orderBy(smsTemplates.createdAt);
  }

  async getSmsTemplateById(id: number): Promise<SmsTemplate | undefined> {
    const result = await db.select().from(smsTemplates).where(eq(smsTemplates.id, id)).limit(1);
    return result[0];
  }

  async createSmsTemplate(data: InsertSmsTemplate): Promise<SmsTemplate> {
    const result = await db.insert(smsTemplates).values(data).returning();
    return result[0];
  }

  async updateSmsTemplate(id: number, data: Partial<InsertSmsTemplate>): Promise<SmsTemplate | undefined> {
    const result = await db.update(smsTemplates)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(smsTemplates.id, id))
      .returning();
    return result[0];
  }

  async deleteSmsTemplate(id: number): Promise<void> {
    await db.delete(smsTemplates).where(eq(smsTemplates.id, id));
  }

  // Get bookings that received primary SMS but haven't responded yet
  async getBookingsWithPrimarySmsButNoResponse(bookingIds: number[]): Promise<number[]> {
    if (bookingIds.length === 0) return [];
    
    // Find bookings where:
    // 1. We sent an outgoing primary SMS
    // 2. No incoming response was received for that booking
    // 3. No reminder has been sent yet
    const result = await db.execute(sql`
      SELECT DISTINCT s.booking_id
      FROM sms_messages s
      WHERE s.booking_id = ANY(${bookingIds})
        AND s.direction = 'outgoing'
        AND (s.message_purpose = 'primary' OR s.message_purpose IS NULL)
        AND s.status IN ('sent', 'delivered')
        AND s.client_response IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM sms_messages r 
          WHERE r.booking_id = s.booking_id 
            AND r.message_purpose = 'reminder'
            AND r.direction = 'outgoing'
        )
    `);
    
    return (result.rows as any[]).map(row => row.booking_id);
  }

  // Check if reminder has already been sent for a booking
  async hasReminderBeenSent(bookingId: number): Promise<boolean> {
    const result = await db.select()
      .from(smsMessages)
      .where(
        and(
          eq(smsMessages.bookingId, bookingId),
          eq(smsMessages.direction, 'outgoing'),
          eq(smsMessages.messagePurpose, 'reminder')
        )
      )
      .limit(1);
    
    return result.length > 0;
  }

  // SMS Message methods
  async getSmsMessages(filters?: { phone?: string; direction?: string }): Promise<SmsMessage[]> {
    let query = db.select().from(smsMessages);
    
    const conditions = [];
    if (filters?.phone) {
      conditions.push(eq(smsMessages.phone, filters.phone));
    }
    if (filters?.direction) {
      conditions.push(eq(smsMessages.direction, filters.direction));
    }
    
    if (conditions.length > 0) {
      return db.select().from(smsMessages)
        .where(and(...conditions))
        .orderBy(smsMessages.createdAt);
    }
    
    return db.select().from(smsMessages).orderBy(smsMessages.createdAt);
  }

  async createSmsMessage(data: InsertSmsMessage): Promise<SmsMessage> {
    const result = await db.insert(smsMessages).values(data).returning();
    return result[0];
  }

  async updateSmsMessageStatus(id: number, status: string): Promise<void> {
    await db.update(smsMessages)
      .set({ status })
      .where(eq(smsMessages.id, id));
  }

  async getSmsChatsByPhone(): Promise<{ phone: string; clientName: string | null; lastMessage: string; lastMessageAt: Date; unreadCount: number }[]> {
    const result = await db.execute(sql`
      WITH last_messages AS (
        SELECT DISTINCT ON (phone) 
          phone,
          client_name as "clientName",
          message as "lastMessage",
          created_at as "lastMessageAt"
        FROM sms_messages
        ORDER BY phone, created_at DESC
      ),
      unread_counts AS (
        SELECT phone, COUNT(*) as unread
        FROM sms_messages
        WHERE direction = 'incoming' 
          AND (chat_read IS NULL OR chat_read = false)
        GROUP BY phone
      )
      SELECT 
        lm.phone,
        lm."clientName",
        lm."lastMessage",
        lm."lastMessageAt",
        COALESCE(uc.unread, 0)::int as "unreadCount"
      FROM last_messages lm
      LEFT JOIN unread_counts uc ON lm.phone = uc.phone
      ORDER BY lm."lastMessageAt" DESC
    `);
    return result.rows as any;
  }

  async markChatAsRead(phone: string): Promise<void> {
    await db.update(smsMessages)
      .set({ chatRead: true })
      .where(and(
        eq(smsMessages.phone, phone),
        eq(smsMessages.direction, 'incoming')
      ));
  }

  async findPendingActionByPhone(phone: string): Promise<SmsMessage | null> {
    // Find the most recent outgoing SMS with pending actions for this phone
    // Order by createdAt DESC, then by id DESC as tie-breaker
    const result = await db.select().from(smsMessages)
      .where(and(
        eq(smsMessages.phone, phone),
        eq(smsMessages.direction, 'outgoing'),
        eq(smsMessages.isActionPending, true)
      ))
      .orderBy(desc(smsMessages.createdAt), desc(smsMessages.id))
      .limit(1);
    return result[0] || null;
  }

  async markActionHandled(id: number, action: string, clientResponse?: string): Promise<void> {
    // Get the message to find the phone
    const msg = await db.select().from(smsMessages).where(eq(smsMessages.id, id)).limit(1);
    const phone = msg[0]?.phone;
    
    await db.update(smsMessages)
      .set({ 
        handledAction: action, 
        handledAt: new Date(),
        isActionPending: false,
        clientResponse: clientResponse || action,
      })
      .where(eq(smsMessages.id, id));
    
    // Auto-mark chat as read when client responds with 1/2/3
    if (phone) {
      await this.markChatAsRead(phone);
    }
  }
  
  async getBookingClientResponses(bookingIds: number[]): Promise<Map<number, string>> {
    const result = new Map<number, string>();
    if (bookingIds.length === 0) return result;
    
    // Get client responses for bookings from handled SMS
    const messages = await db.select().from(smsMessages)
      .where(and(
        sql`${smsMessages.bookingId} IN (${sql.join(bookingIds.map(id => sql`${id}`), sql`, `)})`,
        eq(smsMessages.direction, 'outgoing'),
        sql`${smsMessages.clientResponse} IS NOT NULL`
      ))
      .orderBy(desc(smsMessages.handledAt));
    
    // Take the most recent response for each booking
    for (const msg of messages) {
      if (msg.bookingId && msg.clientResponse && !result.has(msg.bookingId)) {
        result.set(msg.bookingId, msg.clientResponse);
      }
    }
    
    return result;
  }

  async getLastSmsForBookings(bookingIds: number[]): Promise<Map<number, { sentAt: Date; status: string }>> {
    const result = new Map<number, { sentAt: Date; status: string }>();
    
    if (bookingIds.length === 0) return result;
    
    // Get last outgoing SMS for each booking
    const messages = await db.select().from(smsMessages)
      .where(and(
        sql`${smsMessages.bookingId} IN (${sql.join(bookingIds.map(id => sql`${id}`), sql`, `)})`,
        eq(smsMessages.direction, 'outgoing')
      ))
      .orderBy(desc(smsMessages.createdAt));
    
    // Group by bookingId and take the most recent one
    for (const msg of messages) {
      if (msg.bookingId && !result.has(msg.bookingId)) {
        result.set(msg.bookingId, {
          sentAt: msg.createdAt,
          status: msg.status || 'sent',
        });
      }
    }
    
    return result;
  }

  // Transfer management methods
  async getAllTransfers(): Promise<SmsMessage[]> {
    // Get all SMS with clientResponse = 'transfer' that are not ignored
    return db.select().from(smsMessages)
      .where(and(
        eq(smsMessages.clientResponse, 'transfer'),
        eq(smsMessages.direction, 'outgoing'),
        sql`${smsMessages.transferIgnored} IS NOT TRUE`
      ))
      .orderBy(desc(smsMessages.handledAt));
  }

  async ignoreTransfer(bookingId: number): Promise<void> {
    // Mark all transfers for this booking as ignored
    await db.update(smsMessages)
      .set({ transferIgnored: true })
      .where(and(
        eq(smsMessages.bookingId, bookingId),
        eq(smsMessages.clientResponse, 'transfer')
      ));
  }

  // Cancel management methods
  async getAllCancellations(): Promise<SmsMessage[]> {
    // Get all SMS with clientResponse = 'cancel' that are not ignored
    return db.select().from(smsMessages)
      .where(and(
        eq(smsMessages.clientResponse, 'cancel'),
        eq(smsMessages.direction, 'outgoing'),
        sql`${smsMessages.cancelIgnored} IS NOT TRUE`
      ))
      .orderBy(desc(smsMessages.handledAt));
  }

  async ignoreCancellation(bookingId: number): Promise<void> {
    // Mark all cancellations for this booking as ignored
    await db.update(smsMessages)
      .set({ cancelIgnored: true })
      .where(and(
        eq(smsMessages.bookingId, bookingId),
        eq(smsMessages.clientResponse, 'cancel')
      ));
  }

  // Local Confirmation methods
  async getLocalConfirmations(filters?: { startDate?: Date; endDate?: Date; companyId?: number }): Promise<LocalConfirmation[]> {
    const conditions = [];
    
    if (filters?.startDate) {
      conditions.push(gte(localConfirmations.confirmedAt, filters.startDate));
    }
    if (filters?.endDate) {
      conditions.push(lte(localConfirmations.confirmedAt, filters.endDate));
    }
    if (filters?.companyId) {
      conditions.push(eq(localConfirmations.companyId, filters.companyId));
    }
    
    if (conditions.length > 0) {
      return db.select().from(localConfirmations)
        .where(and(...conditions))
        .orderBy(localConfirmations.confirmedAt);
    }
    
    return db.select().from(localConfirmations).orderBy(localConfirmations.confirmedAt);
  }

  async getLocalConfirmationByBookingId(bookingId: number): Promise<LocalConfirmation | undefined> {
    const result = await db.select().from(localConfirmations)
      .where(eq(localConfirmations.bookingId, bookingId))
      .limit(1);
    return result[0];
  }

  async createLocalConfirmation(data: InsertLocalConfirmation): Promise<LocalConfirmation> {
    const result = await db.insert(localConfirmations)
      .values(data)
      .onConflictDoUpdate({
        target: localConfirmations.bookingId,
        set: { confirmedAt: new Date() },
      })
      .returning();
    return result[0];
  }

  async deleteLocalConfirmation(bookingId: number): Promise<void> {
    await db.delete(localConfirmations).where(eq(localConfirmations.bookingId, bookingId));
  }

  async getConfirmedBookingIds(filters?: { startDate?: Date; endDate?: Date; companyId?: number }): Promise<number[]> {
    const conditions = [];
    
    if (filters?.startDate) {
      conditions.push(gte(localConfirmations.confirmedAt, filters.startDate));
    }
    if (filters?.endDate) {
      conditions.push(lte(localConfirmations.confirmedAt, filters.endDate));
    }
    if (filters?.companyId) {
      conditions.push(eq(localConfirmations.companyId, filters.companyId));
    }
    
    let result;
    if (conditions.length > 0) {
      result = await db.select({ bookingId: localConfirmations.bookingId })
        .from(localConfirmations)
        .where(and(...conditions));
    } else {
      result = await db.select({ bookingId: localConfirmations.bookingId })
        .from(localConfirmations);
    }
    
    return result.map(r => r.bookingId);
  }

  // SMS Auto-Reply Template methods
  async getSmsAutoReplyTemplates(): Promise<SmsAutoReplyTemplate[]> {
    return db.select().from(smsAutoReplyTemplates);
  }

  async getSmsAutoReplyByCompanyAndAction(companyId: number, action: string): Promise<SmsAutoReplyTemplate | undefined> {
    const result = await db.select()
      .from(smsAutoReplyTemplates)
      .where(and(
        eq(smsAutoReplyTemplates.companyId, companyId),
        eq(smsAutoReplyTemplates.action, action)
      ));
    return result[0];
  }

  async upsertSmsAutoReplyTemplate(data: InsertSmsAutoReplyTemplate): Promise<SmsAutoReplyTemplate> {
    const existing = await this.getSmsAutoReplyByCompanyAndAction(data.companyId, data.action);
    
    if (existing) {
      const result = await db.update(smsAutoReplyTemplates)
        .set({ templateId: data.templateId, updatedAt: new Date() })
        .where(eq(smsAutoReplyTemplates.id, existing.id))
        .returning();
      return result[0];
    } else {
      const result = await db.insert(smsAutoReplyTemplates)
        .values(data)
        .returning();
      return result[0];
    }
  }

  // Client methods
  async getClientsStats(): Promise<{
    totalClients: number;
    totalBookings: number;
    totalAttended: number;
    totalNoShow: number;
  }> {
    const result = await pool.query(`
      SELECT 
        COUNT(*) as total_clients,
        COALESCE(SUM(total_bookings), 0) as total_bookings,
        COALESCE(SUM(attended_bookings), 0) as total_attended,
        COALESCE(SUM(no_show_bookings), 0) as total_no_show
      FROM clients
    `);
    const row = result.rows[0];
    return {
      totalClients: parseInt(row.total_clients) || 0,
      totalBookings: parseInt(row.total_bookings) || 0,
      totalAttended: parseInt(row.total_attended) || 0,
      totalNoShow: parseInt(row.total_no_show) || 0,
    };
  }

  async getClients(filters?: { search?: string; limit?: number; offset?: number }): Promise<LocalClient[]> {
    const limit = filters?.limit || 100;
    const offset = filters?.offset || 0;
    
    if (filters?.search) {
      const searchTerm = `%${filters.search}%`;
      return db.select().from(clients)
        .where(or(
          sql`${clients.name} ILIKE ${searchTerm}`,
          sql`${clients.phoneNormalized} ILIKE ${searchTerm}`,
          sql`${clients.phoneRaw} ILIKE ${searchTerm}`
        ))
        .orderBy(desc(clients.lastSeenAt))
        .limit(limit)
        .offset(offset);
    }
    
    return db.select().from(clients)
      .orderBy(desc(clients.lastSeenAt))
      .limit(limit)
      .offset(offset);
  }

  async getClientById(id: number): Promise<LocalClient | undefined> {
    const result = await db.select().from(clients).where(eq(clients.id, id)).limit(1);
    return result[0];
  }

  async getClientByPhone(phoneNormalized: string): Promise<LocalClient | undefined> {
    const result = await db.select().from(clients)
      .where(eq(clients.phoneNormalized, phoneNormalized))
      .limit(1);
    return result[0];
  }

  async upsertClient(data: { phoneRaw: string; name: string; email?: string; yclientsClientId?: number }): Promise<LocalClient> {
    const phoneNormalized = normalizePhone(data.phoneRaw);
    if (!phoneNormalized) {
      throw new Error(`Invalid phone number: ${data.phoneRaw}`);
    }
    
    const existing = await this.getClientByPhone(phoneNormalized);
    
    if (existing) {
      // Обновляем существующего клиента
      const result = await db.update(clients)
        .set({
          name: data.name || existing.name,
          email: data.email || existing.email,
          yclientsClientId: data.yclientsClientId || existing.yclientsClientId,
          lastSeenAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(clients.id, existing.id))
        .returning();
      return result[0];
    } else {
      // Создаём нового клиента
      const result = await db.insert(clients)
        .values({
          phoneNormalized,
          phoneRaw: data.phoneRaw,
          name: data.name || 'Неизвестный',
          email: data.email || null,
          yclientsClientId: data.yclientsClientId || null,
          totalBookings: 0,
          attendedBookings: 0,
          noShowBookings: 0,
          confirmedBookings: 0,
          cancelledBookings: 0,
          firstSeenAt: new Date(),
          lastSeenAt: new Date(),
        })
        .returning();
      return result[0];
    }
  }

  async updateClientStats(clientId: number): Promise<void> {
    // Подсчёт статистики из bookings
    const statsQuery = await pool.query(`
      SELECT
        COUNT(*) as total,
        COUNT(CASE WHEN attendance = 1 THEN 1 END) as attended,
        COUNT(CASE WHEN attendance = -1 THEN 1 END) as no_show,
        COUNT(CASE WHEN attendance = 2 THEN 1 END) as confirmed,
        COUNT(CASE WHEN deleted = true THEN 1 END) as cancelled
      FROM bookings
      WHERE local_client_id = $1
    `, [clientId]);
    
    const stats = statsQuery.rows[0];
    
    await db.update(clients)
      .set({
        totalBookings: parseInt(stats.total) || 0,
        attendedBookings: parseInt(stats.attended) || 0,
        noShowBookings: parseInt(stats.no_show) || 0,
        confirmedBookings: parseInt(stats.confirmed) || 0,
        cancelledBookings: parseInt(stats.cancelled) || 0,
        updatedAt: new Date(),
      })
      .where(eq(clients.id, clientId));
  }

  async migrateClientsFromBookings(): Promise<{ created: number; updated: number }> {
    console.log('[Migration] Starting client migration from bookings...');
    
    // Получаем уникальные телефоны из bookings
    const phonesQuery = await pool.query(`
      SELECT DISTINCT 
        full_data->'client'->>'phone' as phone,
        full_data->'client'->>'name' as name,
        full_data->'client'->>'email' as email,
        (full_data->'client'->>'id')::int as yclients_id
      FROM bookings
      WHERE full_data->'client'->>'phone' IS NOT NULL
        AND full_data->'client'->>'phone' != ''
      UNION
      SELECT DISTINCT 
        full_data->'clients'->0->>'phone' as phone,
        full_data->'clients'->0->>'name' as name,
        full_data->'clients'->0->>'email' as email,
        (full_data->'clients'->0->>'id')::int as yclients_id
      FROM bookings
      WHERE full_data->'clients'->0->>'phone' IS NOT NULL
        AND full_data->'clients'->0->>'phone' != ''
    `);
    
    let created = 0;
    let updated = 0;
    
    for (const row of phonesQuery.rows) {
      if (!row.phone) continue;
      
      const phoneNormalized = normalizePhone(row.phone);
      if (!phoneNormalized) continue;
      
      try {
        const existing = await this.getClientByPhone(phoneNormalized);
        if (existing) {
          updated++;
        } else {
          await this.upsertClient({
            phoneRaw: row.phone,
            name: row.name || 'Неизвестный',
            email: row.email || undefined,
            yclientsClientId: row.yclients_id || undefined,
          });
          created++;
        }
      } catch (e) {
        // Игнорируем ошибки дублирования
      }
    }
    
    // Обновляем local_client_id в bookings
    console.log('[Migration] Linking bookings to clients...');
    await pool.query(`
      UPDATE bookings b
      SET local_client_id = c.id
      FROM clients c
      WHERE (
        regexp_replace(COALESCE(b.full_data->'client'->>'phone', b.full_data->'clients'->0->>'phone', ''), '[^0-9]', '', 'g') != ''
      )
      AND c.phone_normalized = (
        CASE 
          WHEN LENGTH(regexp_replace(COALESCE(b.full_data->'client'->>'phone', b.full_data->'clients'->0->>'phone', ''), '[^0-9]', '', 'g')) = 11 
               AND regexp_replace(COALESCE(b.full_data->'client'->>'phone', b.full_data->'clients'->0->>'phone', ''), '[^0-9]', '', 'g') LIKE '8%'
          THEN '+7' || SUBSTRING(regexp_replace(COALESCE(b.full_data->'client'->>'phone', b.full_data->'clients'->0->>'phone', ''), '[^0-9]', '', 'g'), 2)
          WHEN LENGTH(regexp_replace(COALESCE(b.full_data->'client'->>'phone', b.full_data->'clients'->0->>'phone', ''), '[^0-9]', '', 'g')) = 10
          THEN '+7' || regexp_replace(COALESCE(b.full_data->'client'->>'phone', b.full_data->'clients'->0->>'phone', ''), '[^0-9]', '', 'g')
          WHEN LENGTH(regexp_replace(COALESCE(b.full_data->'client'->>'phone', b.full_data->'clients'->0->>'phone', ''), '[^0-9]', '', 'g')) = 11
          THEN '+' || regexp_replace(COALESCE(b.full_data->'client'->>'phone', b.full_data->'clients'->0->>'phone', ''), '[^0-9]', '', 'g')
          ELSE NULL
        END
      )
      AND b.local_client_id IS NULL
    `);
    
    // Обновляем статистику для всех клиентов
    console.log('[Migration] Updating client statistics...');
    const allClients = await db.select({ id: clients.id }).from(clients);
    for (const client of allClients) {
      await this.updateClientStats(client.id);
    }
    
    console.log(`[Migration] Completed: ${created} created, ${updated} existing`);
    return { created, updated };
  }

  async getClientWithBookings(clientId: number): Promise<{ client: LocalClient; bookings: Booking[] } | undefined> {
    const client = await this.getClientById(clientId);
    if (!client) return undefined;
    
    const clientBookings = await db.select().from(bookings)
      .where(eq(bookings.localClientId, clientId))
      .orderBy(desc(bookings.datetime));
    
    return { client, bookings: clientBookings };
  }

  // AI Settings methods
  async getAiSettings(): Promise<AiSettings | undefined> {
    const result = await db.select().from(aiSettings).limit(1);
    return result[0];
  }

  async saveAiSettings(data: Partial<InsertAiSettings>): Promise<AiSettings> {
    const existing = await this.getAiSettings();
    
    if (existing) {
      const result = await db.update(aiSettings)
        .set({
          ...data,
          updatedAt: new Date(),
        })
        .where(eq(aiSettings.id, existing.id))
        .returning();
      return result[0];
    } else {
      const result = await db.insert(aiSettings)
        .values({
          provider: data.provider || 'moonshot',
          model: data.model || 'kimi-k2-0711-preview',
          baseUrl: data.baseUrl || 'https://api.moonshot.ai/v1',
          apiKeyEncrypted: data.apiKeyEncrypted || null,
          isEnabled: data.isEnabled ?? false,
          temperature: data.temperature ?? 0.7,
          systemPrompt: data.systemPrompt,
        })
        .returning();
      return result[0];
    }
  }

  async getAiApiKey(): Promise<string | null> {
    const settings = await this.getAiSettings();
    return settings?.apiKeyEncrypted || null;
  }

  // AI Uniquify History methods
  async getAiUniquifyHistory(limit: number = 50): Promise<AiUniquifyHistory[]> {
    return db.select().from(aiUniquifyHistory)
      .orderBy(desc(aiUniquifyHistory.createdAt))
      .limit(limit);
  }

  async saveAiUniquifyHistory(data: InsertAiUniquifyHistory): Promise<AiUniquifyHistory> {
    const result = await db.insert(aiUniquifyHistory)
      .values(data)
      .returning();
    return result[0];
  }
}

export const storage = new DbStorage();
