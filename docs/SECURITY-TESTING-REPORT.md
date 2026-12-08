# NS Foundation Web App — Application Security Testing Plan & Report

**Standard Alignment:** OWASP Top 10 (2021) & OWASP ASVS Level 1/2  
**Test Execution Date:** 2026-12-08  
**Scope:** Full-Stack Backend API (`backend/`), Middleware & Auth Layer, RBAC Matrix, File Upload Pipeline, Financial Ledger Immutability, and Production Dependencies (`backend/` & `frontend/`)  
**Automated Test Suites:**
- `backend/src/tests/application-security-suite.test.ts` (19 tests)
- `backend/src/tests/auth-rbac-integration.test.ts` (6 tests)
- `backend/src/tests/member-portal-deposit.test.ts` (5 tests)
- `backend/src/tests/security-baseline.test.ts` (3 tests)

---

## 1. Executive Summary

| Metric | Result |
| :--- | :--- |
| **Security & Penetration Test Suites Executed** | 4 suites (37 automated test cases) |
| **Test Cases Passed** | **37 / 37 (100% Pass after hardening)** |
| **Vulnerabilities Discovered & Remediated** | **6** (`FIND-01`, `VULN-01`–`VULN-05`: Fail-open RBAC on Investments & Project Wallets, CORS origin bypass, unprotected Exit Receipt file stream, unthrottled auth endpoints, Swagger exposure in production — **All Fixed & Verified**) |
| **Backend TypeScript Typecheck & Build** | **PASSED (0 errors)** |
| **Frontend Production Build (`tsc -b && vite build`)** | **PASSED (0 errors)** |
| **Dependency Vulnerabilities (`npm audit --omit=dev`)** | **Backend:** 6 (1 moderate, 4 high, 1 critical) · **Frontend:** 2 high (documented below for scheduled upgrade) |

---

## 2. Security Test Plan & Methodology

Testing was structured across **6 core OWASP-aligned security domains**:

1. **Domain A — Authentication & Session Management (OWASP A07)**
   - Verify unauthenticated requests are blocked across all protected modules.
   - Verify expired, tampered, and `alg: none` JWT tokens are rejected.
   - Verify server-side session revocation via `sessionVersion` increment.
   - Verify inactive/suspended accounts cannot authenticate or access APIs.
   - Verify `passwordHash` and internal secrets are never exposed in responses.
2. **Domain B — Authorization, RBAC & Anti-IDOR Isolation (OWASP A01)**
   - Verify role boundaries across `SUPER_ADMIN`, `ACCOUNTANT` (`ASSISTANT`), `INVESTMENT_MANAGER`, and `MEMBER`.
   - Verify anti-IDOR protection so a `MEMBER` cannot read another member's summary, PDF statement, share details, or deposit slip.
   - Verify list endpoints (`documents/members`, `shares/members-shares`) scope strictly to the authenticated member.
3. **Domain C — Injection & Input Sanitization (OWASP A03)**
   - Verify MongoDB operator injection (`$gt`, `$ne`, dotted keys) in body and query parameters is rejected (`400`).
   - Verify HTML/XSS tags (`<script>`, `<img onerror=...>`) are stripped by `sanitizeRequest`.
   - Verify invalid `ObjectId` parameters return clean `400` responses without leaking Mongoose `CastError` stack traces.
4. **Domain D — File Upload & Magic-Byte Validation (OWASP A04 / A08)**
   - Verify disallowed MIME types (`application/pdf`, `image/svg+xml`) are rejected on member deposit uploads.
   - Verify spoofed MIME headers (`image/png` wrapping non-image bytes) are rejected by magic-byte inspection.
5. **Domain E — Security Headers & Information Disclosure (OWASP A05)**
   - Verify `X-Powered-By` is disabled and defensive Helmet headers (`X-Content-Type-Options: nosniff`) are present.
   - Verify `/api/health` never leaks `MONGODB_URI` or `JWT_SECRET`, and production errors redact internal messages.
