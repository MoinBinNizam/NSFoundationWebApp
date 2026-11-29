---
name: ns-foundation
description: >-
  Use this skill whenever creating or modifying frontend pages, UI/UX layouts,
  theme colors, buttons, delete or purge confirmation modals, bilingual (bn/en)
  translations, or backend financial, custody, migration, and RBAC endpoints in
  NSFoundationWebApp.
---

# NS Foundation — System Design, UI/UX & Engineering Skill

## When to Use This Skill
- **Load & follow this skill** before designing or editing any React page, component, modal, CSS rule, translation key, or Express/Mongoose domain module.
- **Skip this skill** for simple read-only codebase questions, git status checks, or non-code administrative queries.

### Authoritative Deeper References
- Requirements & Domain Scope: [docs/SRS.md](../../../docs/SRS.md)
- Cooperative Financial & Penalty Rules: [docs/BUSINESS-RULES.md](../../../docs/BUSINESS-RULES.md)
- REST API Endpoints & Contracts: [docs/API-DOCUMENTATION.md](../../../docs/API-DOCUMENTATION.md)
- Production Rollout & Recovery: [docs/Production Readiness & Rollout Plan.md](../../../docs/Production%20Readiness%20&%20Rollout%20Plan.md)

---

## 1. System Architecture & File Conventions

| Layer | Technology | Naming & Key Entry Files |
| :--- | :--- | :--- |
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS, `lucide-react`, React Router v7 | `PascalCase` pages/components (`frontend/src/pages/*Page.tsx`, `frontend/src/components/*.tsx`), `frontend/src/index.css` |
| **State & i18n** | `AuthContext`, `PreferencesContext`, `LogoContext`, `LocalizationLayer` | `frontend/src/context/`, `frontend/src/i18n/translations.ts` |
| **Backend** | Node.js, Express, TypeScript, Mongoose 8, MongoDB 8 | `*.routes.ts`, `*.controller.ts`, `*.service.ts`, `*.model.ts`; **always** use `.js` extensions on relative imports |
| **Testing & Docs** | Vitest, Supertest, Swagger UI (`/api/docs`) | `backend/src/tests/*.test.ts`, `docs/` |

---

## 2. Color Theory & Theme System

Defined in `frontend/src/index.css` and `frontend/tailwind.config.js`. Dark mode (`.dark` on `<html>`) is the default; Light mode is supported via `html:not(.dark)` overrides.

### Dark Mode Palette (Default)
| Token / Role | Hex / Value | Usage |
| :--- | :--- | :--- |
| `--bg-main` | `#0B0F19` | Primary app canvas background |
| `--bg-surface` | `#111827` | Sidebar, header, modal surface |
| `--bg-surface-elevated` | `#1F2937` | Table headers, elevated controls |
| `--bg-glass` | `rgba(17, 24, 39, 0.75)` | `.glass-card` with `backdrop-filter: blur(16px)` |
| `--bg-glass-border` | `rgba(255, 255, 255, 0.08)` | Subtle card/table/panel dividers |
| `--text-main` | `#F9FAFB` | Primary headings & body text |
| `--text-muted` | `#9CA3AF` | Labels, secondary descriptions |
| `--text-subtle` | `#6B7280` | Captions, footer, timestamps |

### Semantic Accent Colors
| Meaning | Variable / Hex | When to Use |
| :--- | :--- | :--- |
| **Primary / Info** | `--primary` (`#3B82F6` → `#2563EB`) | Primary CTAs, active nav highlights, focus rings (`#60A5FA`), informational notices |
| **Success / Active / Sync** | `--accent-emerald` (`#10B981`) | Active badges (`.badge-active`), positive balances, completed syncs, installed PWA |
| **Warning / Cash-Out / Hold** | `--accent-amber` (`#F59E0B`) | Pending/partial states (`.badge-inactive`), cash-out actions, module deactivation |
| **Danger / Error / Delete** | `--accent-rose` (`#EF4444`) | Destructive delete/purge actions (`.btn-danger`), dropped badges (`.badge-dropped`), negative balances, validation errors |
| **Governance / Role** | `--accent-indigo` (`#6366F1`) | Role badges (`.badge-role`), executive/board indicators, sequence guidelines |

> **Rule:** Never use red (`rose`/`#EF4444`) for ordinary informational hints or normal cash-out forms—reserve red strictly for destructive actions, negative variances, and real validation errors.

### Light Mode (`html:not(.dark)`)
- `--bg-main`: `#f1f5f9`, `--bg-surface`: `#ffffff`, `--bg-surface-elevated`: `#e2e8f0`
- `--text-main`: `#0f172a`, `--text-muted`: `#334155`, `--text-subtle`: `#475569`
- Always prefer CSS variables or standard Tailwind classes handled by `index.css` (`.glass-card`, `.form-input`, `.text-white`, `.text-gray-300`, `.text-gray-400`) so Light Mode contrast remains crisp automatically.

