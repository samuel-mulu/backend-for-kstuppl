import { randomUUID } from 'node:crypto';
import express, { Router } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { db } from './config/db.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { errorHandler, notFoundHandler } from './common/errors.js';
import { gatewayClient } from './common/gateway.js';
import { buildOpenApi } from './common/http.js';
import { apiLimiter } from './common/rate-limit.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { userRoutes, peopleRoutes } from './modules/users/users.routes.js';
import { taxonomyRoutes } from './modules/taxonomy/taxonomy.routes.js';
import { courseRoutes } from './modules/courses/courses.routes.js';
import { curriculumRoutes } from './modules/curriculum/curriculum.routes.js';
import { mediaRoutes } from './modules/media/media.routes.js';
import { pathRoutes } from './modules/paths/paths.routes.js';
import { learningRoutes } from './modules/learning/learning.routes.js';
import { assessmentRoutes } from './modules/assessments/assessments.routes.js';
import { assignmentRoutes } from './modules/assignments/assignments.routes.js';
import { commerceRoutes } from './modules/commerce/commerce.routes.js';
import { certificateRoutes } from './modules/certificates/certificates.routes.js';
import { engagementRoutes } from './modules/engagement/engagement.routes.js';
import { adminRoutes } from './modules/admin/admin.routes.js';
import { officeRoutes } from './modules/office/office.routes.js';
import { studentRoutes } from './modules/students/students.routes.js';
import { studentPaymentRoutes } from './modules/student-payments/student-payments.routes.js';
import { smsRoutes } from './modules/sms/sms.routes.js';
import { accountingRoutes } from './modules/accounting/accounting.routes.js';
import { realtimeRoutes } from './modules/realtime/realtime.routes.js';
import { classRoutes } from './modules/classes/classes.routes.js';
import { attendanceRoutes } from './modules/attendance/attendance.routes.js';
import { timeClockRoutes } from './modules/timeclock/timeclock.routes.js';
import { chatRoutes } from './modules/chat/chat.routes.js';
import { libraryRoutes } from './modules/library/library.routes.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  const trust = Number.isNaN(Number(env.TRUST_PROXY)) ? env.TRUST_PROXY : Number(env.TRUST_PROXY);
  app.set('trust proxy', trust);
  app.use(gatewayClient);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id = typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === '/health' },
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({ id: req.id, method: req.method, url: req.url.replace(/(token|trx_ref|tx_ref)=[^&]+/g, '$1=[redacted]').replace(/\/storage\/local\/[^/?]+/, '/storage/local/[token]') }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
    }),
  );
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));

  app.get('/health', (_req, res) => {
    res.json({ data: { status: 'ok' } });
  });
  app.get('/health/ready', async (_req, res) => {
    try {
      await db.$queryRaw`SELECT 1`;
      res.json({ data: { status: 'ready', database: 'ok' } });
    } catch {
      res.status(503).json({ error: { code: 'INTEGRATION_UNAVAILABLE', message: 'Database unavailable' } });
    }
  });

  const openapi = buildOpenApi(env.API_PUBLIC_URL);
  app.get('/docs/openapi.json', (_req, res) => {
    res.json(openapi);
  });
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi, { customSiteTitle: 'PERFECT KSTUPPL API' }));

  // Webhook signatures are computed over the exact bytes received, so that route keeps the raw body.
  app.use('/api/v1/payments/chapa/webhook', express.raw({ type: () => true, limit: '64kb' }));
  app.use('/api/v1', apiLimiter, express.json({ limit: '1mb' }));

  const api = Router();
  for (const routes of [authRoutes, userRoutes, peopleRoutes, taxonomyRoutes, courseRoutes, curriculumRoutes, mediaRoutes, pathRoutes, learningRoutes, assessmentRoutes, assignmentRoutes, commerceRoutes, certificateRoutes, engagementRoutes, adminRoutes, officeRoutes, studentRoutes, studentPaymentRoutes, smsRoutes, accountingRoutes, classRoutes, attendanceRoutes, timeClockRoutes, chatRoutes, libraryRoutes, realtimeRoutes]) {
    api.use(routes);
  }
  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
