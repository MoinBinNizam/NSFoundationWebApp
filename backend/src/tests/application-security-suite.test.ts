import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import app from '../app.js';
import { createTestUser, createTestMember, TestAuthContext } from './setup/fixtures.js';
import { UserRole, AccountantType, UserStatus } from '../types/models.js';
import { User } from '../models/User.js';
import { Member } from '../models/Member.js';
import { AuditLog } from '../models/AuditLog.js';
import { ShareHistory } from '../models/ShareHistory.js';
import { PaymentReceipt } from '../models/PaymentReceipt.js';
import { generateToken } from '../utils/jwt.js';

describe('Application Security Testing Suite (OWASP Top 10 & ASVS)', () => {
  const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/ns-foundation';
  const samplePngBase64 =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  let superAdmin: TestAuthContext;
  let assistantAccountant: TestAuthContext;
  let investmentManager: TestAuthContext;
  let memberACtx: TestAuthContext;
  let memberBCtx: TestAuthContext;
  let inactiveUserCtx: TestAuthContext;
  let memberA: any;
  let memberB: any;
  let createdReceiptId: string | null = null;

  const testEmails = [
    'sec.super@nsfoundation.org',
    'sec.assistant@nsfoundation.org',
    'sec.inv@nsfoundation.org',
    'sec.membera@nsfoundation.org',
    'sec.memberb@nsfoundation.org',
    'sec.inactive@nsfoundation.org',
  ];

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(MONGODB_URI);
    }

    await User.deleteMany({ email: { $in: testEmails } });
    await Member.deleteMany({ memberId: { $in: ['NSF-SEC-A', 'NSF-SEC-B'] } });

    superAdmin = await createTestUser('sec.super@nsfoundation.org', UserRole.SUPER_ADMIN, null, 'Sec Super Admin');
    assistantAccountant = await createTestUser('sec.assistant@nsfoundation.org', UserRole.ACCOUNTANT, AccountantType.ASSISTANT, 'Sec Assistant');
    investmentManager = await createTestUser('sec.inv@nsfoundation.org', UserRole.INVESTMENT_MANAGER, null, 'Sec Investment Mod');

    memberA = await createTestMember('NSF-SEC-A', 'Sec Member A', 2);
    memberB = await createTestMember('NSF-SEC-B', 'Sec Member B', 3);

    memberACtx = await createTestUser('sec.membera@nsfoundation.org', UserRole.MEMBER, null, 'Sec Member A');
    await User.findByIdAndUpdate(memberACtx.user._id, { memberId: memberA._id });
    memberACtx.token = generateToken({
      userId: String(memberACtx.user._id),
      email: memberACtx.user.email,
      role: UserRole.MEMBER,
      sessionVersion: memberACtx.user.sessionVersion,
    });

    memberBCtx = await createTestUser('sec.memberb@nsfoundation.org', UserRole.MEMBER, null, 'Sec Member B');
    await User.findByIdAndUpdate(memberBCtx.user._id, { memberId: memberB._id });
    memberBCtx.token = generateToken({
      userId: String(memberBCtx.user._id),
      email: memberBCtx.user.email,
      role: UserRole.MEMBER,
      sessionVersion: memberBCtx.user.sessionVersion,
    });

    inactiveUserCtx = await createTestUser('sec.inactive@nsfoundation.org', UserRole.MEMBER, null, 'Sec Inactive');
    await User.findByIdAndUpdate(inactiveUserCtx.user._id, { status: UserStatus.INACTIVE });
  });

  afterAll(async () => {
    if (createdReceiptId) {
      await PaymentReceipt.deleteMany({ receiptId: createdReceiptId });
    }
    await ShareHistory.deleteMany({ memberId: { $in: [memberA?._id, memberB?._id].filter(Boolean) } });
    await Member.deleteMany({ memberId: { $in: ['NSF-SEC-A', 'NSF-SEC-B'] } });
    await User.deleteMany({ email: { $in: testEmails } });
  });

  // ─── DOMAIN A: AUTHENTICATION & SESSION SECURITY (OWASP A07) ───────────────
  describe('Domain A: Authentication & Session Management', () => {
    it('SEC-AUTH-01: Rejects unauthenticated requests across protected modules with 401', async () => {
      const endpoints = [
        { method: 'get', path: '/api/members' },
        { method: 'get', path: '/api/payments' },
        { method: 'get', path: '/api/custody/summary' },
        { method: 'get', path: '/api/investments' },
        { method: 'get', path: '/api/settings/permissions' },
        { method: 'get', path: '/api/audit' },
        { method: 'get', path: '/api/member-portal/me' },
      ] as const;

      for (const ep of endpoints) {
        const res = await request(app)[ep.method](ep.path);
        expect(res.status, `${ep.method.toUpperCase()} ${ep.path}`).toBe(401);
      }
    });

    it('SEC-AUTH-02: Rejects tampered JWT signatures and alg=none tokens with 401', async () => {
      const tampered = `${memberACtx.token.slice(0, -5)}XXXXX`;
      const algNoneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const algNonePayload = Buffer.from(JSON.stringify({ userId: String(superAdmin.user._id), role: 'SUPER_ADMIN' })).toString('base64url');
      const algNoneToken = `${algNoneHeader}.${algNonePayload}.`;

      const res1 = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${tampered}`);
      const res2 = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${algNoneToken}`);
      expect(res1.status).toBe(401);
      expect(res2.status).toBe(401);
    });

    it('SEC-AUTH-03: Rejects expired JWT tokens with 401', async () => {
      const expired = jwt.sign(
        {
          userId: String(superAdmin.user._id),
          email: superAdmin.user.email,
          role: superAdmin.user.role,
          sessionVersion: superAdmin.user.sessionVersion,
        },
        process.env.JWT_SECRET || 'test-jwt-secret-key-for-vitest-integration-32chars!',
        { expiresIn: '-5s' }
      );
      const res = await request(app).get('/api/custody/summary').set('Authorization', `Bearer ${expired}`);
      expect(res.status).toBe(401);
    });

    it('SEC-AUTH-04: Rejects inactive user tokens with 401/403', async () => {
      const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${inactiveUserCtx.token}`);
      expect([401, 403]).toContain(res.status);
    });

    it('SEC-AUTH-05: Never exposes passwordHash in /api/auth/me response', async () => {
      const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${superAdmin.token}`);
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    });
  });

  // ─── DOMAIN B: AUTHORIZATION, RBAC & ANTI-IDOR (OWASP A01) ────────────────
  describe('Domain B: Authorization, RBAC & Anti-IDOR Isolation', () => {
    it('SEC-RBAC-01: Blocks MEMBER role from privileged write and admin endpoints with 403', async () => {
      const forbiddenCalls = [
        { label: 'POST /api/members', req: request(app).post('/api/members').set('Authorization', `Bearer ${memberACtx.token}`).send({ name: 'X' }) },
        { label: 'POST /api/custody/transfer', req: request(app).post('/api/custody/transfer').set('Authorization', `Bearer ${memberACtx.token}`).set('Idempotency-Key', 'sec-rbac-trf-1').send({ amount: 100 }) },
        { label: 'POST /api/settings/permissions', req: request(app).post('/api/settings/permissions').set('Authorization', `Bearer ${memberACtx.token}`).send({ roleOrDesignation: 'MEMBER', modules: {} }) },
        { label: 'GET /api/audit', req: request(app).get('/api/audit').set('Authorization', `Bearer ${memberACtx.token}`) },
        { label: 'POST /api/expenses', req: request(app).post('/api/expenses').set('Authorization', `Bearer ${memberACtx.token}`).set('Idempotency-Key', 'sec-rbac-exp-1').send({ amount: 100 }) },
        { label: 'POST /api/investments/projects', req: request(app).post('/api/investments/projects').set('Authorization', `Bearer ${memberACtx.token}`).set('Idempotency-Key', 'sec-rbac-inv-1').send({ name: 'X' }) },
      ];

      const results = await Promise.all(forbiddenCalls.map(async (c) => ({ label: c.label, res: await c.req })));
      for (const { label, res } of results) {
        expect(res.status, label).toBe(403);
      }
    });

    it('SEC-RBAC-02: Enforces Anti-IDOR so Member A cannot access Member B financial data or slips', async () => {
      // Upload slip as Member B
      const uploadRes = await request(app)
        .post('/api/member-portal/deposit-request')
        .set('Authorization', `Bearer ${memberBCtx.token}`)
        .send({
          accountantId: String(assistantAccountant.user._id),
          amount: 1000,
          paymentMethod: 'BKASH',
          slipFile: { name: 'sec-b.png', type: 'image/png', base64: samplePngBase64 },
        });
      expect(uploadRes.status).toBe(201);
      createdReceiptId = uploadRes.body.data.receiptId;

      const idorChecks = [
        request(app).get(`/api/documents/member-summary/${memberB._id}`).set('Authorization', `Bearer ${memberACtx.token}`),
        request(app).get(`/api/documents/members/${memberB._id}/statement.pdf`).set('Authorization', `Bearer ${memberACtx.token}`),
        request(app).get(`/api/shares/member/${memberB._id}`).set('Authorization', `Bearer ${memberACtx.token}`),
        request(app).get(`/api/member-portal/my-deposits/${createdReceiptId}/slip`).set('Authorization', `Bearer ${memberACtx.token}`),
      ];

      const results = await Promise.all(idorChecks);
      for (const res of results) {
        expect(res.status).toBe(403);
      }
    });

    it('SEC-RBAC-03: Scopes MEMBER list endpoints strictly to own member record', async () => {
      const [docMembersRes, sharesRes] = await Promise.all([
        request(app).get('/api/documents/members').set('Authorization', `Bearer ${memberACtx.token}`),
        request(app).get('/api/shares/members-shares').set('Authorization', `Bearer ${memberACtx.token}`),
      ]);

      if (docMembersRes.status === 200) {
        const list = docMembersRes.body.data || [];
        expect(list.length).toBe(1);
        expect(String(list[0]._id)).toBe(String(memberA._id));
      }
      if (sharesRes.status === 200) {
        const list = sharesRes.body.data?.members || [];
        expect(list.length).toBe(1);
        expect(String(list[0]._id)).toBe(String(memberA._id));
      }
    });

    it('SEC-RBAC-04: Blocks INVESTMENT_MANAGER from settings, custody transfers, and audit packs', async () => {
      const res1 = await request(app)
        .post('/api/settings/permissions')
        .set('Authorization', `Bearer ${investmentManager.token}`)
        .send({ roleOrDesignation: 'MEMBER', modules: {} });
      const res2 = await request(app)
        .post('/api/custody/transfer')
        .set('Authorization', `Bearer ${investmentManager.token}`)
        .send({ amount: 500 });
      const res3 = await request(app)
        .get('/api/documents/annual/2024/audit-data')
        .set('Authorization', `Bearer ${investmentManager.token}`);

      expect(res1.status).toBe(403);
      expect(res2.status).toBe(403);
      expect(res3.status).toBe(403);
    });

    it('SEC-RBAC-05: Blocks ACCOUNTANT (Assistant) from Super-Admin-only audit pack and migration endpoints', async () => {
      const res1 = await request(app)
        .get('/api/documents/annual/2024/audit-data')
        .set('Authorization', `Bearer ${assistantAccountant.token}`);
      const res2 = await request(app)
        .get('/api/migrations/overview')
        .set('Authorization', `Bearer ${assistantAccountant.token}`);

      expect(res1.status).toBe(403);
      expect(res2.status).toBe(403);
    });
  });

  // ─── DOMAIN C: INJECTION & INPUT SANITIZATION (OWASP A03) ──────────────────
  describe('Domain C: Injection & Input Sanitization', () => {
    it('SEC-INJ-01: Rejects MongoDB operator injection ($gt, $ne, dotted keys) in body and query with 400', async () => {
      const bodyInj = await request(app).post('/api/auth/login').send({ email: { $gt: '' }, password: 'x' });
      const queryInj = await request(app)
        .get('/api/members?status[$ne]=DROPPED')
        .set('Authorization', `Bearer ${superAdmin.token}`);
      const dotInj = await request(app)
        .post('/api/auth/login')
        .send({ 'user.role': 'SUPER_ADMIN', password: 'x' });

      expect(bodyInj.status).toBe(400);
      expect(queryInj.status).toBe(400);
      expect(dotInj.status).toBe(400);
    });

    it('SEC-INJ-02: Strips HTML/script XSS tags from text fields via sanitizeRequest', async () => {
      const res = await request(app)
        .post('/api/member-portal/deposit-request')
        .set('Authorization', `Bearer ${memberACtx.token}`)
        .send({
          accountantId: String(assistantAccountant.user._id),
          amount: 500,
          paymentMethod: 'BKASH',
          transactionReference: '<script>alert(1)</script>TRX123',
          notes: '<img src=x onerror=alert(1)>Clean Note',
          slipFile: { name: 'xss-test.png', type: 'image/png', base64: samplePngBase64 },
        });

      expect(res.status).toBe(201);
      expect(res.body.data.transactionReference).not.toContain('<script>');
      expect(res.body.data.transactionReference).toContain('TRX123');
      await PaymentReceipt.deleteMany({ receiptId: res.body.data.receiptId });
    });

    it('SEC-INJ-03: Rejects malformed ObjectId path params with 400 instead of leaking CastError 500', async () => {
      const res = await request(app)
        .get('/api/documents/member-summary/not-a-valid-object-id')
        .set('Authorization', `Bearer ${superAdmin.token}`);
      expect(res.status).toBe(400);
    });
  });

  // ─── DOMAIN D: FILE UPLOAD & MAGIC-BYTE VALIDATION (OWASP A04/A08) ─────────
  describe('Domain D: File Upload & Magic-Byte Verification', () => {
    it('SEC-UPL-01: Rejects disallowed MIME types (PDF, SVG, HTML) on member deposit upload', async () => {
      const resPdf = await request(app)
        .post('/api/member-portal/deposit-request')
        .set('Authorization', `Bearer ${memberACtx.token}`)
        .send({
          accountantId: String(assistantAccountant.user._id),
          amount: 500,
          paymentMethod: 'BKASH',
          slipFile: { name: 'evil.pdf', type: 'application/pdf', base64: 'data:application/pdf;base64,JVBERi0xLjQ=' },
        });
      const resSvg = await request(app)
        .post('/api/member-portal/deposit-request')
        .set('Authorization', `Bearer ${memberACtx.token}`)
        .send({
          accountantId: String(assistantAccountant.user._id),
          amount: 500,
          paymentMethod: 'BKASH',
          slipFile: { name: 'evil.svg', type: 'image/svg+xml', base64: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
        });

      expect(resPdf.status).toBe(400);
      expect(resSvg.status).toBe(400);
    });

    it('SEC-UPL-02: Rejects spoofed image/png MIME type when magic bytes are not genuine PNG/JPEG', async () => {
      const spoofedBase64 = `data:image/png;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`;
      const res = await request(app)
        .post('/api/member-portal/deposit-request')
        .set('Authorization', `Bearer ${memberACtx.token}`)
        .send({
          accountantId: String(assistantAccountant.user._id),
          amount: 500,
          paymentMethod: 'BKASH',
          slipFile: { name: 'spoof.png', type: 'image/png', base64: spoofedBase64 },
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid file content|Only genuine JPG/i);
    });
  });

  // ─── DOMAIN E: SECURITY HEADERS & INFO DISCLOSURE (OWASP A05) ─────────────
  describe('Domain E: Security Headers & Information Disclosure', () => {
    it('SEC-HDR-01: Disables X-Powered-By and sets defensive Helmet headers', async () => {
      const res = await request(app).get('/api/health');
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    });

    it('SEC-HDR-02: /api/health does not expose database URIs or JWT secrets', async () => {
      const res = await request(app).get('/api/health');
      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain('mongodb://');
      expect(serialized).not.toContain('JWT_SECRET');
    });
  });

  // ─── DOMAIN F: FINANCIAL INTEGRITY & AUDIT IMMUTABILITY (OWASP A04) ────────
  describe('Domain F: Financial Integrity & Audit Immutability', () => {
    it('SEC-FIN-01: Enforces AuditLog immutability against updateOne and deleteOne', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      await expect(AuditLog.updateOne({ _id: fakeId }, { $set: { action: 'TAMPERED' } })).rejects.toThrow(
        /immutable/i
      );
      await expect(AuditLog.deleteOne({ _id: fakeId })).rejects.toThrow(/immutable/i);
    });

    it('SEC-FIN-02: Rejects negative or zero amounts on deposit requests', async () => {
      const res = await request(app)
        .post('/api/member-portal/deposit-request')
        .set('Authorization', `Bearer ${memberACtx.token}`)
        .send({
          accountantId: String(assistantAccountant.user._id),
          amount: -1000,
          paymentMethod: 'BKASH',
          slipFile: { name: 'neg.png', type: 'image/png', base64: samplePngBase64 },
        });
      expect(res.status).toBe(400);
    });
  });

  // ─── DOMAIN G: PENETRATION HARDENING & ATTACK SURFACE CHECKS ──────────────
  describe('Domain G: Penetration Hardening & Attack Surface Checks', () => {
    it('PEN-01: Rejects untrusted and prefix-spoofed CORS origins with 403', async () => {
      const evilOriginRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://attacker.evil.com');
      const prefixSpoofRes = await request(app)
        .get('/api/health')
        .set('Origin', 'http://localhost:5173.attacker.com');

      expect(evilOriginRes.status).toBe(403);
      expect(prefixSpoofRes.status).toBe(403);
    });

    it('PEN-02: Blocks MEMBER from Project Wallets and Exit Settlement File Streaming with 403', async () => {
      const walletsRes = await request(app)
        .get('/api/reinvestments/wallets')
        .set('Authorization', `Bearer ${memberACtx.token}`);
      const exitFileRes = await request(app)
        .get('/api/governance/exits/file?key=test.pdf')
        .set('Authorization', `Bearer ${memberACtx.token}`);

      expect(walletsRes.status).toBe(403);
      expect(exitFileRes.status).toBe(403);
    });

    it('PEN-03: Enforces rate limiting (429) on public password-reset requests', async () => {
      const targetEmail = `ratelimit-${Date.now()}@nsfoundation.org`;
      let got429 = false;
      for (let i = 0; i < 12; i++) {
        const res = await request(app)
          .post('/api/auth/forgot-password')
          .send({ email: targetEmail });
        if (res.status === 429) {
          got429 = true;
          break;
        }
      }
      expect(got429).toBe(true);
    });

    it('PEN-04: Prevents privilege escalation via /api/auth/register by non-admin MEMBER', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .set('Authorization', `Bearer ${memberACtx.token}`)
        .send({
          name: 'Escalated Admin',
          email: 'escalated@nsfoundation.org',
          password: 'Password123!',
          role: 'SUPER_ADMIN',
        });
      expect(res.status).toBe(403);
    });
  });
});
