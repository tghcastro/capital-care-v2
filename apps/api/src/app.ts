/**
 * Express application
 *
 * Composition root: wires Express and mounts module routers.
 * No business logic lives here — all logic is in modules.
 */

import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { pino } from 'pino';
import { createIdentityRouters, type IdentityLogger } from '@capital-care/identity';
import { createLedgerRouters, type LedgerLogger } from '@capital-care/ledger';
import { createErrorHandler, type ErrorLogger } from './middleware/error-handler.js';
import { requireUser } from './middleware/require-user.js';

/** The app's logger: business and audit records from the modules, and unexpected errors. */
export type AppLogger = LedgerLogger & IdentityLogger & ErrorLogger;

/** Client routes of the web app, answered with index.html (plan door 7). Listed, never a catch-all. */
const WEB_CLIENT_ROUTES = ['/sign-in', '/settings/password'];

export function createApp(options: { logger?: AppLogger } = {}): express.Express {
  // Structured JSON logs on stdout (docs/tech/definitions/logging.md). Tests pass their own logger.
  const logger = options.logger ?? pino();
  const app = express();

  // Middleware
  // Security headers (helmet defaults, see docs/tech/definitions/security.md). First, so every
  // response carries them: routes, static files and errors.
  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));

  // Health check
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Identity first: its configuration (AUTH_JWT_SECRET, lifetimes) is checked at startup.
  const { authRouter, verifyAccessToken } = createIdentityRouters({ logger });
  app.use('/auth', authRouter);

  // Mount routers from modules/ledger. Every data route needs a valid access token.
  const { categoryRouter, accountRouter, transactionRouter } = createLedgerRouters({ logger });
  const signedIn = requireUser(verifyAccessToken);
  app.use('/categories', signedIn, categoryRouter);
  app.use('/accounts', signedIn, accountRouter);
  app.use('/transactions', signedIn, transactionRouter);

  // Built web app (same origin as the API). Registered after the API routers so it never
  // shadows them. Served only when WEB_DIST_PATH is set.
  const webDistPath = process.env.WEB_DIST_PATH;
  if (webDistPath) {
    const root = path.resolve(webDistPath);
    app.use(
      express.static(root, {
        setHeaders: (res, filePath) => {
          const relative = path.relative(root, filePath).split(path.sep);
          if (relative[0] === 'assets') {
            // Vite hashes asset file names, so their content never changes under one URL.
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (relative.join('/') === 'index.html') {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    // The web app's client routes load the same page; any other unknown path still answers 404.
    app.get(WEB_CLIENT_ROUTES, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(root, 'index.html'));
    });
  }

  // Error handling middleware (last in the chain)
  app.use(createErrorHandler(logger));

  return app;
}
