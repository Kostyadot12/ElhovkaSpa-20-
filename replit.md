# YClients Dashboard

## Overview
This is a full-stack JavaScript application designed to integrate with the YClients API. Its primary purpose is to display client bookings, allow filtering by various criteria, and provide detailed information for each booking. The project aims to offer a comprehensive dashboard for managing and analyzing booking data, including payment analysis (subscriptions vs. cash) and administrator effectiveness tracking. It is built for production, featuring robust caching, error handling, and a user-friendly interface.

**Latest Update (Oct 30, 2025):** 
- **AUTOMATIC GOODS LOADING**: Implemented товарные операции (goods_transactions) integration
  - **CRITICAL FIX**: Discovered `/storage_operations` endpoint does NOT exist in YClients API
  - **CORRECT SOLUTION**: Extract `goods_transactions` array from booking records (embedded in `/records` endpoint response)
  - Automatic extraction: When loading bookings via "Загрузить с API", goods_transactions are extracted from the same data
  - New method: `extractAndSaveGoodsTransactions()` processes embedded transactions from bookings
  - Conversion: Goods transactions extracted and saved to DB with correct masterId tracking
  - New page: "Продажи товаров" (Sales) shows all goods transactions with statistics
  - Endpoint: `GET /api/goods-transactions?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD` for retrieving sales data
- **CRITICAL STATUS FIX**: Fixed booking status logic for past dates
  - Records with attendance=-1 (waiting) for past dates now correctly show as "Не пришел" (no-show)
  - Logic: If booking datetime passed >1 hour ago AND attendance=-1 → automatically converted to no-show
  - Statistics now accurate: Yesterday showed 31 "waiting" (incorrect) → now shows 31 "no-show" (correct)
- **YClients CRM Direct Links**: Added button to open specific booking in YClients CRM
  - Correct URL format: `https://yclients.com/timetable/{companyId}#main_date={date}&open_modal_by_record_id={recordId}`
  - Button positioned in first column (left of status badge) for easy access
  - Opens in new tab without triggering detail modal
- **UI Consistency**: Reordered revenue statistics - subscriptions now first, then cash/card
- **CRITICAL FIX**: Implemented `masterId` field in GoodsTransaction schema - tracks which administrator sold subscription/product
- Fixed admin analytics to use `masterId` instead of `staffId` for correct sales attribution
- All administrator sales now counted, even when admin didn't create the booking record
- Added "Загрузить с API" button to Admin Analytics page with SSE progress indicator
- Cache invalidation updated to refresh both bookings and admin-analytics queries
- Database cleared and tested with new masterId-based analytics logic

**Previous Updates (Oct 29, 2025):** 
- **Progress Indicator**: Real-time SSE streaming shows "Загружено X из Y (Z%)" during API loading
- Added "Загрузить с API" button on Dashboard for manual data loading with full pagination support
- Separated data viewing (from cache/DB) from data loading (API requests with pagination)
- Date range selector now loads from cache immediately, manual API loading on demand
- Implemented POST /api/bookings/load-range endpoint with automatic pagination (300 records/page)
- SSE (Server-Sent Events) for real-time progress updates with buffered parser
- Fixed cache invalidation using predicate-based query key matching
- Added DateRangeSelector with 6 quick presets + custom dual-month calendar
- Implemented buffered custom range selection to prevent duplicate API calls
- Fixed phone masking implementation - last 2 digits hidden with ** in all UI views

## User Preferences
- I prefer simple language and clear explanations.
- I like functional programming paradigms where appropriate.
- I prefer an iterative development approach with frequent updates.
- Please ask for confirmation before making any significant architectural changes or adding new major dependencies.
- I expect detailed explanations for complex solutions or design choices.
- Do not make changes to the `server/routes.ts` file without explicit instruction.
- Do not make changes to the `shared/schema.ts` file without explicit instruction.

## System Architecture
The application follows a modular, component-based architecture with a clear separation of concerns between frontend and backend.

