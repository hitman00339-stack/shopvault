import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

// Import routes
import authRouter from './routes/auth';
import productsRouter from './routes/products';
import brandsRouter from './routes/brands';
import ordersRouter from './routes/orders';
import usersRouter from './routes/users';
import supportRouter from './routes/support';
import notificationsRouter from './routes/notifications';
import commissionsRouter from './routes/commissions';
import cronRouter from './routes/cron';
import publicRouter from './routes/public';
import { adminRouter, requestsRouter } from './routes/requests';
import {
  fixedCatalogAdminRouter,
  fixedCatalogRouter,
} from './routes/fixedCatalog';
import directOrdersRouter from './routes/directOrders';
import categoriesRouter, { ensureDefaultCategories } from './routes/categories';
import vineHubRouter from './routes/vineHub';
import utilsRouter from './routes/utils';
import referralRouter from './routes/referral';
import whatsappBroadcastRouter from './routes/whatsappBroadcast';
import whatsappOnboardingRouter from './routes/whatsappOnboarding';
import whatsappPersonalizedRouter from './routes/whatsappPersonalizedCampaign';
import { ensureAdminExists } from './seed';
import { prisma } from './prisma';
import { getPublicAppUrl } from './utils/appUrl';
import { authenticate, requireRole } from './middleware/auth';
import { resendInvoiceForAdminOrderId } from './services/referral/whatsappOrders';
import { startReminderScheduler } from './jobs/reminders';

dotenv.config();

const app = express();

const uploadsDir = path.join(__dirname, '../uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

// Middleware
const defaultCorsOrigins = [
  'http://localhost:5173',
  'https://shopvault-two.vercel.app',
  'https://shopvault.earnpk.in',
  'https://www.shopvault.earnpk.in',
];
const envCorsOrigins = (process.env.CORS_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
const allowedCorsOrigins = Array.from(
  new Set([...defaultCorsOrigins, ...envCorsOrigins]),
);

const corsMiddleware = cors({
  origin: allowedCorsOrigins,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'x-api-key',
    'x-vine-admin-pin',
    'x-vine-receiver-pin',
    'x-vine-receiver-id',
    'x-vine-receiver-name',
    'x-vine-secret',
    'x-openwa-signature',
    'x-hub-signature-256',
    'x-webhook-signature',
    'X-Requested-With',
  ],
});

app.use(corsMiddleware);
app.options(/.*/, corsMiddleware);
app.use(
  '/api/vine-hub/resend-webhook',
  express.raw({ type: '*/*', limit: '2mb' }),
);
app.use(
  '/api/referral/v1/whatsapp/webhook',
  express.raw({ type: '*/*', limit: '1mb' }),
);
app.use(express.json({ limit: '6mb' }));
app.use('/uploads', express.static(uploadsDir));

// Global request timeout safeguard (longer for auth routes to survive cold starts)
app.use((req, res, next) => {
  const timeoutMs = req.path.startsWith('/api/auth/') ? 55000 : 20000;
  res.setTimeout(timeoutMs, () => {
    if (!res.headersSent) {
      res.status(503).json({ error: 'Server timeout. Please try again.' });
    }
  });
  next();
});

// Health Check (Crucial for debugging & Render wake probes)
app.get('/', (_req, res) => {
  res.status(200).json({ status: 'ok', message: 'ShopVault API is live!' });
});

app.get('/api/health', (_req, res) => {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/api/health/db', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: 'ok', db: 'ok', timestamp: new Date().toISOString() });
  } catch {
    res.status(503).json({ status: 'error', db: 'unreachable' });
  }
});

// Mount Routes
app.use('/api/auth', authRouter);
app.use('/api/products', productsRouter);
app.use('/api/brands', brandsRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/users', usersRouter);
app.use('/api/support', supportRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/commissions', commissionsRouter);
app.use('/api/cron', cronRouter);
app.use('/api/public', publicRouter);
app.use('/api/requests', requestsRouter);
app.use('/api/direct-orders', directOrdersRouter);
app.use('/api/categories', categoriesRouter);
app.use('/api/vine-hub', vineHubRouter);
app.use('/api/utils', utilsRouter);
app.use('/api/referral/v1', referralRouter);
app.use('/api/admin/whatsapp-broadcast', whatsappBroadcastRouter);
app.use('/api/admin/whatsapp-onboarding', whatsappOnboardingRouter);
app.use('/api/admin/whatsapp-personalized', whatsappPersonalizedRouter);
app.use('/api/fixed-catalog', fixedCatalogRouter);
app.use('/api/admin', fixedCatalogAdminRouter);
app.use('/api/admin', adminRouter);
app.post(
  '/api/admin/orders/:id/resend-invoice',
  authenticate,
  requireRole('admin'),
  async (req, res) => {
    try {
      const result = await resendInvoiceForAdminOrderId(String(req.params.id ?? '').trim());
      if (!result.ok) {
        res.status(result.statusCode).json({ error: result.error || 'Failed to resend invoice.', invoiceStatus: result.invoiceStatus });
        return;
      }
      res.status(200).json({ ok: true, invoiceStatus: result.invoiceStatus });
    } catch {
      res.status(500).json({ error: 'Failed to resend invoice.' });
    }
  },
);

// Catch-all 404 handler (before global error handler)
app.use((req, res) => {
  console.log(`404 Hit: ${req.method} ${req.url}`);
  res.status(404).json({ error: 'Route not found', path: req.url });
});

// Global error handler (MUST BE THE VERY LAST MIDDLEWARE)
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    console.error('Unhandled API error:', err);
    if (res.headersSent) return;
    const status =
      typeof err === 'object' && err !== null
        ? 'status' in err && typeof (err as { status: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 'code' in err &&
              (err as { code?: unknown }).code === 'LIMIT_FILE_SIZE'
            ? 413
            : 500
        : 500;
    const message =
      err instanceof Error && err.message
        ? err.message
        : 'Internal server error.';
    res.status(status).json({ error: message });
  },
);

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Promise Rejection:', reason);
});

// Port binding for Render
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`ShopVault API listening on port ${PORT}`);
  console.info('[startup] Public app URL:', getPublicAppUrl());
  startReminderScheduler();
  ensureAdminExists().catch((err) => {
    console.error('Startup admin check error:', err);
  });
  ensureDefaultCategories().catch((err) => {
    console.error('Startup categories check error:', err);
  });
});
