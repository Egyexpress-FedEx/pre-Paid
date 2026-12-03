import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express, { type ErrorRequestHandler } from 'express';
import { STATUS_CODES } from 'node:http';
import { basename, join } from 'node:path';
import { customerUrlWorks } from './app/bases/baseurl-customer';

const browserDistFolder = join(import.meta.dirname, '../browser');

const app = express();
const angularApp = new AngularNodeAppEngine();
const apiOrigin = new URL(customerUrlWorks.custUrl).origin;
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "frame-src 'self' blob:",
  "form-action 'self'",
  // Angular prerendering and event replay use inline scripts and styles.
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  `connect-src 'self' ${apiOrigin}`,
].join('; ');

app.disable('x-powered-by');
app.use((_request, response, next) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.setHeader('Content-Security-Policy', contentSecurityPolicy);
  next();
});

/**
 * Serve static files from /browser
 */
app.use(
  express.static(browserDistFolder, {
    index: false,
    redirect: false,
    setHeaders: (response, path) => {
      const fileName = basename(path);
      const isHtml = fileName.endsWith('.html');
      const fingerprinted = /-[A-Z0-9]{8}\.[a-z0-9]+$/.test(fileName);
      response.setHeader('Cache-Control', fingerprinted
        ? 'public, max-age=31536000, immutable'
        : isHtml ? 'no-store' : 'no-cache');
    },
  }),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use((req, res, next) => {
  angularApp
    .handle(req)
    .then((response) => {
      if (!response) return next();
      if (response.headers.get('Content-Type')?.includes('text/html')) {
        response.headers.set('Cache-Control', 'no-store');
      }
      return writeResponseToNodeResponse(response, res);
    })
    .catch(next);
});

const handleError: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  const status = error?.status ?? error?.statusCode;
  const code = Number.isInteger(status) && status >= 400 && status < 600 ? status : 500;
  if (code >= 500) console.error('Portal request failed', error);
  response.status(code).set('Cache-Control', 'no-store').type('text/plain')
    .send(STATUS_CODES[code] ?? 'Request failed');
};
app.use(handleError);

/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 * The server listens on the port defined by the `PORT` environment variable, or defaults to 4000.
 */
if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, (error) => {
    if (error) {
      throw error;
    }

    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

/**
 * Request handler used by the Angular CLI (for dev-server and during build) or Firebase Cloud Functions.
 */
export const reqHandler = createNodeRequestHandler(app);