### UI/UX Decisions
- **Design System**: Material Design principles with a focus on clear visual hierarchy, consistent spacing (4px, 8px, 16px, 24px), and semantic colors via CSS variables for theme support (dark/light mode).
- **Typography**: Inter for UI elements and JetBrains Mono for code/numbers.
- **Responsiveness**: Adaptive grid for various screen resolutions.
- **Interactivity**: Elevation system for consistent hover/active states.
- **Key Features**: Adaptive design, sidebar navigation, dashboard with statistics cards, date range selector with presets and Russian locale, smart loading buttons, booking list (table and card view), detailed booking view in a modal, skeleton screens for loading, empty states, and status badges.
- **Payment Analysis UI**: Dashboard statistics for subscription vs. cash bookings, colored coding for recent bookings, and a filter dropdown for payment types.
- **Date Range Selection**: Two-panel interface with preset sidebar (6 quick options) and dual-month calendar for custom ranges. Buffered selection prevents intermediate API calls on first date click.

### Technical Implementations
- **Frontend**: React, TypeScript, Tailwind CSS, Shadcn UI for components, Wouter for routing, TanStack Query for state management and caching, and date-fns for date handling.
- **Backend**: Express.js with Node.js, PostgreSQL (Neon) as the database, Drizzle ORM for database interactions.
- **YClients API Integration**: Automatic User Token acquisition, proper `Bearer {partner_token}, User {user_token}` authorization, correct date formatting (YYYY-MM-DD for API, Unix timestamps for DB), conversion of ISO8601 to Unix timestamps.
  - **CRITICAL: All monetary values in YClients API are in RUBLES**:
    - `payment_amount`: In RUBLES (no conversion needed)
    - `first_cost`, `cost`, `cost_to_pay`, `manual_cost`: In RUBLES (no conversion needed)
    - **DO NOT divide by 100** - all amounts are already in rubles, not kopecks
    - This is essential for accurate revenue calculations
- **Data Loading**: 
  - **Two-stage loading**: View from cache/DB (instant), load from API (manual, on-demand)
  - **Manual API Loading**: "Загрузить с API" button triggers `/api/bookings/load-range` endpoint
  - **Automatic Pagination**: Backend handles pagination (300 records/page) with 500ms delay between requests
  - **Real-time Progress**: SSE (Server-Sent Events) streams progress updates showing "Загружено X из Y (Z%)"
  - **Buffered SSE Parser**: Frontend uses buffered stream processing to safely handle chunk-split JSON payloads
  - **Progress Feedback**: Button text updates in real-time during loading, toast notification on completion
  - **Cache Invalidation**: Uses predicate-based matching for dynamic query keys
  - `UPSERT` logic for updating existing and adding new records
  - Moscow Time (UTC+3) offset handling
  - Batch upserts for performance
- **Caching**: Multi-level caching strategy:
    - **Past days**: Data served exclusively from the database with infinite TTL (0 API requests).
    - **Current day**: Data updated every 10 minutes based on the latest `updatedAt` timestamp.
    - Automatic saving of all loaded bookings to the database.
    - Filtering of deleted records (`deleted=false`) at all levels.
    - Graceful fallback to database data upon API unavailability.
- **Rate Limiting**: Implemented on the backend (30 req/min general, 10 req/min for heavy requests) with `trust proxy` enabled for Replit environments.
- **Error Handling**: Robust error processing with graceful degradation.
- **Database**: PostgreSQL (Neon) for persistent storage, utilizing Drizzle ORM with batch upsert via `onConflictDoUpdate`. WebSocket for Neon connectivity.

### Feature Specifications
- **Booking Statuses** (4 статуса в YClients):
  - `waiting` (Ожидание): attendance = -1
  - `attended` (Пришел): attendance = 1
  - `no-show` (Не пришел): attendance = 0
  - `confirmed` (Подтвердил): attendance = 2
- **YClients Attendance Values**:
  - `-1`: Ожидание (waiting) - запись создана, клиент ждет
  - `0`: Не пришел (no-show) - клиент не явился
  - `1`: Пришел (attended) - клиент пришел на визит
  - `2`: Подтвердил (confirmed) - клиент подтвердил запись
