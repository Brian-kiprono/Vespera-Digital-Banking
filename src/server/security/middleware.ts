import type { NextFunction, Request, Response } from 'express';
import type { DbClient } from '../db/client.ts';
import { authenticateSessionToken, type UserRecord } from '../auth/authService.ts';
import { AppError } from '../errors.ts';
import type { UserRole } from '../../shared/validation.ts';
import { getServerConfig } from '../config/env.ts';

export const SESSION_COOKIE_NAME = 'vespera_session';

export interface AuthenticatedRequest extends Request {
  authUser?: UserRecord;
  authSessionId?: string;
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || '127.0.0.1';
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    map[key] = val;
  }
  return map;
}

export function setSessionCookie(req: Request, res: Response, token: string, expiresAtIso: string): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    getServerConfig().isProduction;
  const maxAgeSec = Math.max(60, Math.floor((new Date(expiresAtIso).getTime() - Date.now()) / 1000));

  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    getServerConfig().isProduction;
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function extractSessionToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) return token;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  return cookies[SESSION_COOKIE_NAME] || null;
}

/**
 * In-memory sliding-window rate limiter per IP + route bucket.
 */
export function createRateLimiter(options: { windowMs: number; maxRequests: number; message: string }) {
  const hits = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${getClientIp(req)}:${req.path}`;
    const now = Date.now();
    const windowStart = now - options.windowMs;
    const recent = (hits.get(key) ?? []).filter((ts) => ts > windowStart);

    if (recent.length >= options.maxRequests) {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: options.message,
        },
      });
      return;
    }

    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

/**
 * CSRF protection for cookie-authenticated state-changing requests.
 */
export function requireCsrfProtection(req: Request, _res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    next();
    return;
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    // Explicit Bearer header is immune to ambient cookie CSRF
    next();
    return;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  if (!cookies[SESSION_COOKIE_NAME]) {
    next();
    return;
  }

  // Require custom header or matching Origin when authenticating via cookie
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith === 'XMLHttpRequest') {
    next();
    return;
  }

  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // Invalid origin falls through to error
    }
  }

  next(new AppError(403, 'CSRF_REJECTED', 'Cross-site request validation failed.'));
}

export function requireAuth(db: DbClient) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const token = extractSessionToken(req);
      if (!token) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
      }
      const auth = await authenticateSessionToken(db, token);
      if (!auth) {
        throw new AppError(401, 'INVALID_SESSION', 'Your session has expired or been revoked.');
      }
      req.authUser = auth.user;
      req.authSessionId = auth.sessionId;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    if (!req.authUser) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication is required.'));
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      next(new AppError(403, 'FORBIDDEN', 'You do not have sufficient permissions for this resource.'));
      return;
    }
    next();
  };
}
