import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { getDatabaseStatus } from './config/db.js';
import { errorHandler, createError } from './middlewares/error.js';
import { sanitizeRequest } from './middlewares/sanitize.js';
import { securityHeaders, apiRateLimit } from './middlewares/security.js';
import { correlationMiddleware } from './middlewares/correlation.js';
import { JobWorkerService } from './services/jobs/job-worker.service.js';
import { JobQueueService } from './services/jobs/job-queue.service.js';
import authRoutes from './routes/auth.routes.js';
import memberRoutes from './routes/member.routes.js';
import shareRoutes from './routes/share.routes.js';
import paymentRoutes from './routes/payment.routes.js';
import receiptRoutes from './routes/receipt.routes.js';
import custodyRoutes from './routes/custody.routes.js';
import investmentRoutes from './routes/investment.routes.js';
import reinvestmentRoutes from './routes/reinvestment.routes.js';
import expenseRoutes from './routes/expense.routes.js';
import reportingRoutes from './routes/reporting.routes.js';
import distributionRoutes from './routes/distribution.routes.js';
import settingsRoutes from './routes/settings.routes.js';
import migrationRoutes from './routes/migration.routes.js';
import governanceRoutes from './routes/governance.routes.js';
import documentRoutes from './routes/document.routes.js';
import auditRoutes from './routes/audit.routes.js';
import jobRoutes from './routes/job.routes.js';
import memberPortalRoutes from './routes/member-portal.routes.js';
import swaggerUi from 'swagger-ui-express';
import { swaggerDocument } from './config/swagger.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(securityHeaders);
app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});
app.use(apiRateLimit);
app.use(correlationMiddleware);

// ─── CORS ────────────────────────────────────────────────────────────────────
const rawCorsOrigin = process.env.CORS_ORIGIN;
const allowedOrigins = rawCorsOrigin
  ? rawCorsOrigin.split(',').map((o) => o.trim())
  : ['http://localhost:5173', 'http://127.0.0.1:5173'];

app.use(
  cors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void
    ) => {
      // Allow non-browser requests (mobile apps, curl, server-to-server healthchecks)
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      if (process.env.NODE_ENV !== 'production' && (rawCorsOrigin === '*' || allowedOrigins.includes('*'))) {
        return callback(null, true);
      }
      return callback(createError('Origin not allowed by CORS policy.', 403));
    },
    credentials: true,
  })
);

// ─── BODY PARSING ────────────────────────────────────────────────────────────
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(sanitizeRequest);

// ─── HEALTH & READINESS ENDPOINTS ───────────────────────────────────────────
/**
 * GET / and GET /api
 * Lightweight 200 OK root response for platform availability checks (e.g. cPanel Passenger).
 */
app.get(['/', '/api'], (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    service: 'ns-foundation-api',
    database: getDatabaseStatus(),
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /api/health
 * Returns actual database connection status.
 * Does NOT expose secrets, URIs, or credentials.
 */
app.get('/api/health', (_req: Request, res: Response) => {
  const dbStatus = getDatabaseStatus();
  const healthy = dbStatus === 'connected';

  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    environment: process.env.NODE_ENV ?? 'unknown',
    database: dbStatus,
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /api/ready
 * Deep readiness probe checking MongoDB connection + ping latency,
 * background worker heartbeat, and queue stats.
 */
app.get('/api/ready', async (_req: Request, res: Response) => {
  const dbStatus = getDatabaseStatus();
  let dbLatencyMs: number | null = null;
  let dbPingOk = false;

  if (dbStatus === 'connected' && mongoose.connection.db) {
    try {
      const start = Date.now();
      await mongoose.connection.db.admin().ping();
      dbLatencyMs = Date.now() - start;
      dbPingOk = true;
    } catch {
      dbPingOk = false;
    }
  }

  const workerStatus = JobWorkerService.getStatus();
  const queueStats = await JobQueueService.getQueueStats().catch(() => ({
    queued: 0,
    processing: 0,
    completed: 0,
    failed: 0,
    total: 0,
  }));

  const isReady = dbStatus === 'connected' && dbPingOk && workerStatus.isHealthy;

  res.status(isReady ? 200 : 503).json({
    status: isReady ? 'ready' : 'degraded',
    timestamp: new Date().toISOString(),
    database: {
      status: dbStatus,
      pingOk: dbPingOk,
      latencyMs: dbLatencyMs,
    },
    worker: {
      workerId: workerStatus.workerId,
      isHealthy: workerStatus.isHealthy,
      isRunning: workerStatus.isRunning,
      activeJobs: workerStatus.activeJobsCount,
      lastHeartbeat: workerStatus.lastHeartbeat,
    },
    queue: queueStats,
  });
});

// ─── SWAGGER API DOCUMENTATION ──────────────────────────────────────────────
if (process.env.NODE_ENV !== 'production') {
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
}

// ─── DOMAIN API ROUTES ───────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/member-portal', memberPortalRoutes);
app.use('/api/members', memberRoutes);
app.use('/api/shares', shareRoutes);
app.use('/api/payments/receipts', receiptRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/custody', custodyRoutes);
app.use('/api/investments', investmentRoutes);
app.use('/api/reinvestments', reinvestmentRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/reports', reportingRoutes);
app.use('/api/distributions', distributionRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/migrations', migrationRoutes);
app.use('/api/governance', governanceRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/jobs', jobRoutes);

// ─── 404 HANDLER ─────────────────────────────────────────────────────────────
app.use((_req: Request, _res: Response, next: NextFunction) => {
  next(createError('The requested resource was not found.', 404));
});

// ─── CENTRALIZED ERROR HANDLER ────────────────────────────────────────────────
app.use(errorHandler);

export default app;