- **Payment Types**: 
  - `cash`: paid_full = 1 AND all services have cost_to_pay > 0
  - `subscription`: paid_full = 1 AND all services have cost_to_pay = 0
  - `mixed`: paid_full = 1 AND some services have cost_to_pay = 0, others > 0
  - `unpaid`: paid_full = 0 (debt)
- **Revenue Calculation**: Only `cash` and `mixed` bookings contribute to totalCashRevenue; `unpaid` bookings are excluded
- **Unpaid Tracking**: 
  - Dashboard displays count of unpaid bookings and total debt amount
  - Red highlighting (bg-red-50) for unpaid rows in table
  - Filter option "Не оплачено" to view only unpaid bookings
  - Database field `paidFull` stores YClients API `paid_full` status
- **Administrator Analytics**:
  - Track administrator effectiveness in selling subscriptions to walk-in clients
  - **Role Distinction (CRITICAL)**:
    - `staff_id` = Service master (мастер эпиляции) who performs treatments/procedures
    - `created_user_id` = Administrator who created/modified the booking record
    - **`master_id`** = АДМИНИСТРАТОР who sold the subscription/product (the key field for analytics!)
    - YClients API: `position.title` field identifies role (e.g., "Администратор")
  - **Data Schema**:
    - `bookings.createdUserId`: Tracks which admin created/modified the booking
    - `goodsTransactions.masterId`: **CRITICAL FIELD** - tracks which administrator sold the item/subscription
    - `goodsTransactions.staffId`: Service master (treatment provider)
    - `staff.position`: Contains role information (id, title)
    - **Admin analytics uses `masterId` from transactions** to determine who sold subscriptions
  - **Goods Transactions**: Automatically extracted from `goods_transactions` field embedded in booking records
    - **Data Source**: `/records` endpoint returns `goods_transactions` array for each booking
    - **No separate endpoint**: YClients API does NOT have `/storage_operations` endpoint
    - **Automatic Extraction**: `extractAndSaveGoodsTransactions()` method processes embedded transactions
    - `goodId`: Nullable (manual goods may lack good_id)
    - `masterId`: Administrator who sold this product/subscription (extracted from transaction.master_id)
    - `isSubscription`: True when `loyalty_abonement_id > 0`
    - `amount`: Negative for usage (-1), positive for purchase (>0)
    - Sales attribution: Uses `masterId` to track which admin sold subscriptions
  - **Metrics**:
    - **Potential**: Clients who came WITHOUT subscription (attendance=1, paymentType='cash')
    - **Sold**: Subscriptions purchased (isSubscription=true, amount>0) tracked by transaction.masterId
    - **Conversion Rate**: (sold / potential) × 100%
    - **Revenue**: Total from subscription sales (in rubles)
    - **Average Ticket**: Average subscription price
    - **Key Logic**: Admin gets credit for sale via masterId, even if they didn't create the booking
  - **UI Features**:
    - Date range selector with presets (today, yesterday, this week, last week, this month, last month, custom)
    - Summary statistics cards
    - Ranking table by revenue with conversion rate badges
    - Admin names cached from bookings, with fallback to "ID {adminId}"
- **Date Range Analysis**:
  - Main dashboard supports flexible date range selection for analyzing bookings across different time periods
  - 6 quick presets + custom calendar range (dual-month view)
  - All statistics and filters recalculate automatically for selected date range
  - Buffered custom selection: tempRange state prevents duplicate API calls until both from/to dates are selected
  - Default preset: "Yesterday" for immediate relevant data on load
  - Phone number masking: Last 2 digits hidden with ** in all views for privacy

## External Dependencies
- **YClients REST API**: For fetching booking, staff, and service data.
- **PostgreSQL (Neon)**: Cloud-hosted relational database for persistent data storage.
- **Drizzle ORM**: TypeScript ORM for interacting with PostgreSQL.
- **TanStack Query**: For data fetching, caching, and state management on the frontend.
- **date-fns**: For date manipulation and formatting.
- **Tailwind CSS**: Utility-first CSS framework.
- **Shadcn UI**: UI component library.