---

## 3. Typography & Bilingual Localization (`bn` / `en`)

- **Default Language**: Bangla (`bn`), switchable live via Header toggle.
- **Bangla Fonts (`data-bangla-font`)**: `Hind Siliguri` (default), `Noto Sans Bengali`, `SolaimanLipi`, `Kalpurush`, `Tiro Bangla`, `Anek Bangla`.
- **English Fonts (`data-english-font`)**: `Plus Jakarta Sans` (default), `Inter`, `Outfit`, `Roboto`, `Poppins`, `Lora`.
- **Monospace (`--font-mono`)**: `JetBrains Mono` for IDs (`MEM-001`, `RCP-...`, `PRJ-...`), timestamps, and tabular financial figures.
- **Dynamic Font Scale (`data-font-size`)**: `small` (`14px`), `medium` (`16px`), `large` (`18px`), `xlarge` (`20px`).
- **i18n Rules**:
  1. Wrap all UI text, placeholders, `title`, and `aria-label` values with `t('...')` from `usePreferences()`.
  2. Add new keys to `bangla` in `frontend/src/i18n/translations.ts` (never duplicate an existing key—TypeScript `TS1117` will fail the build).
  3. Add `data-localization-skip` on elements containing proper names, brand credits, or language-switcher labels that must not be auto-translated by `LocalizationLayer`.
  4. Always display Taka with `৳` (e.g., `৳ 12,500`), never raw `BDT`.

---

## 4. Layout, Alerts & Responsive Design

Defined in `frontend/src/components/Layout.tsx` and `frontend/src/index.css`:

1. **Application Shell**:
   - **Sidebar (`aside`)**: `270px` fixed/sticky on `lg+` (`>=1024px`), slide-over drawer on mobile with backdrop blur (`z-50`). Contains BrandLogo, society name, RBAC-filtered `navItems`, and bottom User Card + Sign Out.
   - **Top Header (`header`)**: Sticky `h-16`, `backdrop-blur-md`, contains Mobile Hamburger (`lg:hidden`), `Modules / <Current Module>` truncated breadcrumb, and right-aligned action cluster (`Install App`, `বাংলা/EN` switcher, `Sun/Moon` theme toggle, and `System Operational` badge on `md+`).
   - **Main Content (`main`)**: `flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto`.
2. **Status Alerts & Print**:
   - Inline feedback banners use `.alert.alert-success` (`notice`) and `.alert.alert-error` (`error`).
   - Printable vouchers/receipts use `.receipt-print` and `.receipt-signatures` (`@page { size: A4 portrait; margin: 10mm; }`).
3. **Mobile-First Rules (`@media (max-width: 639px)`)**:
   - Minimum touch target height: `44px` for `.btn` and `.form-input`/`.form-select`; `38px` for `.btn-sm`.
   - Inputs use `font-size: 16px` on mobile to prevent iOS Safari auto-zoom.
   - Header buttons must never wrap or overflow off-screen (`shrink-0`, compact widths on mobile).
   - **Global Summary Card Data Standard**: All module summary/KPI card figures must use `.summary-card-value` (`frontend/src/index.css`) inside `min-w-0 overflow-hidden` cards so data font sizes (`17px` mobile → `18px` `sm` → `19px` `lg` → `20px` `xl`, `font-weight: 800`, `tabular-nums`, `overflow-wrap: anywhere`) stay uniform across every module and never overflow on laptop screens.
   - **Global Floating-Point Currency Standard**: All monetary amounts (including summary cards, tables, modals, and totals) must use `formatMoney()` (`money` alias) from `frontend/src/utils/formatters.ts` (`minimumFractionDigits: 2, maximumFractionDigits: 2`, `৳` prefix) so fractional numbers are always displayed accurately.
   - **Ideal List Table & Scroll Standard (Modeled on `Dues Schedule & Member Obligation`)**:
     - Every list/directory table must sit inside `.table-container` (with `.glass-card`) and use `.data-table` with an appropriate `min-w-[...]`.
     - Column headers (`<th>`) use `.data-table th` global padding (`14px 18px`), `white-space: normal`, `line-height: 1.35`, and `vertical-align: bottom` so multi-word column titles wrap cleanly onto multi-line headers instead of stretching columns with `whitespace-nowrap`.
     - Attach a `useRef<HTMLDivElement>(null)` to `.table-container` and place `<TableScrollControls containerRef={ref} />` right-aligned in the section header flex bar immediately above every essential wide table.

---

## 5. Button System & Badges

Use the shared component classes from `frontend/src/index.css`:

