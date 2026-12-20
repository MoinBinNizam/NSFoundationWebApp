import 'dotenv/config';
import http from 'http';
import app from './app.js';
import { connectDatabase } from './config/db.js';
import { JobWorkerService } from './services/jobs/job-worker.service.js';

const rawPort = process.env.PORT ?? '5000';
const parsedPort = Number(rawPort);
// cPanel Phusion Passenger may provide a Unix socket/named pipe string instead of a numeric port.
const PORT: number | string = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : rawPort;

async function startServer(): Promise<void> {
  const isPassenger = Boolean(
    process.env.PASSENGER_BASE_URI ||
      process.env.IN_PASSENGER ||
      typeof PORT === 'string'
  );

  let startupError: string | null = null;
  if (process.env.NODE_ENV === 'production') {
    const secret = process.env.JWT_SECRET || '';
    if (secret.length < 32 || secret.includes('dev_secret') || secret.includes('change_in_production')) {
      startupError = 'Production requires a unique JWT_SECRET of at least 32 characters.';
    } else if (!process.env.CORS_ORIGIN?.startsWith('https://')) {
      startupError = 'Production requires an HTTPS CORS_ORIGIN.';
    }
  }

  if (startupError && !isPassenger) {
    console.error('[server] Failed to start:', startupError);
    process.exit(1);
  }
  if (startupError) {
    console.error('[server] Configuration warning:', startupError);
  }

  // Start HTTP server immediately so cPanel Phusion Passenger binds without timing out on DB TLS handshake.
  const server = http.createServer(app);
  let isShuttingDown = false;

  // `listen()` reports port-binding failures asynchronously through the server
  // instance, so a surrounding try/catch cannot handle EADDRINUSE on its own.
  server.once('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EADDRINUSE') {
      console.error(
        `[server] Port ${PORT} is already in use. The API may already be running in another terminal. ` +
          `Stop that process or set a different PORT in backend/.env before starting another instance.`
      );
    } else {
      console.error('[server] HTTP server failed to start:', error.message);
    }
    process.exit(1);
  });

  server.listen(PORT, () => {
    console.log(`[server] NS Foundation API is running.`);
    console.log(`[server] Environment : ${process.env.NODE_ENV ?? 'development'}`);
    const baseUrl = process.env.API_URL || `http://localhost:${PORT}`;
    console.log(`[server] Health      : ${baseUrl}/api/health`);
    console.log(`[server] Readiness   : ${baseUrl}/api/ready`);
  });

  // Graceful shutdown handlers
  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`\n[server] Received ${signal}. Shutting down gracefully...`);
    await JobWorkerService.stop();
    server.close(() => {
      console.log('[server] HTTP server closed.');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  try {
    console.log('[server] Connecting to MongoDB...');
    await connectDatabase();
    console.log('[server] MongoDB connected successfully.');
    JobWorkerService.start();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[server] Failed to connect to MongoDB:', message);
    if (message.includes('ECONNREFUSED')) {
      console.error('\n[server] TIP: MongoDB is unreachable. Please ensure MongoDB is running on port 27017.');
      console.error('[server] You can start the Windows MongoDB service ("net start MongoDB" in Administrator terminal) or run mongod.\n');
    }
    if (!isPassenger) {
      process.exit(1);
    }
  }
}

startServer();