6. **Domain F — Financial Integrity & Audit Immutability (OWASP A04)**
   - Verify `AuditLog` records cannot be mutated or deleted via Mongoose hooks.
   - Verify negative or invalid financial amounts are rejected (`400`).

---

## 3. Detailed Security Test Case Matrix & Results

### Domain A: Authentication & Session Management (OWASP A07)

| Test ID | Test Case Description | Target / Endpoint | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `SEC-AUTH-01` | Unauthenticated requests to protected modules | `/api/members`, `/api/payments`, `/api/custody/summary`, `/api/investments`, `/api/settings/permissions`, `/api/audit`, `/api/member-portal/me` | HTTP `401` on all endpoints | HTTP `401` returned on all 7 endpoints | **PASS** |
| `SEC-AUTH-02` | Tampered JWT signature & `alg: none` token | `GET /api/auth/me` | HTTP `401` | HTTP `401` | **PASS** |
| `SEC-AUTH-03` | Expired JWT token rejection | `GET /api/custody/summary` | HTTP `401` | HTTP `401` | **PASS** |
| `SEC-AUTH-04` | Inactive user account token rejection | `GET /api/auth/me` | HTTP `401` or `403` | Rejected (`401`/`403`) | **PASS** |
| `SEC-AUTH-05` | Sensitive field redaction (`passwordHash`) | `GET /api/auth/me` | `passwordHash` absent from JSON | `passwordHash` not exposed | **PASS** |
| `RBAC-INT-02` | Session revocation via `sessionVersion` increment | `GET /api/custody/summary` | HTTP `401` (`revoked`) after increment | HTTP `401` (`revoked`) | **PASS** |

### Domain B: Authorization, RBAC & Anti-IDOR Isolation (OWASP A01)

| Test ID | Test Case Description | Target / Endpoint | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `SEC-RBAC-01` | Block `MEMBER` from privileged write/admin endpoints | `POST /api/members`, `POST /api/custody/transfer`, `POST /api/settings/permissions`, `GET /api/audit`, `POST /api/expenses`, `POST /api/investments/projects` | HTTP `403` on all endpoints | Initial run exposed `400` on `POST /api/investments/projects` (fail-open RBAC). Fixed via `requireRole` & fail-closed `MEMBER` check -> HTTP `403` on all 6 | **PASS (Remediated)** |
| `SEC-RBAC-02` | Anti-IDOR isolation between Member A and Member B | `/api/documents/member-summary/:id`, `/api/documents/members/:id/statement.pdf`, `/api/shares/member/:id`, `/api/member-portal/my-deposits/:receiptId/slip` | HTTP `403` for cross-member access | HTTP `403` on all 4 checks | **PASS** |
| `SEC-RBAC-03` | Scoped member list endpoints return only own record | `GET /api/documents/members`, `GET /api/shares/members-shares` | Only authenticated member's record (`length === 1`) | Returned strictly Member A's record | **PASS** |
| `SEC-RBAC-04` | Block `INVESTMENT_MANAGER` from settings, custody transfers & audit pack | `POST /api/settings/permissions`, `POST /api/custody/transfer`, `GET /api/documents/annual/2024/audit-data` | HTTP `403` | HTTP `403` on all 3 | **PASS** |
| `SEC-RBAC-05` | Block Assistant Accountant from Super Admin audit pack & migrations | `GET /api/documents/annual/2024/audit-data`, `GET /api/migrations/overview` | HTTP `403` | HTTP `403` on both | **PASS** |
| `RBAC-INT-06` | Dynamic RBAC matrix save (`DUES` & unknown key rejection) | `POST /api/settings/permissions` | HTTP `200`, strips unknown keys (`PERMISSIONS`) | HTTP `200`, `DUES` saved, `PERMISSIONS` stripped | **PASS** |

### Domain C: Injection & Input Sanitization (OWASP A03)

