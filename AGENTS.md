# AGENTS.md — NS Foundation Cooperative Society Web App

This file defines mandatory project-wide rules for AI agents and developers working in `NSFoundationWebApp`.

---

## 1. Rule & Skill Activation (When to Read)
- **`AGENTS.md` (Always-On)**: Automatically loaded for every task in this repository. Follow these constraints unconditionally.
- **Workspace Skill (`.agents/skills/ns-foundation/SKILL.md`) — On-Demand**:
  - **MUST read before starting** any task that creates or edits:
    - Frontend pages, components, Tailwind/CSS styles, or responsive layouts
    - Delete, void, purge, or deactivation flows (confirmation modals)
    - Bilingual translations (`frontend/src/i18n/translations.ts`)
    - Backend routes, controllers, services, Mongoose models, or RBAC/financial logic
  - **May skip** for simple read-only questions, Git status checks, or unrelated documentation edits.

---

## 2. Tech Stack & Repository Structure
- **100% TypeScript / JavaScript** (no Python runtime required in app execution):
  - **Frontend (`frontend/`)**: React 18, TypeScript, Vite, Tailwind CSS, `lucide-react`, React Router v7.
  - **Backend (`backend/`)**: Node.js 20+, Express, TypeScript (`tsx` in dev, `tsc` for prod), Mongoose 8, MongoDB 8, Vitest + Supertest.
  - **Root (`package.json`)**: `npm run start:db`, `npm run dev:backend`, `npm run dev:frontend`.

---

## 3. Environment, Safety & Git Boundaries
1. **Secrets & Environment Files**:
   - Never commit `.env`, `backend/.env`, `.env.production`, credentials, or JWT secrets.
   - Local backend requires `backend/.env` (`NODE_ENV`, `PORT`, `MONGODB_URI`, `CORS_ORIGIN`, `JWT_SECRET`, `JWT_EXPIRES_IN`).
   - Production (`NODE_ENV=production`) requires `JWT_SECRET` >= 32 chars and an `https://` `CORS_ORIGIN`.
2. **Database & Test Safety**:
   - Start MongoDB (`npm run start:db`) before running the backend or Vitest suite.
   - Never point `MONGODB_URI` or `MONGODB_TEST_URI` at a live production database when running tests or seed/reset scripts.
3. **Git Hygiene**:
   - Never commit `.mongodb-data/`, `node_modules/`, `dist/`, or uploaded files in `storage/receipts/`.
   - Use Conventional Commits (`feat(scope): ...`, `fix(scope): ...`, `docs(scope): ...`, `chore(scope): ...`).

---

## 4. Core Engineering & Security Rules
1. **Financial Integrity (Non-Negotiable)**:
   - Never silently edit or physically delete posted financial source records (`Payment`, `PaymentAllocation`, `CustodyMovement`, `Expense`, `AuditLog`).
   - Corrections must use **voiding, reversals, compensating entries, or scoped atomic purges** (with custody balance rebalancing and `AuditLog` entries).
   - Custody balance conservation must always hold: cached balances must equal the sum of `CustodyMovement` inflows minus outflows.
2. **Backend TypeScript / Architecture Conventions**:
   - Use `.js` extensions on all relative imports inside `backend/src/` (ESM module resolution).
   - Keep routes/controllers thin (`req`/`res` validation & HTTP status) and place business logic in `backend/src/services/`.
3. **Server-Side Authorization**:
   - Client-side `canAccess(module, action)` hides navigation/buttons for UX only; every API route must enforce authentication (`JWT`), role/designation RBAC, and anti-IDOR ownership checks on the server.
4. **Input Validation, Sanitization & Injection Protection (All Modules)**:
   - **Mandatory Across All Modules**: Every form on the frontend and every route/service on the backend must enforce strict input validation and sanitization.
   - **NoSQL / SQL Injection Protection**: Keep `sanitizeRequest` middleware active on all routes to reject MongoDB operator keys (`$` / `.` injection) and strip control chars/HTML tags. Never construct raw string queries or `$where` expressions; always use parameterized Mongoose queries and validate `Types.ObjectId.isValid(id)` before DB lookups.
   - **Backend Validation**: Never trust client-side validation alone. Validate required fields, enum values, positive/bounded numeric amounts (`Number.isFinite`, `>= 0`, `<= max`), date formats, and MIME/size limits on uploads in controllers/services, returning clean `400`/`404`/`409` errors (never leak raw `CastError` or stack traces).
   - **Phone Normalization**: Store Bangladesh domestic numbers (`01XXXXXXXXX`) normalized as `+8801XXXXXXXXX`.
5. **Honest Reporting**:
   - Never fabricate test results, file paths, or financial figures. Always report exact command output and any failing checks.

---

