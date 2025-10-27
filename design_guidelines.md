# YClients Booking Dashboard - Design Guidelines

## Design Approach

**Selected Approach:** Design System-Based with Material Design principles
**Justification:** This is a data-intensive dashboard application requiring efficient information display, clear visual hierarchy, and established interaction patterns. Material Design provides excellent frameworks for tables, cards, and data visualization while maintaining accessibility and usability.

**Reference Inspiration:** Modern SaaS dashboards (Linear, Notion, Asana) for their clean data presentation and efficient workflows combined with Material Design's robust component library.

## Core Design Principles

1. **Information Clarity:** Prioritize readability and scannability of booking data
2. **Efficient Navigation:** Quick access to key features and booking statuses
3. **Visual Hierarchy:** Clear distinction between primary actions, data, and metadata
4. **Responsive Data Display:** Seamless experience across desktop and tablet viewports

---

## Typography System

### Font Families
- **Primary:** Inter (headings, UI elements, data tables)
- **Monospace:** JetBrains Mono (booking IDs, timestamps, reference numbers)

### Typography Scale
- **Page Titles:** text-3xl, font-semibold (Dashboard views)
- **Section Headers:** text-xl, font-semibold (Card headers, table sections)
- **Subsection Headers:** text-lg, font-medium (Filter groups, form labels)
- **Body Text:** text-base, font-normal (Table data, descriptions)
- **Small Text:** text-sm, font-normal (Metadata, timestamps, helper text)
- **Micro Text:** text-xs, font-normal (Status indicators, badges)

---

## Layout System

### Spacing Primitives
**Tailwind units:** 2, 4, 6, 8, 12, 16, 20, 24

**Common Applications:**
- Component padding: p-4, p-6
- Card spacing: p-6, p-8
- Section gaps: gap-6, gap-8
- Margins: mb-6, mt-8, mx-4
- Table cell padding: px-6 py-4
- Form field spacing: space-y-4

### Grid System
- **Dashboard Container:** max-w-7xl mx-auto px-6
- **Two-Column Layout:** grid grid-cols-12 gap-6
  - Sidebar: col-span-3 (filters, navigation)
  - Main Content: col-span-9 (data tables, cards)
- **Card Grids:** grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6

### Page Structure
```
├── Navigation Sidebar (fixed, w-64)
│   ├── Logo/Brand (p-6)
│   ├── Main Navigation (space-y-2, px-4)
│   └── User Profile Section (p-6, border-t)
├── Main Content Area (ml-64, min-h-screen)
│   ├── Top Bar (sticky top-0, px-8 py-4, border-b)
│   │   ├── Page Title
│   │   ├── Action Buttons
│   │   └── User Menu
│   └── Content Container (p-8, max-w-7xl)
│       ├── Filter Section (mb-6)
│       └── Data Display Area
```

---

## Component Library

### 1. Navigation Components

**Sidebar Navigation**
- Fixed width: w-64
- Full height with vertical scroll if needed
- Navigation items: px-4 py-2, rounded-lg, space-y-1
- Active state: font-semibold with distinct treatment
- Icon + label pattern throughout

**Top Bar**
- Height: h-16
- Breadcrumbs: text-sm with separators
- Quick actions: Icon buttons (h-10 w-10)
- Search bar: Prominent placement, max-w-md

### 2. Data Display Components

**Booking Table**
- Full-width with horizontal scroll on smaller screens
- Header: font-semibold, uppercase tracking-wider, text-xs
- Row height: min-h-16 for comfortable touch targets
- Alternating row pattern for scannability
- Hover states for interactive rows
- Cell padding: px-6 py-4
- Columns:
  - Booking ID (monospace, text-sm)
  - Client Name (text-base, font-medium)
  - Service (text-sm, truncate with tooltip)
  - Staff Member (text-sm with avatar)
  - Date/Time (text-sm, monospace)
  - Status (badge component)
  - Actions (icon buttons)

**Booking Card** (Alternative grid view)
- Rounded borders: rounded-xl
- Padding: p-6
- Shadow: shadow-sm with hover:shadow-md transition
- Structure:
  - Header: Client name + status badge
  - Meta row: Date, time, duration
  - Service details with pricing
  - Staff member with avatar
  - Footer: Action buttons

