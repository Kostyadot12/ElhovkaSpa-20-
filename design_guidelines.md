# YClients AI Dashboard - Design Guidelines (2025-2026)

## Design Approach

**Selected Approach:** Reference-Based (Modern AI Products)
**Primary References:** Linear (minimalist data density), Vercel (dark theme sophistication), Perplexity (AI-forward aesthetic)
**Justification:** Dashboard requires clean data presentation with futuristic AI-product aesthetics. Dark theme with glassmorphism creates modern, focused environment for intensive data work.

**Core Principles:**
1. **AI-Forward Minimalism:** Clean, spacious layouts with intelligent visual hierarchy
2. **Depth Through Transparency:** Glassmorphism creates layered, sophisticated interface
3. **Subtle Energy:** Gradient accents and glow effects suggest AI-powered capabilities
4. **Effortless Readability:** High-contrast text on dark backgrounds with generous spacing

---

## Typography System

**Font Families:**
- Primary: Inter (UI, headings, body)
- Monospace: JetBrains Mono (IDs, timestamps, code-like elements)

**Typography Scale:**
- Page Titles: text-3xl, font-bold
- Section Headers: text-xl, font-semibold  
- Subsection Headers: text-lg, font-medium
- Body Text: text-base, font-normal
- Small Text: text-sm
- Micro Text: text-xs

---

## Layout System

**Spacing Primitives:** Tailwind units 2, 4, 6, 8, 12, 16, 20, 24

**Common Patterns:**
- Component padding: p-6, p-8
- Card spacing: p-6 internally
- Section gaps: gap-6, gap-8
- Generous margins: mb-8, mt-12
- Table cells: px-6 py-4

**Dashboard Structure:**
```
├── Sidebar (w-64, glassmorphism, fixed)
├── Main Area (ml-64)
│   ├── Top Bar (h-16, backdrop-blur)
│   └── Content (p-8, max-w-7xl)
```

---

## Component Library

### Navigation

**Sidebar:**
- Glassmorphism background with subtle border
- Navigation items: px-4 py-2, rounded-lg
- Active state: gradient background with glow effect
- Icons with 20px size, paired with labels
- Subtle dividers between sections (1px opacity-10)

**Top Bar:**
- Backdrop blur effect, border-bottom
- Breadcrumbs with gradient separators
- Search: Glassmorphism input with glow on focus
- Icon buttons: h-10 w-10, rounded-lg with hover glow

### Data Display

**Booking Table:**
- Transparent background with subtle borders
- Header: Uppercase text-xs, tracking-wider, gradient underline
- Rows: Hover state with glassmorphism effect
- Cell padding: px-6 py-4
- Alternating subtle transparency for scannability

**Booking Cards:**
- Glassmorphism: backdrop-blur-xl with gradient borders
- Rounded: rounded-2xl
- Padding: p-6
- Hover: Lift effect (shadow + translate-y)
- Gradient accent on left border for status
- Structure: Header with badge → Meta grid → Details → Actions

**Status Badges:**
- Glassmorphism pills: rounded-full, px-3 py-1
- Gradient backgrounds with appropriate opacity
- Text: text-xs, font-semibold, uppercase
- Subtle glow effect matching status theme

### Input Components

**Form Fields:**
- Glassmorphism background
- Height: h-12, rounded-lg
- Border: Subtle gradient on focus
- Label: text-sm, font-medium, mb-2
- Floating placeholder animation

**Buttons:**
- Primary: Gradient background, font-semibold, h-12, px-6, rounded-lg
- Secondary: Glassmorphism with gradient border
- Ghost: Transparent with hover glassmorphism
- Icon-only: h-10 w-10, rounded-lg
- All buttons include subtle glow on hover

**Dropdowns:**
- Glassmorphism menu with backdrop-blur
- Rounded: rounded-xl, shadow-2xl
- Options: px-4 py-3 with gradient hover
- Smooth height transitions

### Feedback & States

**Statistics Cards:**
- Grid: grid-cols-4 gap-6
- Glassmorphism cards with gradient accents
- Icon in gradient circle (h-14 w-14)
- Metric: text-4xl, font-bold, gradient text
- Trend indicator with animated arrows

**Loading States:**
- Shimmer effect across skeleton screens
- Gradient spinner for inline loading (24px)
- Progress bars: Gradient fill, rounded-full, h-1

**Modals:**
- Backdrop: Dark overlay with blur
- Modal: Glassmorphism, max-w-2xl, rounded-2xl, p-8
- Header with gradient text
- Smooth scale-in animation (200ms)

**Toast Notifications:**
- Glassmorphism with gradient left border
- Position: top-right, max-w-sm
- Slide-in from right (300ms)
- Auto-dismiss with progress indicator

**Empty States:**
- Centered gradient icon (120px)
- Text: text-xl, gradient heading
- Description: text-base, max-w-md
- CTA with gradient button

---

## Visual Effects

**Glassmorphism Pattern:**
- Background: Semi-transparent with blur (backdrop-blur-xl)
- Border: 1px gradient with low opacity
- Shadow: Subtle depth (shadow-xl)
- Applied to: Cards, modals, sidebar, inputs, dropdowns

**Gradient Accents:**
- Primary gradient: Purple-blue diagonal
- Use on: Active states, borders, CTAs, status indicators
- Text gradients: For emphasis on metrics, headings
- Glow effects: Subtle box-shadow with gradient colors

**Depth & Layering:**
- Cards float above background
- Hover states lift elements (translate-y-1)
- Shadows intensify on interaction
- Overlays use multiple blur layers

---

## Animation Guidelines

**Purposeful Motion (More than standard dashboards):**
- Page transitions: Subtle fade (200ms)
- Modal/dropdown: Scale + fade (250ms, ease-out)
- Card hover: Lift + glow (200ms)
- Button interactions: Scale (150ms)
- Loading: Smooth spinner + shimmer effects
- Gradient animations: Slow ambient shifts
- Tab switches: Slide content (300ms)
- Toast: Slide + fade (300ms)

**Micro-interactions:**
- Input focus: Border gradient animation
- Checkbox: Checkmark draw animation
- Toggle: Smooth slide transition
- Badge pulse: Subtle breathing for pending states

---

## Images & Assets

**No Hero Images** - Dashboard application focused on data.

**Avatar System:**
- Circular avatars: 32px or 40px
- Gradient backgrounds for initials
- Subtle border with gradient
- Use in: Table rows, cards, user menus

**Icon Library:**
- Heroicons via CDN
- Consistent 20px sizing in UI
- 24px for emphasized actions
- Gradient overlays for special states

**Illustrations:**
- Minimal line-art for empty states
- Gradient accents on key elements
- Centered placement with ambient glow

---

## Responsive Behavior

- Desktop (1280px+): Full sidebar, table view
- Tablet (768-1279px): Collapsible sidebar, card grid
- Mobile (<768px): Bottom nav, stacked cards

**Accessibility:**
- High contrast text on dark backgrounds
- Focus indicators: Gradient outlines (2px)
- ARIA labels throughout
- Keyboard navigation fully supported
- Screen reader announcements for dynamic content