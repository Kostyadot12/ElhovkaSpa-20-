# YClients Dashboard

## Overview
This full-stack JavaScript application integrates with the YClients API to display and analyze client booking data. Its core purpose is to provide a comprehensive dashboard for managing booking information, including payment analysis (subscriptions vs. cash) and administrator effectiveness tracking. The project prioritizes production readiness with robust caching, error handling, and a user-friendly interface. A key ambition is to offer deep insights into booking trends and staff performance, especially regarding subscription sales, despite YClients API limitations regarding subscription sales data (only usage data is directly available).

## User Preferences
- I prefer simple language and clear explanations.
- I like functional programming paradigms where appropriate.
- I prefer an iterative development approach with frequent updates.
- Please ask for confirmation before making any significant architectural changes or adding new major dependencies.
- I expect detailed explanations for complex solutions or design choices.
- Do not make changes to the `server/routes.ts` file without explicit instruction.
- Do not make changes to the `shared/schema.ts` file without explicit instruction.

## System Architecture
The application employs a modular, component-based architecture, ensuring a clear separation between frontend and backend concerns.

### UI/UX Decisions
- **Design System**: Material Design principles, consistent spacing, semantic CSS variables for themes, and an elevation system for interactivity.
- **Typography**: Inter for UI, JetBrains Mono for code/numbers.
- **Responsiveness**: Adaptive grid for various screen sizes.
- **Key Features**: Sidebar navigation, dashboard with statistics cards, flexible date range selector (with Russian locale and presets), intelligent loading indicators, booking list (table/card view), detailed booking modals, skeleton screens, and status badges.
- **Payment Analysis UI**: Dashboard statistics differentiate subscription and cash bookings, with colored coding and payment type filtering.
- **Date Range Selection**: Dual-panel interface with six quick presets and a dual-month calendar for custom ranges, with buffered selection to optimize API calls.

### Technical Implementations
- **Frontend**: React, TypeScript, Tailwind CSS, Shadcn UI, Wouter (routing), TanStack Query (state/caching), date-fns.
- **Backend**: Express.js, Node.js, PostgreSQL (Neon), Drizzle ORM.
- **YClients API Integration**: Handles automatic user token acquisition, `Bearer {partner_token}, User {user_token}` authorization, correct date formatting (YYYY-MM-DD for API, Unix for DB), and ISO8601 to Unix timestamp conversion. All monetary values from YClients API are in RUBLES, requiring no division by 100.
- **Data Loading**: Features a two-stage approach: instant viewing from cache/DB and manual, on-demand loading from API via a "Загрузить с API" button. The backend manages automatic pagination (300 records/page with a 500ms delay). Real-time progress updates are provided via Server-Sent Events (SSE) with a buffered parser. Caching uses predicate-based invalidation, and data is upserted into the database, accounting for Moscow Time (UTC+3) offset and batch upserts for performance.
- **Reusable SSE Infrastructure**: Shared `useSalesLoader` hook (client/src/hooks/use-sales-loader.ts) encapsulates SSE logic for loading sales data via `/api/sales/load-range` endpoint. Hook accepts dateRange, optional companyId, invalidateKeys array, and success/error messages; returns loadFromApi function, isLoading state, and loadProgress state. Paired with `LoadProgressCard` component for consistent progress UI across products-sales and admin-analytics pages, eliminating ~110 lines of duplicated code.
- **Caching**: Multi-level strategy: past data served from DB with infinite TTL, current day data updated every 10 minutes based on `updatedAt`. All loaded bookings are saved to DB, and deleted records are filtered. Graceful fallback to DB data occurs if the API is unavailable.
- **Rate Limiting**: Backend rate limiting (30 req/min general, 10 req/min heavy) with `trust proxy` enabled.
- **Error Handling**: Robust processing with graceful degradation.
- **Database**: PostgreSQL (Neon) with Drizzle ORM for `onConflictDoUpdate` batch upserts.