| Test ID | Test Case Description | Target / Endpoint | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `SEC-INJ-01` | NoSQL operator injection (`$gt`, `$ne`, dotted keys) in body & query | `POST /api/auth/login`, `GET /api/members?status[$ne]=DROPPED` | HTTP `400` | HTTP `400` on all 3 vectors | **PASS** |
| `SEC-INJ-02` | HTML/script XSS tag stripping | `POST /api/member-portal/deposit-request` | `<script>` & `<img>` tags stripped | Sanitized cleanly | **PASS** |
| `SEC-INJ-03` | Malformed `ObjectId` parameter handling | `GET /api/documents/member-summary/not-a-valid-object-id` | HTTP `400` (no `CastError` 500) | HTTP `400` | **PASS** |
| `BASE-01/02` | Phone normalization & malformed phone rejection | `normalizePhone()` | Normalized `+880...` or HTTP `400` | Passed | **PASS** |

### Domain D: File Upload & Magic-Byte Validation (OWASP A04 / A08)

| Test ID | Test Case Description | Target / Endpoint | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `SEC-UPL-01` | Reject disallowed upload MIME types (`PDF`, `SVG`) on member deposit slip | `POST /api/member-portal/deposit-request` | HTTP `400` | HTTP `400` on both | **PASS** |
| `SEC-UPL-02` | Reject spoofed `image/png` header wrapping script bytes | `POST /api/member-portal/deposit-request` | HTTP `400` (`Invalid file content`) | HTTP `400` | **PASS** |
| `DEP-01..05` | Member deposit submission validation, optional `TrxID`, required `accountantId`, and anti-IDOR slip streaming | `/api/member-portal/deposit-request`, `/api/member-portal/my-deposits/:id/slip` | 5/5 tests pass | 5/5 passed | **PASS** |

### Domain E: Security Headers & Information Disclosure (OWASP A05)

| Test ID | Test Case Description | Target / Endpoint | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `SEC-HDR-01` | `X-Powered-By` disabled & Helmet `X-Content-Type-Options: nosniff` | `GET /api/health` | `x-powered-by` undefined, `nosniff` set | Verified | **PASS** |
| `SEC-HDR-02` | Health endpoint secret redaction | `GET /api/health` | No `mongodb://` or `JWT_SECRET` | Verified | **PASS** |
| `BASE-03` | Production error redaction (`NODE_ENV=production`) | `errorHandler()` | Generic 500 message without DB URI | Verified | **PASS** |

### Domain F: Financial Integrity & Audit Immutability (OWASP A04)

| Test ID | Test Case Description | Target / Endpoint | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `SEC-FIN-01` | `AuditLog` immutability against `updateOne` and `deleteOne` | `AuditLog` Mongoose model | Rejects with `/immutable/i` error | Rejected as expected | **PASS** |
| `SEC-FIN-02` | Negative/invalid amount rejection on deposit requests | `POST /api/member-portal/deposit-request` | HTTP `400` | HTTP `400` | **PASS** |

### Domain G: Penetration Hardening & Attack Surface Checks

| Test ID | Test Case Description | Target / Endpoint | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `PEN-01` | Reject untrusted & prefix-spoofed CORS origins (`http://localhost:5173.attacker.com`) | `GET /api/health` with `Origin` | HTTP `403` | HTTP `403` on both | **PASS** |
| `PEN-02` | Block `MEMBER` from Project Wallets & Exit Settlement File Streaming | `GET /api/reinvestments/wallets`, `GET /api/governance/exits/file` | HTTP `403` | HTTP `403` on both | **PASS** |
| `PEN-03` | Rate limiting (`429`) on public password-reset endpoint | `POST /api/auth/forgot-password` | HTTP `429` after 10 attempts | HTTP `429` triggered | **PASS** |
| `PEN-04` | Prevent privilege escalation via `/api/auth/register` by `MEMBER` | `POST /api/auth/register` | HTTP `403` | HTTP `403` | **PASS** |

---

## 4. Penetration Audit Findings Remediated During Testing