**Status Badges**
- Pill shape: rounded-full, px-3 py-1
- Text: text-xs, font-medium, uppercase tracking-wide
- Statuses:
  - Confirmed: Solid badge
  - Attended: Solid badge with checkmark icon
  - Cancelled: Outline badge
  - Pending: Soft badge
  - No-show: Outline badge with warning icon

### 3. Filter Components

**Filter Panel**
- Collapsible sidebar or top section
- Filter groups with clear labels
- Components:
  - Date Range Picker: Two input fields with calendar icon
  - Staff Dropdown: Searchable multi-select
  - Client Search: Input with search icon, autocomplete
  - Status Checkboxes: Vertical list with clear all option
  - Apply/Reset buttons: Primary + Ghost button pair

**Search Bar**
- Icon prefix (magnifying glass)
- Placeholder: "Search bookings, clients, or services..."
- Height: h-12
- Rounded: rounded-lg
- Clear button when populated

### 4. Form Components

**Input Fields**
- Height: h-12
- Padding: px-4
- Border radius: rounded-lg
- Label above: text-sm, font-medium, mb-2
- Helper text below: text-xs, mt-1

**Dropdowns/Selects**
- Match input field styling
- Chevron icon on right
- Dropdown menu: shadow-lg, rounded-lg, max-h-60 overflow-auto
- Options: px-4 py-2 with hover states

**Date Pickers**
- Input with calendar icon
- Modal calendar overlay
- Clear selection button
- Today shortcut button

**Buttons**
- Primary: h-10 or h-12, px-6, rounded-lg, font-medium
- Secondary: Same sizing, outline or ghost variant
- Icon-only: h-10 w-10, rounded-lg
- Destructive actions: Use semantic styling

### 5. Feedback Components

**Empty States**
- Centered layout with icon (96x96)
- Heading: text-xl, font-semibold
- Description: text-base, max-w-md
- Call-to-action button below

**Loading States**
- Skeleton screens for tables and cards
- Spinner for inline loading: 16px or 24px
- Progress bars for operations: h-1, rounded-full

**Toast Notifications**
- Position: Fixed top-right
- Width: max-w-sm
- Padding: p-4
- Shadow: shadow-lg
- Auto-dismiss or closeable
- Types: Success, Error, Warning, Info with appropriate icons

**Confirmation Modals**
- Overlay: Darkened backdrop
- Modal: max-w-md, rounded-xl, p-6
- Clear title, description, and action buttons
- Focus trap for accessibility

### 6. Data Visualization

**Statistics Cards** (Dashboard overview)
- Grid: grid-cols-1 md:grid-cols-2 lg:grid-cols-4
- Card structure:
  - Icon in accent circle (h-12 w-12)
  - Metric value: text-3xl, font-bold
  - Label: text-sm
  - Trend indicator: text-xs with icon

**Pagination**
- Compact design at table bottom
- Page numbers with previous/next
- Items per page selector
- Total count display

---

## Interaction Patterns

### Booking Management Flow
1. **List View:** Table/card toggle in top-right
2. **Quick Filters:** Common filters (Today, This Week, Confirmed) as chips
3. **Detail View:** Side panel or modal on row/card click
4. **Bulk Actions:** Checkbox column with action bar when selected

### Responsive Behavior
- **Desktop (1280px+):** Sidebar + full table view
- **Tablet (768-1279px):** Collapsible sidebar, card grid preferred over table
- **Mobile (<768px):** Hidden sidebar (hamburger menu), stacked cards only

### Accessibility
- ARIA labels on all interactive elements
- Keyboard navigation for tables and forms
- Focus indicators: 2px outline offset
- Sufficient contrast ratios throughout
- Screen reader announcements for dynamic updates

---

## Animation Guidelines

**Use Sparingly - Functional Only:**
- Page transitions: None (instant)
- Modal/dropdown appear: Simple fade-in (150ms)
- Hover states: Subtle scale or shadow (100ms)
- Loading states: Smooth spinner rotation
- Toast slide-in: From top-right (200ms)

**Avoid:**
- Decorative animations
- Parallax effects
- Scroll-triggered animations
- Elaborate transitions

---

## Images

**No hero images needed** - This is a dashboard application focused on data and functionality.

**Avatar Images:**
- Staff/client avatars: Circular, 32px or 40px diameter
- Fallback to initials in placeholder when no image
- Use throughout booking cards and table rows

**Empty State Illustrations:**
- Simple line-art style icons for empty booking lists
- Placement: Centered in content area when no data exists