## 5. UI/UX, Layout & Localization Rules
1. **Bilingual First (Bangla `bn` default + English `en`)**:
   - Wrap all user-facing UI strings in `t('...')` from `usePreferences()` and add Bangla translations in `frontend/src/i18n/translations.ts` (avoid duplicate keys—TS `TS1117` fails the build).
   - Never translate member names, account holder names, raw amounts, or IDs—protect static/brand/copyright blocks with `data-localization-skip`.
   - Format all monetary amounts (including summary cards, tables, and totals) using `formatMoney()` from `frontend/src/utils/formatters.ts` (`৳` prefix, 2 floating-point decimal places `minimumFractionDigits: 2, maximumFractionDigits: 2` — never leave raw `BDT` or truncate fractional amounts).
   - Use `.summary-card-value` (`frontend/src/index.css`) on all module summary card data figures, `.table-container` + `.data-table` with multi-line `th` headers, and `<TableScrollControls containerRef={...} />` right-aligned above essential wide data tables.
2. **Theme Support (Dark Default + Light Mode)**:
   - Default theme is Dark (`#0B0F19` background, `#111827` surface, glassmorphism `.glass-card`).
   - Use CSS variables and existing utility classes (`.glass-card`, `.btn-*`, `.form-input`, `.badge-*`, `.table-container`, `.data-table`) so Light Mode overrides in `frontend/src/index.css` work automatically.
3. **Mobile-First Responsiveness**:
   - Header (`h-16`) must never overflow on mobile (`360px+`): keep action buttons compact (`shrink-0`, icon-only on `<640px`).
   - Tables must be wrapped in `.table-container` for contained horizontal scroll.
   - Modals on `<640px` dock as bottom sheets (`align-items: flex-end`, `max-height: 92dvh`, full-width stacked action buttons).
4. **Delete & Destructive Action Confirmation Standard**:
   - **Never execute a delete, void, purge, or deactivation on a single click.**
   - **Preferred pattern**: Render a styled confirmation modal using `.modal-overlay` + `.modal-content max-w-md` displaying:
     - Clear action title (e.g., `t('Delete ...')`)
     - Target identifier/label in `font-mono text-rose-300`
     - Explicit consequence warning (what data/balances will be affected)
     - `Cancel` (`.btn btn-secondary`) and `Delete` (`.btn btn-danger`) buttons with disabled/loading state (`t('Deleting...')`).
   - Avoid adding new native `window.confirm()` or `window.alert()` calls; migrate existing ones toward the custom confirmation modal pattern.

---

## 6. Mandatory Post-Task Testing & Verification
**Every task MUST be thoroughly tested before reporting completion.** Never rely solely on static compilation—always verify runtime behavior:
1. **Build & Typecheck**:
   - **Backend Typecheck**: `npm run typecheck --prefix backend`
   - **Backend Build**: `npm run build --prefix backend`
   - **Frontend Build (includes `tsc -b`)**: `npm run build --prefix frontend`
2. **Automated Tests**:
   - **Backend Tests**: `npm test --prefix backend` (or targeted Vitest suite for the modified module).
3. **Runtime & UI/UX Verification (Mandatory for Every Feature/Bugfix)**:
   - Verify modified API endpoints return expected HTTP status codes and payloads.
   - Verify modified frontend pages/modals at runtime (click every new/edited button, open detail/confirmation modals, test search/filters, and check both Bangla `bn` and English `en` modes, Dark & Light themes, and mobile `<640px` + desktop layouts) so runtime errors (such as `Intl.DateTimeFormat` crashes or broken handlers) are caught before finishing.
4. **Git Commit & Push (Mandatory After Every Task)**:
   - After verification passes, stage the changed files (never `.env`, `.mongodb-data/`, `node_modules/`, `dist/`, or `storage/receipts/`), commit with a brief Conventional Commit message (`feat(scope): ...`, `fix(scope): ...`), and push to the remote branch. Report the commit hash and brief commit message in the final summary.

---

## 7. Pre-Production Module-by-Module Audit Rule
Before any production deployment, every module and sub-section (from Dashboard through Final Distribution, including Governing Body & Exit Settlements) must pass all 5 pillars:
1. **Input Validation & Security**: Client-side + server-side validation on all forms/endpoints, `Types.ObjectId.isValid` checks, `sanitizeRequest` active, numeric bounds (`> 0` / `>= 0` / `0–100%`), and enum checks.
2. **Design Structure & Responsiveness**: Uses `.glass-card`, `.btn-*`, `.form-input`, `.table-container`, and mobile `<640px` bottom-sheet modal rules without horizontal overflow.
3. **Bilingual Localization**: All UI strings wrapped in `t('...')` with Bangla translations in `frontend/src/i18n/translations.ts` (zero `TS1117` duplicates) and `৳` currency formatting.
4. **Theme Parity**: Verified in both Dark (`#0B0F19`) and Light (`html:not(.dark)`) modes with readable contrast.
5. **Destructive Action Safety**: Delete/void/purge flows require explicit confirmation (never single-click).
