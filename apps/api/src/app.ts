import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import type { AppConfig } from './config/env.js';
import type { VozAviraRepository } from './repositories/types.js';
import type { AuthVerifier } from './services/authVerifier.js';
import { AuthService } from './services/authService.js';
import { ProfileService } from './services/profileService.js';
import { HospitalService } from './services/hospitalService.js';
import { DoctorService } from './services/doctorService.js';
import { AdminService } from './services/adminService.js';
import { HospitalApplicationService } from './services/hospitalApplicationService.js';
import { HospitalLifecycleService } from './services/hospitalLifecycleService.js';
import { DepartmentService } from './services/departmentService.js';
import { StaffService } from './services/staffService.js';
import { StaffInvitationService } from './services/staffInvitationService.js';
import type { Logger } from './utils/logger.js';
import { ERROR_CODES } from '@vozavira/shared';
import { AppError, normalizeError, sendError } from './utils/errors.js';
import { createApiRouter } from './routes/index.js';

export interface CreateAppDeps {
  config: AppConfig;
  repo: VozAviraRepository;
  authVerifier: AuthVerifier;
  logger: Logger;
}

const CORRELATION_RE = /^[A-Za-z0-9-]{8,64}$/;

/**
 * Application factory with dependency injection. Production wires Prisma +
 * Firebase Admin; tests wire an in-memory repository + deterministic token
 * verifier. No environment-based auth bypass exists in either path.
 */
export function createApp(deps: CreateAppDeps) {
  const { config, repo, authVerifier, logger } = deps;
  const app = express();
  app.disable('x-powered-by');
  if (config.isProduction) app.set('trust proxy', 1);

  // Correlation id: accept a well-formed client value or mint one. Every
  // response and audit entry carries it for end-to-end traceability.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const incoming = req.headers['x-correlation-id'];
    req.correlationId =
      typeof incoming === 'string' && CORRELATION_RE.test(incoming) ? incoming : randomUUID();
    res.setHeader('x-correlation-id', req.correlationId);
    next();
  });

  // Frame/HSTS values aligned with apps/api/vercel.json edge headers so the
  // function and the platform never emit conflicting duplicates (D0.1).
  app.use(
    helmet({
      frameguard: { action: 'deny' },
      hsts: { maxAge: 63_072_000, includeSubDomains: true, preload: true },
    }),
  );
  // Authenticated clinical-workspace data must never sit in a shared cache
  // (CDN/proxy) or browser back-forward cache after sign-out (D0 §29). The
  // API has no public cacheable responses, so `no-store` applies globally,
  // including errors and health/ready. Health checks don't need caching.
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || config.corsAllowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: false,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Correlation-Id'],
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  const limiter = rateLimit({
    windowMs: config.rateLimitWindowMs,
    limit: config.rateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: (req) => req.path === '/api/v1/health' || req.path === '/api/v1/ready',
    handler: (req: Request, res: Response) => {
      sendError(
        res,
        new AppError(
          429,
          ERROR_CODES.RATE_LIMITED,
          'Too many requests. Please slow down and retry shortly.',
        ),
        req.correlationId ?? 'unknown',
      );
    },
  });
  app.use('/api', limiter);

  // Structured request logging WITHOUT bodies/headers (redaction-safe).
  app.use((req: Request, res: Response, next: NextFunction) => {
    const started = Date.now();
    res.on('finish', () => {
      logger.info(
        {
          correlationId: req.correlationId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Date.now() - started,
        },
        'request',
      );
    });
    next();
  });

  app.get('/', (_req, res) => {
    res.json({ service: 'VozAvira API', version: '0.1.0', docs: '/api/v1/openapi.json' });
  });

  const services = {
    authService: new AuthService(repo, logger),
    profileService: new ProfileService(repo, logger),
    hospitalService: new HospitalService(repo, logger),
    doctorService: new DoctorService(repo, logger),
    adminService: new AdminService(repo, logger),
    hospitalApplicationService: new HospitalApplicationService(repo, logger),
    hospitalLifecycleService: new HospitalLifecycleService(repo, logger),
    departmentService: new DepartmentService(repo, logger),
    staffService: new StaffService(repo, logger),
    staffInvitationService: new StaffInvitationService(repo, logger, config.staffInvitationTtlMs),
  };
  app.use('/api/v1', createApiRouter({ config, repo, authVerifier, services }));

  app.use((_req: Request, res: Response) => {
    sendError(
      res,
      new AppError(404, ERROR_CODES.NOT_FOUND, 'The requested route does not exist.'),
      _req.correlationId ?? 'unknown',
    );
  });

  // Centralized error handling: safe client envelope, detailed server log.
  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    const correlationId = req.correlationId ?? 'unknown';
    const maybeSyntax = error as { type?: string; status?: number } | null;
    let appError: AppError;
    if (maybeSyntax && maybeSyntax.type === 'entity.parse.failed') {
      appError = new AppError(
        400,
        ERROR_CODES.VALIDATION_FAILED,
        'Request body is not valid JSON.',
      );
    } else if (maybeSyntax && maybeSyntax.type === 'entity.too.large') {
      appError = new AppError(413, ERROR_CODES.VALIDATION_FAILED, 'Request body is too large.');
    } else {
      appError = normalizeError(error);
    }
    if (appError.status >= 500) {
      logger.error({ err: error, correlationId, path: req.path }, 'Unhandled API error');
    } else {
      logger.warn(
        { correlationId, path: req.path, code: appError.code, status: appError.status },
        'API request rejected',
      );
    }
    if (!res.headersSent) sendError(res, appError, correlationId);
  });

  return app;
}
