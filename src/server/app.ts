import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { ensurePufV3Schema } from '../db/ensurePufSchema.ts';
import { validateEnvironment } from './env.ts';
import { csrfProtection } from './middleware/auth.ts';
import { errorHandler } from './middleware/errorHandler.ts';
import { createAuthRouter } from './routes/authRoutes.ts';
import adminRoutes from './routes/adminRoutes.ts';
import companyRoutes from './routes/companyRoutes.ts';
import custodyRoutes from './routes/custodyRoutes.ts';
import pufCompanyRoutes from './routes/pufCompanyRoutes.ts';
import customerRoutes, { publicProductRouter } from './routes/customerRoutes.ts';
import pufCustomerRoutes from './routes/pufCustomerRoutes.ts';
import type { GoogleTokenVerifier } from './auth/tokenService.ts';
import { isOriginAllowed } from './auth/originPolicy.ts';

let envChecked = false;

export interface CreateApiAppOptions {
  verifyGoogleIdToken?: GoogleTokenVerifier;
}

export function createApiApp(options: CreateApiAppOptions = {}) {
  if (!envChecked) {
    envChecked = true;
    const envCheck = validateEnvironment();
    for (const warning of envCheck.warnings) {
      console.warn(`[TrustMart Env] ${warning}`);
    }
    if (!envCheck.valid) {
      console.error(`[TrustMart Env Errors] ${envCheck.errors.join(' | ')}`);
    }
  }

  const app = express();
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    const reqOrigin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString();
    if (reqOrigin && isOriginAllowed(reqOrigin, host)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin.replace(/\/+$/, ''));
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With'
      );
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  app.use('/api', async (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    try {
      await ensurePufV3Schema();
      next();
    } catch (err) {
      next(err);
    }
  });

  app.use(
    helmet({
      frameguard: false,
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );

  const pufJsonParser = express.json({ limit: '12mb' });
  const standardJsonParser = express.json({ limit: '256kb' });
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/company/puf') || req.path.startsWith('/api/customer/puf')) {
      pufJsonParser(req, res, next);
      return;
    }
    standardJsonParser(req, res, next);
  });

  app.use(cookieParser());
  app.use(csrfProtection);

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication requests. Please try again later.' },
  });

  const verifyLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many verification attempts. Please wait a moment.' },
  });

  const custodyLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many custody handover requests. Please wait a moment.' },
  });

  app.get('/api/health', async (_req, res) => {
    try {
      await db.execute(sql`SELECT 1`);
      res.json({ status: 'ok', service: 'TrustMart', timestamp: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'degraded', service: 'TrustMart' });
    }
  });

  app.use('/api/auth', authLimiter, createAuthRouter({ verifyGoogleIdToken: options.verifyGoogleIdToken }));
  app.use('/api/admin', adminRoutes);
  app.use('/api/custody', custodyLimiter, custodyRoutes);
  app.use('/api/company/puf', pufCompanyRoutes);
  app.use('/api/company', companyRoutes);
  app.use('/api/products', publicProductRouter);
  app.use('/api/customer/verify', verifyLimiter);
  app.use('/api/customer/puf', verifyLimiter, pufCustomerRoutes);
  app.use('/api/customer', customerRoutes);

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  app.use(errorHandler);
  return app;
}