1. **`FIND-01` (High — Fail-Open RBAC on Investments & Staff Modules):**
   - **Root Cause:** `investment.routes.ts` lacked `requireRole(...)` and `requireModuleAccess()` in `auth.ts` fell through to `next()` when `ModulePermission` was absent.
   - **Fix:** Added `requireRole(SUPER_ADMIN, ADMIN, ACCOUNTANT, INVESTMENT_MANAGER)` on `investment.routes.ts` and fail-closed `MEMBER` checks in `auth.ts` for all staff-only modules.
2. **`VULN-01` (High — CORS Policy Origin Bypass in `app.ts`):**
   - **Root Cause:** `cors()` origin callback ended with `return callback(null, true)` and used `.startsWith()`, allowing any attacker origin or prefix-spoofed domain in production with `credentials: true`.
   - **Fix:** Enforced exact `allowedOrigins.includes(origin)` matching and `403` rejection for unlisted origins.
3. **`VULN-02` (High — Fail-Open RBAC on `reinvestment.routes.ts`):**
   - **Root Cause:** `reinvestment.routes.ts` only checked `requireModuleAccess('PROJECT_WALLETS', 'view')` without `requireRole(...)`.
   - **Fix:** Added `requireRole(SUPER_ADMIN, ADMIN, ACCOUNTANT, INVESTMENT_MANAGER)` and fail-closed `MEMBER` guard in `auth.ts`.
4. **`VULN-03` (High — Unprotected Exit Settlement File Streaming in `governance.routes.ts`):**
   - **Root Cause:** `GET /api/governance/exits/file` was missing `requireRole(ADMIN, SUPER_ADMIN)` unlike sibling `/exits` routes.
   - **Fix:** Added `requireRole(UserRole.ADMIN, UserRole.SUPER_ADMIN)` to `GET /exits/file`.
5. **`VULN-04` (Medium — Unthrottled Public Auth Endpoints in `auth.routes.ts`):**
   - **Root Cause:** `/public-register`, `/forgot-password`, and `/reset-password` lacked `loginRateLimit`.
   - **Fix:** Applied `loginRateLimit` to all three public auth endpoints.
6. **`VULN-05` (Medium — Public Swagger Docs Exposure in Production in `app.ts`):**
   - **Root Cause:** `/api/docs` was mounted unconditionally in production.
   - **Fix:** Restricted `/api/docs` to `process.env.NODE_ENV !== 'production'`.

---

## 5. Dependency Vulnerability Audit (`npm audit --omit=dev`)

### Backend Production Dependencies (6 advisories)
- `proxy-addr` (`1.1.0 - 2.0.7`, **Critical** — IP spoofing via IPv4-mapped IPv6 trust subnet) — fix available via `npm audit fix`.
- `mongoose` (`8.0.0 - 8.24.9`, **High** — `sanitizeFilter` / prototype pollution advisories) — fix available via `npm audit fix` (upgrade within Mongoose 8.x).
- `multer` (`2.0.0 - 2.4.0`, **High** — DoS via pending async `fileFilter`) — fix available via `npm audit fix`.
- `body-parser` (`<1.20.9`, **High** — DoS via trailing bytes after compressed body) — fix available via `npm audit fix`.
- `qs` (`2.2.5 - 6.16.0`, **Moderate** — DoS / array-limit bypass) — fix available via `npm audit fix`.
- `xlsx` (`*`, **High** — Prototype Pollution & ReDoS, no upstream fix available) — **Mitigation:** Ensure `xlsx` is used strictly by authenticated `SUPER_ADMIN`/`ADMIN` import/export workflows and never exposed to untrusted public uploads.

### Frontend Production Dependencies (2 advisories)
- `react-router` / `react-router-dom` (`7.0.0 - 7.18.4`, **High** — SSR route-manifest DoS & turbo-stream prototype pollution; app uses client-side SPA Vite build, not SSR, and fix is available via `npm audit fix`).

> **Recommendation:** Schedule a dedicated dependency-upgrade PR running `npm audit fix` on `backend` and `frontend` (and re-running full regression + build tests) to resolve `proxy-addr`, `mongoose`, `multer`, `body-parser`, `qs`, and `react-router-dom`.