### Feature Specifications
- **Booking Statuses**: Supports YClients' `waiting`, `attended`, `no-show`, and `confirmed` statuses, with past `waiting` records automatically converted to `no-show`.
- **Payment Types**: Categorizes bookings as `cash`, `subscription`, `mixed`, or `unpaid`. Revenue calculations exclude `unpaid` bookings.
- **Unpaid Tracking**: Displays counts and total debt for unpaid bookings, with UI highlighting and filtering options.
- **Administrator Analytics**: Tracks administrator effectiveness in selling subscriptions using ACTUAL sales data from the `/storages/transactions` endpoint.
    - **Data Source**: Uses `/api/admin-analytics/sales` endpoint which aggregates from the `sales` table, filtering by `isSubscription=true`, positive costs, valid `masterId`, and non-zero amounts
    - **Key Distinction**: `staff_id` (service master), `created_user_id` (booking creator), `master_id` (administrator who sold the item/subscription). Analytics rely on actual sales data via `masterId` field.
    - **Amount Handling**: YClients represents sales as stock outflows (negative `amount`), system applies `Math.abs()` for all calculations
    - **Metrics Displayed**: 
        - Number of administrators with subscription sales
        - Total subscriptions sold (count)
        - Total revenue from subscription sales
        - Average check per subscription
    - **UI**: Modern DateRangeSelector component (same as products-sales page) with 6 presets + custom range option, 4 summary cards, simplified revenue-ranked table (Администратор, Филиал, Продано, Выручка, Средний чек), and "Загрузить с API" button with LoadProgressCard for manual data refresh
    - **Branch Display**: Each administrator row shows their branch/company name via staff.company_id field. Backend endpoint /api/staff enhanced to preserve company_id when aggregating staff from all 8 branches using Promise.allSettled with proper company-promise pairing
    - **API Loading**: Manual "Загрузить с API" button uses shared `useSalesLoader` hook to load sales from all branches via SSE with real-time progress tracking, automatically invalidating cache after completion
    - **Query Key Structure**: Uses array format `['/api/admin-analytics/sales', startDateStr, endDateStr]` to enable proper cache invalidation after SSE import
    - **Removed Features**: Legacy booking-based analytics (Potential, Conversion, Unique abonements)