- `.btn`: Base flex button (`min-height: 40px`, `padding: 9px 16px`, `border-radius: 10px`, `font-weight: 600`, `0.875rem`).
- `.btn-primary`: Blue gradient (`#3B82F6` → `#2563EB`) with glow shadow and subtle `-1px` hover lift. Use for Save, Submit, Create, Confirm.
- `.btn-secondary`: Translucent surface (`rgba(255,255,255,0.06)` + subtle border). Use for Cancel, Close, Refresh, Preview/Dry Run, Filters.
- `.btn-danger`: Translucent rose (`rgba(239,68,68,0.15)`, `#F87171` text, solid `#EF4444` on hover). Use **only** for Delete, Purge, Void, Revoke.
- `.btn-sm`: Compact action button (`min-height: 34px`, `padding: 6px 12px`, `0.8rem`) for table rows and header controls.
- **Badges**: `.badge` pill + `.badge-active` (emerald), `.badge-inactive` (amber), `.badge-dropped` (rose), `.badge-role` (indigo).

---

## 6. Confirmation Alerts & Delete Safety Protocol

**Never perform a destructive action (Delete, Purge, Void, Exit Settlement Delete, Revoke Access) without explicit user confirmation.**

### Required Confirmation Modal Pattern
Follow the pattern established in `SettingsPage.tsx` (`deletePolicy`) and `MembersPage.tsx` (`deletingExit`):

```tsx
{itemToDelete && (
  <div className="modal-overlay">
    <div className="modal-content max-w-md">
      {/* Header */}
      <div className="p-5 border-b border-white/10 flex items-center justify-between">
        <div>
          <h3 className="font-bold text-white">{t('Delete Confirmation')}</h3>
          <p className="text-xs text-rose-300 font-mono mt-0.5">
            {itemToDelete.label}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setItemToDelete(null)}
          className="text-gray-400 hover:text-white p-1"
          aria-label={t('Close')}
        >
          <X size={19} />
        </button>
      </div>

      {/* Body */}
      <div className="p-5 space-y-4">
        <p className="text-sm text-gray-300 leading-relaxed">
          {t('Are you sure you want to delete this record? This action will be audit logged and cannot be undone.')}
        </p>

        {/* Actions (auto-stacks full-width on mobile via index.css) */}
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setItemToDelete(null)}
            disabled={deleting}
          >
            {t('Cancel')}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={handleConfirmDelete}
            disabled={deleting}
          >
            {deleting ? t('Deleting...') : t('Delete')}
          </button>
        </div>
      </div>
    </div>
  </div>
)}
```

### Checklist for Every Delete / Purge Flow
1. **Show exact target**: Display the item name, code, or voucher ID (`font-mono text-rose-300`).
2. **Explain impact**: State whether custody balances will be rebalanced, calculations affected, or if it is permanent.
3. **Lock during request**: Disable both `Cancel` and `Delete` buttons while the API call is in flight (`disabled={deleting}`).
4. **Show feedback alert**: Display `.alert.alert-success` (`notice`) or `.alert.alert-error` (`error`) after completion, and refresh the affected list/balances.
5. **Backend protection**: Block deletion if dependent financial records exist (e.g., cannot purge members while payments exist), and always write an `AuditLog` entry.

---

## 7. Input Security, Validation & Injection Protection (All Modules)

Apply these rules across every frontend form and backend endpoint:
1. **Frontend Form Validation**: Validate required fields, numeric bounds (`Number.isFinite`, `> 0` / `0–100%`), allowed enums, and file size/MIME type before submitting; show inline `.alert.alert-error` messages.
2. **Backend Sanitization & Injection Prevention**:
   - All requests pass through `sanitizeRequest` (`backend/src/middlewares/sanitize.ts`), which strips control characters/HTML tags and rejects MongoDB operator keys (`$` / `.`).
   - Use parameterized Mongoose queries only—never `$where` or raw string interpolation.
   - Validate `Types.ObjectId.isValid(id)` before querying by ID so invalid IDs return HTTP `400` instead of a Mongoose `CastError`.
3. **Strict Domain Validation**: Re-verify amounts, percentages, enum channels (`BKASH`, `NAGAD`, `BANK`, `CASH`), and RBAC ownership on the server.

---

## 8. Running & Verification Checklist

```bash
# 1. Start MongoDB (Windows service script)
npm run start:db

# 2. Run Backend API (port 5000) & Background Worker
npm run dev:backend

# 3. Run Frontend Vite Dev Server (port 5173, proxies /api -> localhost:5000)
npm run dev:frontend
```

### Definition of Done (Run After Edits)
1. `npm run typecheck --prefix backend` exits `0`.
2. `npm test --prefix backend` passes for affected suites.
3. `npm run build --prefix frontend` (`tsc -b && vite build`) exits `0` (catches missing imports and duplicate keys in `translations.ts`).
4. Verify both Dark & Light modes and `bn` & `en` translations for any UI change.
