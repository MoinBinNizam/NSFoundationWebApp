# NS Foundation — Cooperative Society Management System

[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.x-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-8.0%20%2F%20Mongoose-47A248?logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.x-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Vitest](https://img.shields.io/badge/Tested_with-Vitest-6E9F18?logo=vitest&logoColor=white)](https://vitest.dev/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)
[![License: ISC](https://img.shields.io/badge/License-ISC-blue.svg)](package.json)

A production-ready, auditable full-stack cooperative-finance platform built with **MongoDB, Express, React 18, Node.js, and TypeScript** for managing members, share capital, monthly contributions, dual-accountant custody, joint & solo investments, project wallets, operating expenses, annual governance, final distributions, and bilingual (**Bangla / English**) financial reporting.

---

## 📑 Table of Contents

- [Overview & Core Design Principles](#-overview--core-design-principles)
- [Role-Based Access Control (RBAC) & Data Isolation](#-role-based-access-control-rbac--data-isolation)
- [Key Modules](#-key-modules)
- [Technology Stack](#%EF%B8%8F-technology-stack)
- [Repository Structure](#-repository-structure)
- [Prerequisites](#%EF%B8%8F-prerequisites)
- [Local Development Setup](#-local-development-setup)
- [Environment Variables](#-environment-variables)
- [Available Scripts](#-available-scripts)
- [Testing & Verification](#-testing--verification)
- [Docker & CI/CD](#-docker--cicd)
- [Security & Financial Integrity](#%EF%B8%8F-security--financial-integrity)
- [Documentation Index](#-documentation-index)
- [Troubleshooting](#-troubleshooting)
- [License & Author](#-license--author)

---

## ✨ Overview & Core Design Principles

NS Foundation is engineered around **immutable financial source records** and **strict custody balance conservation**:

- **📒 Append-Only Financial Ledger:** Posted `Payment`, `PaymentAllocation`, `CustodyMovement`, `Expense`, and `AuditLog` records are never silently edited or physically deleted. Corrections use audited **voids, reversals, or compensating entries**.
- **⚖️ Derived Custody Balances:** Every custody account balance equals `Total Inflows - Total Outflows` across `CustodyMovement` entries, verified by automated integrity checks.
- **🌐 Bilingual First (Bangla `bn` & English `en`):** Full UI localization (`frontend/src/i18n/translations.ts`), localized member names and designations, and consistent `৳` (`BDT`) currency formatting (`minimumFractionDigits: 2, maximumFractionDigits: 2`).
- **📱 Mobile-First Dark & Light UI:** Glassmorphic dark theme (`#0B0F19`) with Light Mode support, responsive `.table-container` tables, bottom-sheet modals on `<640px`, and uniform `<ModuleHeader />` + collapsible `<ModuleGuide />` across every module.

---

## 🔐 Role-Based Access Control (RBAC) & Data Isolation

Access is enforced **on the server** via JWT authentication, dynamic `ModulePermission` matrices (role-level and per-user `USER:<userId>` overrides), and anti-IDOR ownership scoping:

| Role | Scope & Authority |
| :--- | :--- |
| 👑 **Super Admin (`SUPER_ADMIN`)** | Unrestricted full access across all modules; manages system rules, staff/member role assignments, and dynamic role-wise & user-wise RBAC permissions. |
| 💼 **Primary Accountant (`ACCOUNTANT`, `PRIMARY`)** | Scoped strictly to Primary Accountant collections, custody balances, expenses, and solo/co-funded investments; verifies & approves member deposit slips into Primary custody; views society-wide member dues during collection. |
| 🧾 **Assistant Accountant (`ACCOUNTANT`, `ASSISTANT`)** | Scoped strictly to Assistant Accountant collections, custody balances, expenses, and funded investments; uploads & renders their own *Assistant Accountant Signature* on invoices. |
| 📈 **Investment Moderator (`INVESTMENT_MANAGER`)** | Full investment & project wallet lifecycle access (create, fund from any accountant custody or partner wallet, record installment/maturity returns, reinvest, liquidate) with view access to Dashboard & Reports. |
| 👤 **General Member (`MEMBER`)** | Strict self-service isolation (`req.user.memberId`): views personal share count, monthly & yearly ledgers, paid/due/penalty totals, downloadable PDF/image statements, official receipts, deposit slip submission (`Pending → Approved`), and Super-Admin-approved organization transparency metrics. |

---

## 🧩 Key Modules

### 👤 Member Self-Service & Reporting

- **My Member Account (`/member-portal`):** Self-service member dashboard with yearly/monthly breakdowns, deposit slip upload, approval queue tracking, and downloadable PDF statements & receipts.
- **Statements & Reports (`/documents`):** Year-scoped member statements, monthly matrices, and audit packs.

### 💰 Core Cooperative Finance

- **Dashboard & Reports (`/dashboard`):** Real-time financial command center, net worth, liquid custody, capital deployed, and exportable operational reports.
- **Member Management (`/members`):** Member roster, Governing Body Executive Roles & Structure, CSV import, dropped member exits, and audited refund settlements.
- **Shares & Annual Account (`/shares`):** Share positions, post-2024 share locks, peer share transfers, and annual account reconciliation.
- **Contributions & Payments (`/payments`):** Dual/scoped payment collection, auto-allocation (penalties/cashout → arrears → principal → advance), OCR receipt review queue, receipt printing/PNG download, and accountant signature management.
- **Outstanding Dues (`/dues`):** Active member arrears calculation (with dropped members excluded at `৳0.00`) and WhatsApp/Messenger notice generators.

### 🏦 Custody, Investments & Expenses

- **Accountant Custody Ledger (`/custody`):** Multi-custodian channel balances (`BANK`, `BKASH`, `NAGAD`, `CASH`), inter-account transfers with private destination lookup, and reconciliation.
- **Investment Management (`/investments`) & Project Wallets (`/reinvestments`):** Pooled/co-funded projects, installment & maturity returns, return reversals, external partner wallets, and reinvestment chains.
- **Expense Management (`/expenses`):** Operational vouchers rolled up by accountant without mixing with investments or transfers.

### 🏛️ Governance, Audit & Administration

- **Final Distribution (`/distribution`) & Annual Governance (`/governance`):** Annual surplus payout batches, policy versioning, and year-end locking.
- **Audit & Security (`/audit`), Historical Migration (`/migrations`), & Settings (`/settings`):** Append-only audit logs, system integrity scan, staged historical data sync, financial rulebook, and RBAC matrix.

---

## 🛠️ Technology Stack

| Layer | Technologies |
| :--- | :--- |
| 🎨 **Frontend** | React 18, TypeScript, Vite 5, Tailwind CSS, React Router v7, `lucide-react`, Recharts |
| ⚙️ **Backend** | Node.js 20+, Express, TypeScript (`tsx` in dev, `tsc` for production), Mongoose 8 |
| 🗄️ **Database** | MongoDB 8 (replica set in production Compose) |
| 🔒 **Auth & Security** | JWT bearer tokens, `bcryptjs`, session-version revocation, rate limiting, NoSQL injection sanitization, `helmet` |
| 📄 **Documents & OCR** | `pdfkit`, `sharp`, `tesseract.js`, `xlsx`, `multer` |
| 🧪 **Testing** | Vitest + Supertest |
| 🐳 **Containers & CI** | Docker, Docker Compose, Nginx, Redis 7, GitHub Actions |

---

## 📁 Repository Structure

```text
NSFoundationWebApp/
├── .github/workflows/       # CI and deployment pipelines (ci.yml, deploy.yml)
├── backend/
│   ├── src/
│   │   ├── controllers/     # HTTP request/response validation & status mapping
│   │   ├── middlewares/     # JWT auth, RBAC (requireRole, requireModuleAccess), security sanitizers
│   │   ├── models/          # Mongoose schemas (Member, Payment, CustodyAccount, InvestmentProject, etc.)
│   │   ├── routes/          # Express API route definitions
│   │   ├── services/        # Core financial, allocation, custody, RBAC, and reporting business logic
│   │   ├── scripts/         # Database seeding, backup, readiness, and historical import scripts
│   │   └── tests/           # Vitest + Supertest integration & unit test suites
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── components/      # Shared UI components (Layout, ModuleHeader, ModuleGuide, ReceiptOcrManager, etc.)
│   │   ├── context/         # AuthContext, PreferencesContext, LogoContext
│   │   ├── i18n/            # Bilingual Bangla (bn) & English (en) dictionary & name/designation helpers
│   │   ├── pages/           # Route-level module pages
│   │   ├── services/        # Typed API client & token management
│   │   └── utils/           # Formatters (formatMoney), custody grouping, report image generation
│   └── package.json
├── docs/                    # SRS, business rules, API docs, QA & production runbooks, staging manifests
├── infra/                   # MongoDB replica-set initialization script
├── scripts/                 # Local MongoDB startup, backup/restore, and staging helper scripts
├── docker-compose.staging.yml
├── docker-compose.prod.yml
└── package.json             # Root convenience scripts
```

---

## ⚙️ Prerequisites

- **Node.js** `>= 20` (developed on Node.js 22)
- **npm** `>= 10`
- **MongoDB** `>= 8.0` (local Windows service, Docker, or MongoDB Atlas)

---

## 🚀 Local Development Setup

1. **Install dependencies:**

   ```bash
   npm install
   npm install --prefix frontend
   npm install --prefix backend
   ```

2. **Configure backend environment:**
   Create `backend/.env` from [`backend/.env.example`](backend/.env.example) (never commit `.env` files):

   ```env
   NODE_ENV=development
   PORT=5000
   MONGODB_URI=mongodb://localhost:27017/ns-foundation
   CORS_ORIGIN=http://localhost:5173
   JWT_SECRET=replace-with-a-strong-secret-at-least-32-chars
   JWT_EXPIRES_IN=7d
   ```

3. **Start MongoDB:**

   ```powershell
   npm run start:db
   ```

4. **Start Backend & Frontend (in separate terminals):**

   ```bash
   npm run dev:backend
   npm run dev:frontend
   ```

5. **Open the application:**
   - 🌐 **Frontend:** [http://localhost:5173](http://localhost:5173)
   - ❤️ **Backend Health:** [http://localhost:5000/api/health](http://localhost:5000/api/health)

---

## 🔑 Environment Variables

| File | Required Variables | Notes |
| :--- | :--- | :--- |
| `backend/.env` | `NODE_ENV`, `PORT`, `MONGODB_URI`, `CORS_ORIGIN`, `JWT_SECRET`, `JWT_EXPIRES_IN` | In production (`NODE_ENV=production`), `JWT_SECRET` must be `>= 32` characters and `CORS_ORIGIN` must use `https://`. |
| `.env.production` | `BACKEND_IMAGE`, `FRONTEND_IMAGE`, `MONGO_ROOT_USERNAME`, `MONGO_ROOT_PASSWORD`, `HTTP_PORT` | Used by `docker-compose.prod.yml`; kept out of Git. |

---

## 📜 Available Scripts

Run from the repository root unless noted:

| Command | Description |
| :--- | :--- |
| `npm run start:db` | Start/configure the local Windows MongoDB service |
| `npm run dev:backend` | Start Express backend with `tsx watch` on port `5000` |
| `npm run dev:frontend` | Start Vite frontend dev server on port `5173` |
| `npm run typecheck --prefix backend` | Run TypeScript type checking (`tsc --noEmit`) on backend |
| `npm run build --prefix backend` | Compile backend TypeScript to `backend/dist/` |
| `npm run build --prefix frontend` | Type-check (`tsc -b`) and build frontend bundle to `frontend/dist/` |
| `npm run lint --prefix frontend` | Run ESLint on frontend source |
| `npm test --prefix backend` | Run backend Vitest suite |
| `npm run check:readiness --prefix backend` | Run production readiness checks |

---

## 🧪 Testing & Verification

Run targeted or full backend integration tests (ensure MongoDB is running and do **not** point `MONGODB_URI` at a live production database):

```bash
# Authentication, RBAC & NoSQL sanitization suite
npx --prefix backend vitest run src/tests/auth-rbac-integration.test.ts

# Full backend test suite
npm test --prefix backend

# Typecheck & production builds
npm run typecheck --prefix backend
npm run build --prefix backend
npm run build --prefix frontend
```

---

## 🐳 Docker & CI/CD

- **CI/CD Pipelines:** Automated checks and deployment workflows are configured in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) and [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).
- **Staging Container Build:**

  ```bash
  docker compose -f docker-compose.staging.yml build
  ```

- **Production Stack:**

  ```bash
  docker compose --env-file .env.production -f docker-compose.prod.yml up -d
  docker compose --env-file .env.production -f docker-compose.prod.yml ps
  ```

---

## 🛡️ Security & Financial Integrity

- **Server-Side Authorization:** Client-side `canAccess(module, action)` controls UI visibility only; every API route enforces JWT verification, `requireModuleAccess` / `requireRole`, and anti-IDOR ownership checks.
- **Input Sanitization & Validation:** `sanitizeRequest` strips unsafe HTML/control characters and rejects MongoDB `$`/`.` operator injection across all routes; ObjectIds, enums, numeric bounds, and uploaded MIME types are validated server-side.
- **Idempotency Keys:** Financial write operations use idempotency keys to prevent duplicate postings on retries.
- **Audit Trail & Integrity Scan:** Every financial and RBAC change writes to `AuditLog`. Administrators can run the read-only system integrity audit from `/audit` to verify custody conservation, payment allocations, and share totals.

---

## 📚 Documentation Index

- 📘 [Software Requirements Specification](docs/SRS.md)
- 📏 [Business Rules](docs/BUSINESS-RULES.md)
- 🔌 [API Documentation](docs/API-DOCUMENTATION.md)
- 🧪 [QA Test Cases & Deployment Guide](docs/QA-TEST-CASES-AND-DEPLOYMENT-GUIDE.md)
- 🚀 [Production Deployment Guide](docs/deployment-production.md)
- ✅ [Production Readiness & Rollout Plan](docs/Production%20Readiness%20%26%20Rollout%20Plan.md)
- 🔐 [Production Security & Recovery Runbook](docs/Production%20Security%20%26%20Recovery%20Runbook.md)

---

## 🔧 Troubleshooting

- **Login or API fails with database / 500 error:**
  1. Check `http://localhost:5000/api/health`.
  2. Ensure MongoDB is running (`npm run start:db`).
  3. Restart the backend (`npm run dev:backend`) if code or `.env` was updated.
  4. Verify `frontend/vite.config.ts` proxies `/api` to `http://localhost:5000`.
- **Port 5000 already in use on Windows:**

  ```powershell
  Get-NetTCPConnection -LocalPort 5000 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
  ```

---

## 📄 License & Author

Licensed under the **ISC License**. See [`package.json`](package.json).

Copyright &copy; 2026 **NS Foundation**. All rights reserved.