- **Date Range Analysis**: Flexible date range selection with presets and a custom calendar, automatically recalculating all statistics. Phone numbers are masked for privacy.
- **Sales Tracking (Products & Subscriptions)**: Full-featured sales tracking using YClients `/storages/transactions` endpoint to track ACTUAL PURCHASES of products and subscriptions.
    - **Correct Endpoint**: `/storages/transactions/{companyId}` (note: "storages" plural, not "storage")
    - **Technical Details**: 
      - Pagination: 500 records/page (YClients API limit)
      - Rate limiting: 5 requests/second (200ms delay between pages)
      - Authentication: `Accept: application/vnd.yclients.v2+json` header required
      - Filtering: `type === 'Продажа товара'`, `cost > 0`, excludes MULTICARD products
      - Master ID extraction: API returns `sale.master = {id: number, title: string}` object, normalized to `masterId` field
      - Amount handling: YClients represents sales as stock outflows (negative `amount`), `Math.abs()` applied for all revenue/quantity calculations
    - **Data Model**: `sales` table stores transaction_id, company_id (nullable), date, product details (good_id, good_title, cost, amount), client info, administrator (master_id extracted from sale.master.id), payment type, loyalty IDs, and full JSON payload
    - **UI**: Dedicated `/products-sales` page with DateRangeSelector, company filter dropdown, administrator filter dropdown, manual "Загрузить с API" button, real-time SSE progress bar, and table view with statistics (total sales, revenue, subscriptions, products breakdown)
    - **Branch Filtering**: Company selector dropdown populated from `/api/companies` endpoint allows filtering by specific branch or viewing all sales. System persists company_id when loading sales data, enabling accurate branch-specific analysis.
    - **Multi-Branch Loading**: When "Все филиалы" (All branches) option selected, system loads sales from all 8 branches sequentially. SSE progress tracking includes currentCompany, companiesProcessed, companiesTotal fields to display real-time multi-branch progress (e.g., "Филиал: Петровка (1/8)"). Total loaded/total calculations aggregate across all companies. Backend iterates through all companies fetched from storage when company_id is not provided.
    - **Administrator Filter**: Select dropdown populated from `/api/staff` endpoint allows filtering by specific administrator or viewing all sales. Table includes "Администратор" column showing staff names via efficient Map-based lookup.
    - **Multi-Branch Staff Loading**: GET `/api/staff` endpoint loads staff from ALL 8 branches in parallel to ensure administrator names display for sales from any branch:
        - Fetches all companies from storage.getCompanies()
        - Calls getStaffByCompany(Number(company.id)) for each branch in parallel
        - Uses Promise.allSettled for graceful degradation (returns partial results if some companies fail)
        - Merges results and deduplicates by staff.id using Map
        - Returns unified staff list (~315 unique staff members) with metadata "X/Y companies succeeded"
        - Detailed per-company logging tracks success/failure rates
    - **Table Columns**: Displays Дата, Название товара, Администратор, Кол-во, Сумма, and Филиал (branch name via companyMap lookup, displays "—" for missing data).
    - **Loading Pattern**: Two-stage approach - instant DB view + manual API load with automatic pagination and SSE progress updates. For multi-branch loads, progress aggregates across all companies with detailed per-branch tracking.
    - **Error Handling**: Robust SSE error propagation with toast notifications, multi-branch staff loading with Promise.allSettled for resilience, graceful fallback to "—" for missing administrator data
    - **Caching**: PostgreSQL storage with batch upserts (`onConflictDoUpdate`), same predicate-based cache invalidation as bookings, staff data cached for 5 minutes
    - **Navigation**: Accessible via sidebar item "Продажи" with ShoppingBag icon
    - **Previously Tested**: Incorrect endpoints `/sale`, `/storage_sale`, `/transactions` (singular) returned 404 or incompatible data
- **Multi-Branch Company Management**: System tracks all 8 clinic branches across Russia with complete branch information stored in PostgreSQL.
    - **Database Schema**: `companies` table with id (integer, PK), title, public_title, short_title, city, address, phone, updated_at
    - **Short Names**: Concise branch names extracted from full titles for UI display (e.g., "Петровка" instead of "Миссис Лазер (Петровка) метро Трубная")
        - **Extraction Logic**: `extractShortTitle()` function extracts text from parentheses, removes "м." and "метро " prefixes, falls back to brand prefix removal
        - **Display**: All UI components use `shortTitle || publicTitle || title` fallback pattern for consistent display
        - **Examples**: Петровка, Сайкина, Пл.Восстания, Горьковская, Казань, Уфа, Тверь, Ростокино
    - **Branches**: 8 locations - Moscow (Петровка, Сайкина, Ростокино), St. Petersburg (Пл.Восстания, Горьковская), Казань, Уфа, Тверь
    - **YClients Integration**: Uses `/api/v1/company/{companyId}` endpoint to fetch branch details (name, city, address, phone)
    - **API Endpoints**: 
        - GET `/api/companies` - Returns list of all branches from database with metadata count
        - POST `/api/companies/sync` - Syncs all 8 branches from YClients API to database with per-branch error handling, generates short_title
    - **Storage Layer**: IStorage methods: `getCompanies()`, `getCompanyById(id)`, `upsertCompany(data)` using Drizzle `onConflictDoUpdate`
    - **Error Handling**: Per-company try/catch in sync operation with aggregate success/failure reporting
    - **Company IDs**: 387989, 430265, 231157, 341734, 291422, 524700, 524702, 1343763

## External Dependencies
- **YClients REST API**: For booking, staff, and service data.
- **PostgreSQL (Neon)**: Cloud-hosted database.
- **Drizzle ORM**: TypeScript ORM for PostgreSQL.
- **TanStack Query**: Frontend data fetching and caching.
- **date-fns**: Date manipulation.
- **Tailwind CSS**: Utility-first CSS framework.
- **Shadcn UI**: UI component library.