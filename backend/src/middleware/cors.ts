import type { NextFunction, Request, Response } from 'express';

const PRODUCTION_DEFAULT_ORIGINS = ['https://visaguide.vis6ky.com'];
const DEV_DEFAULT_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://visaguide.vis6ky.com',
];

export interface CorsMiddlewareOptions {
  allowedOrigins?: readonly string[];
  isProduction?: boolean;
}

export function parseAllowedOrigins(rawEnv?: string, isProduction = false): string[] {
  const defaults = isProduction ? PRODUCTION_DEFAULT_ORIGINS : DEV_DEFAULT_ORIGINS;
  const parsed = (rawEnv ?? '')
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter((item) => item.length > 0 && item !== '*');

  return Array.from(new Set([...(parsed.length > 0 ? parsed : defaults)]));
}

export function createCorsMiddleware(options: CorsMiddlewareOptions = {}) {
  const isProduction = options.isProduction ?? process.env.NODE_ENV === 'production';
  const allowlist = new Set(
    options.allowedOrigins
      ? options.allowedOrigins.map((o) => o.trim().replace(/\/+$/, ''))
      : parseAllowedOrigins(process.env.CORS_ALLOWED_ORIGINS, isProduction)
  );

  return (req: Request, res: Response, next: NextFunction): void => {
    const originHeader = req.headers.origin;
    res.setHeader('Vary', 'Origin');

    if (!originHeader) {
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
      return;
    }

    const normalizedOrigin = originHeader.trim().replace(/\/+$/, '');
    if (!allowlist.has(normalizedOrigin)) {
      if (req.method === 'OPTIONS' || req.path.startsWith('/api/admin')) {
        res.status(403).json({
          error: 'Origin not permitted by CORS policy.',
        });
        return;
      }
      next();
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', normalizedOrigin);
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PUT, PATCH, DELETE, OPTIONS'
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With'
    );
    res.setHeader('Access-Control-Max-Age', '600');

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  };
}
