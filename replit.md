# YClients Dashboard

## Overview
This full-stack JavaScript application integrates with the YClients API to display and analyze client booking data. Its core purpose is to provide a comprehensive dashboard for managing booking information, including payment analysis (subscriptions vs. cash) and administrator effectiveness tracking. The project prioritizes production readiness with robust caching, error handling, and a user-friendly interface. A key ambition is to offer deep insights into booking trends and staff performance, especially regarding subscription sales, despite YClients API limitations regarding subscription sales data.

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
- **Dual-Theme Design System**: 
  - **Light Mode (CloudCash Style)**: Warm cream background (#F5F3EE), white cards with soft shadows, blue primary (#3B82F6), orange accent for CTAs, large border-radius (16px), icons in colored circles.
  - **Dark Mode (AI-Forward Style)**: Deep space background, glassmorphism cards, purple-blue gradients, glow effects.
- **Typography**: Inter for UI, JetBrains Mono for code/numbers.
- **Responsiveness**: Adaptive grid.
- **Statistics Cards**: Large bold numbers (text-3xl), icons in rounded colored backgrounds, progress bars for conversion metrics.
- **Key Features**: Sidebar navigation with theme toggle, dashboard statistics cards, flexible date range selector (with Russian locale and presets), intelligent loading indicators, booking list (table/card view), detailed booking modals, skeleton screens, status badges, and payment analysis UI differentiating subscription and cash bookings.
- **Date Range Selection**: Dual-panel interface with six quick presets and a dual-month calendar for custom ranges, with buffered selection.

### Technical Implementations
- **Frontend**: React, TypeScript, Tailwind CSS, Shadcn UI, Wouter (routing), TanStack Query (state/caching), date-fns.
- **Backend**: Express.js, Node.js, PostgreSQL (Neon), Drizzle ORM.
- **YClients API Integration**: Marketplace integration model with server-side Partner Token. Each user provides their YClients login/password during onboarding. System auto-authenticates and stores encrypted `user_token` per user. API authorization format: `Bearer {partner_token}, User {user_token}`. Monetary values are in RUBLES.
- **Multi-Tenant Architecture**: 
  - **Server-side Partner Token**: Stored as `YCLIENTS_PARTNER_TOKEN` secret (not user-provided)
  - **Per-user credentials**: `userYclientsCredentials` table stores encrypted login, password, and user_token per tenant
  - **Tenant isolation**: `attachYClientsService` middleware injects per-user YClientsService into requests
  - **getUserService(req)**: Helper function returns user-specific service or throws error if missing
  - **Default user**: Legacy data migrated to `default-user-00000000-0000-0000-0000-000000000001` using singleton service
  - **Onboarding flow**: Users enter only YClients login/password; system auto-obtains user_token via API
- **Data Loading**: Two-stage approach: instant viewing from cache/DB and manual, on-demand loading from API via a "Загрузить с API" button. Backend manages automatic pagination (300 records/page with a 500ms delay). Real-time progress updates via Server-Sent Events (SSE) with buffered parser. Caching uses predicate-based invalidation, data upserted into DB accounting for Moscow Time (UTC+3) offset and batch upserts. **Branch-specific loading**: When a specific branch is selected in the company selector, the "Загрузить с API" button loads data only for that branch using the `/records/{companyId}` endpoint. The `normalizeBookingRecord` method enforces strict data isolation by always overriding the `companyId` field with the target company ID, ensuring no cross-contamination between branches.
- **Reusable SSE Infrastructure**: Shared `useSalesLoader` hook encapsulates SSE logic for loading sales data, paired with `LoadProgressCard` component for consistent UI.
- **Caching**: Multi-level strategy: past data from DB with infinite TTL, current day data updated every 10 minutes. Loaded bookings saved to DB, deleted records filtered. Graceful fallback to DB if API is unavailable.
- **Rate Limiting**: Backend rate limiting (30 req/min general, 10 req/min heavy) with `trust proxy` enabled.
- **Error Handling**: Robust processing with graceful degradation.
- **Database**: PostgreSQL (Neon) with Drizzle ORM for `onConflictDoUpdate` batch upserts.

### Feature Specifications
- **Booking Statuses**: Supports YClients' `waiting`, `attended`, `no-show`, and `confirmed` statuses; past `waiting` records converted to `no-show`.
- **Payment Types**: Categorizes bookings as `cash`, `subscription`, `mixed`, or `unpaid`. Revenue calculations exclude `unpaid`.
- **Unpaid Tracking**: Displays counts and total debt for unpaid bookings with UI highlighting and filtering.
- **Administrator Analytics**: Tracks administrator effectiveness in selling subscriptions using actual sales data from the `/storages/transactions` endpoint. Relies on `masterId` field for sales attribution. Displays number of administrators with subscription sales, total subscriptions sold, total revenue from subscription sales, and average check per subscription. Features a DateRangeSelector, summary cards, and a revenue-ranked table. Supports multi-branch staff loading.
- **Date Range Analysis**: Flexible date range selection with presets and custom calendar; phone numbers masked for privacy.
- **Dashboard Branch Filtering**: Company selector allows filtering bookings by specific branch or viewing all branches. All dashboard statistics automatically recalculate. When loading data from API, the system respects the selected branch: selecting a specific branch loads data only for that branch via `/records/{branchId}`, while "Все филиалы" triggers sequential multi-branch loading across all 8 branches. Data isolation is enforced at the normalization level to prevent cross-branch contamination.
- **Multi-Branch Sequential Loading**: When "Все филиалы" is selected, the system loads data sequentially from all 8 branches using `/api/bookings/load-range-all-branches` endpoint. Features include: 1.5s delays between branches for rate limit compliance, exponential backoff retry logic (3 attempts with 2s base delay doubling on each retry), real-time SSE progress updates showing current branch and overall progress, and graceful handling of partial failures. Progress UI displays branch-aware information (e.g., "Петровка (4/8)"). Goods transactions with null `transaction_id` are filtered out before database insertion to maintain data integrity.
- **Sales Tracking (Products & Subscriptions)**: Tracks actual purchases of products and subscriptions using YClients `/storages/transactions` endpoint. Handles pagination (500 records/page), rate limiting, and specific filtering (e.g., `type === 'Продажа товара'`, `cost > 0`, excludes MULTICARD products). Stores data in a `sales` table, extracting administrator (`masterId`) and product details. Provides a dedicated `/products-sales` page with DateRangeSelector, company filter, administrator filter, manual "Загрузить с API" button with SSE progress, and table view with statistics. Supports multi-branch loading with detailed progress tracking.
- **Multi-Branch Company Management**: System tracks 8 clinic branches with information stored in PostgreSQL. Database schema includes `id`, `title`, `public_title`, `short_title`, `city`, `address`, `phone`, `timezone_offset`. `short_title` is extracted for UI display. Provides API endpoints for listing (`/api/companies`) and syncing (`/api/companies/sync`) branches from YClients API.
- **Multi-Timezone Support**: Branches operate in different timezones. `timezone_offset` field in companies table stores UTC offset (default 3 = Moscow/SPb/Kazan/Tver, 5 = Ufa). When updating booking status via YClients API, the system converts Unix timestamps to local datetime strings using the branch-specific timezone offset.
- **Confirmation Tracking**: Dedicated `/confirmations` page helps operators track which clients have confirmed their appointments. Features color-coded booking cards (yellow=waiting, green=confirmed/attended, red=no-show), DateRangeSelector defaulting to today, statistics cards showing total/waiting/confirmed/no-show counts and confirmation rate. Click on any card opens BookingDetailDialog with full details. Cards sorted by status priority (waiting first) then by datetime. Includes branch filter selector and manual "Загрузить с API" button for loading data from all branches or selected branch with SSE progress indicator.
- **Booking Status Management**: BookingDetailDialog includes action buttons for operators: "Подтвердил" (set status to confirmed, attendance=2), "Не придёт" (set status to no-show, attendance=-1), and "Перенести" (reschedule to new date/time). Uses PUT `/api/bookings/:id/status` and PUT `/api/bookings/:id/reschedule` endpoints which update YClients API directly and sync changes to local database.
- **Client Management (NEW)**: Dedicated `/clients` page for viewing and managing client database. Features include:
  - **Client Entity**: Local `clients` table with `phone_normalized` (unique, +7XXXXXXXXXX format), `phone_raw`, `yclients_client_id`, `name`, `email`, and cached statistics (`total_bookings`, `attended_bookings`, `no_show_bookings`, `confirmed_bookings`, `cancelled_bookings`).
  - **Phone Normalization**: `normalizePhone()` function converts various Russian phone formats (8XXXXXXXXXX, XXXXXXXXXX, +7XXXXXXXXXX) to unified +7XXXXXXXXXX format.
  - **Automatic Client Creation**: When bookings are loaded from API, clients are automatically created/updated based on phone number. Each booking gets linked to its client via `local_client_id` FK.
  - **Migration Tool**: Button "Миграция из записей" populates clients table from existing bookings data.
  - **Client Statistics**: Each client shows total bookings, attended count, no-show count, and date of first/last visit.
  - **Client Detail Dialog**: Click on client shows booking history with status badges.
  - **Search**: Filter clients by name or phone number.
  - **API Endpoints**: `/api/clients` (list with search/pagination), `/api/clients/:id` (detail with bookings), `/api/clients/migrate` (populate from bookings).

## External Dependencies
- **YClients REST API**: For booking, staff, service, and transaction data.
- **PostgreSQL (Neon)**: Cloud-hosted relational database.
- **Drizzle ORM**: TypeScript ORM for PostgreSQL.
- **TanStack Query**: Frontend data fetching, caching, and state management.
- **date-fns**: JavaScript date utility library.
- **Tailwind CSS**: Utility-first CSS framework.
- **Shadcn UI**: Reusable UI component library.