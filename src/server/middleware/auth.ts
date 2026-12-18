import type { Request, Response, NextFunction } from 'express';
import { eq, and, gt } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { sessions, users, companyProfiles } from '../../db/schema.ts';
import { hashSessionToken } from '../crypto/cryptoService.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';

export const SESSION_COOKIE_NAME = 'tm_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: 'COMPANY' | 'CUSTOMER';
  companyProfile: {
    id: string;
    companyName: string;
    companyDescription: string;
  } | null;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
  sessionTokenHash?: string;
}

export function isSecureRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') {
    return true;
  }
  return req.secure;
}

export function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function parseAllowedOrigins(): string[] {
  const raw = process.env.FRONTEND_ORIGIN || '';
  return raw
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    next();
    return;
  }

  // Bearer token requests are not vulnerable to ambient cookie CSRF
  if (req.headers.authorization?.startsWith('Bearer ')) {
    next();
    return;
  }

  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
  const allowedOrigins = parseAllowedOrigins();

  if (origin) {
    const normalizedOrigin = origin.replace(/\/+$/, '');
    const explicitlyAllowed = allowedOrigins.includes(normalizedOrigin);

    if (!explicitlyAllowed) {
      try {
        const originHost = new URL(origin).host;
        if (host && originHost !== host) {
          res.status(403).json({ error: 'CSRF validation failed: origin mismatch' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'CSRF validation failed: invalid origin' });
        return;
      }
    }
  }

  const secFetchSite = req.headers['sec-fetch-site'];
  const requestedWith = req.headers['x-requested-with'];
  if (secFetchSite === 'cross-site' && requestedWith !== 'TrustMart-Client') {
    res.status(403).json({ error: 'CSRF validation failed: cross-site mutation blocked' });
    return;
  }

  next();
}

export async function resolveAuthUser(req: AuthRequest): Promise<AuthenticatedUser | null> {
  const rawCookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof rawCookieToken === 'string' && rawCookieToken.length > 0) {
    const tokenHash = hashSessionToken(rawCookieToken);
    const now = new Date();
    const sessionRows = await db
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        companyId: companyProfiles.id,
        companyName: companyProfiles.companyName,
        companyDescription: companyProfiles.companyDescription,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .leftJoin(companyProfiles, eq(companyProfiles.userId, users.id))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
      .limit(1);

    if (sessionRows.length > 0) {
      const row = sessionRows[0];
      req.sessionTokenHash = tokenHash;
      return {
        id: row.userId,
        name: row.name,
        email: row.email,
        role: row.role,
        companyProfile: row.companyId
          ? {
              id: row.companyId,
              companyName: row.companyName!,
              companyDescription: row.companyDescription || '',
            }
          : null,
      };
    }
  }

  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ') && adminAuth) {
    const idToken = authHeader.slice('Bearer '.length).trim();
    if (idToken) {
      try {
        const decoded = await adminAuth.verifyIdToken(idToken);
        const userRows = await db
          .select({
            userId: users.id,
            name: users.name,
            email: users.email,
            role: users.role,
            companyId: companyProfiles.id,
            companyName: companyProfiles.companyName,
            companyDescription: companyProfiles.companyDescription,
          })
          .from(users)
          .leftJoin(companyProfiles, eq(companyProfiles.userId, users.id))
          .where(eq(users.firebaseUid, decoded.uid))
          .limit(1);

        if (userRows.length > 0) {
          const row = userRows[0];
          return {
            id: row.userId,
            name: row.name,
            email: row.email,
            role: row.role,
            companyProfile: row.companyId
              ? {
                  id: row.companyId,
                  companyName: row.companyName!,
                  companyDescription: row.companyDescription || '',
                }
              : null,
          };
        }
      } catch {
        return null;
      }
    }
  }

  return null;
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await resolveAuthUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    req.authUser = user;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireCompany(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.authUser.role !== 'COMPANY' || !req.authUser.companyProfile) {
    res.status(403).json({ error: 'Access denied. Company manufacturer account required.' });
    return;
  }
  next();
}

export function requireCustomer(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.authUser.role !== 'CUSTOMER') {
    res.status(403).json({ error: 'Access denied. Customer account required.' });
    return;
  }
  next();
}
