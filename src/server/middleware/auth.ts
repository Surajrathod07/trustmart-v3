import type { Request, Response, NextFunction } from 'express';
import { eq, and, gt, isNull } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  sessions,
  users,
  companyProfiles,
  companyMemberships,
  facilities,
} from '../../db/schema.ts';
import { digestOpaqueToken } from '../auth/tokenService.ts';
import {
  isSessionIdleExpired,
  revokeSessionByHash,
  touchSessionLastSeen,
} from '../auth/sessionService.ts';
import { isSchemaMissingError } from '../auth/schemaError.ts';
import { isOriginAllowed } from '../auth/originPolicy.ts';
import {
  authorizeAction,
  type AuthzAction,
  type PolicyResource,
  type PolicySubject,
} from '../auth/policyEngine.ts';
import type {
  MembershipStatus,
  PortalKind,
  UserStatus,
  V4Role,
} from '../../shared/authRoles.ts';

export const SESSION_COOKIE_NAME = 'tm_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  status: UserStatus;
  /** Legacy compatibility field reflecting active portal/role. */
  role: 'COMPANY' | 'CUSTOMER';
  /** V4 authoritative context */
  portal: PortalKind;
  isIdentityOnly: boolean;
  activeRole: V4Role | null;
  activeCompanyId: string | null;
  activeFacilityId: string | null;
  activeFacilityName: string | null;
  activeFacilityCode: string | null;
  membershipId: string | null;
  membershipStatus: MembershipStatus | null;
  membershipVersion: number | null;
  companyProfile: {
    id: string;
    companyName: string;
    companyDescription: string;
  } | null;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
  policySubject?: PolicySubject;
  sessionTokenHash?: string;
  v4SchemaMissing?: boolean;
}

let loggedMissingV4SchemaWarning = false;

export function isSecureRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') {
    return true;
  }
  return req.secure;
}

export function setSessionCookie(
  req: Request,
  res: Response,
  rawToken: string,
  maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000)
): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    `Max-Age=${Math.max(60, Math.floor(maxAgeSeconds))}`,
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

export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    next();
    return;
  }

  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString();

  if (origin && !isOriginAllowed(origin, host)) {
    res.status(403).json({ error: 'CSRF validation failed: origin mismatch' });
    return;
  }

  const secFetchSite = req.headers['sec-fetch-site'];
  const requestedWith = req.headers['x-requested-with'];
  if (secFetchSite === 'cross-site' && requestedWith !== 'TrustMart-Client') {
    res.status(403).json({ error: 'CSRF validation failed: cross-site mutation blocked' });
    return;
  }

  next();
}

export function buildPolicySubjectFromAuthUser(
  user: AuthenticatedUser,
  sessionMembershipVersion: number | null,
  sessionRevoked = false
): PolicySubject {
  return {
    userId: user.id,
    userStatus: user.status,
    emailVerified: user.emailVerified,
    portal: user.portal,
    isIdentityOnly: user.isIdentityOnly,
    activeRole: user.activeRole,
    activeCompanyId: user.activeCompanyId,
    activeFacilityId: user.activeFacilityId,
    membershipId: user.membershipId,
    membershipStatus: user.membershipStatus,
    membershipVersion: user.membershipVersion,
    sessionMembershipVersion,
    sessionRevoked,
  };
}

/**
 * Resolves the authenticated session from the opaque HttpOnly cookie ONLY.
 * Re-validates user status, revocation, idle timeout, and active company membership version on every request.
 */
export async function resolveAuthUser(req: AuthRequest): Promise<AuthenticatedUser | null> {
  const rawCookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof rawCookieToken !== 'string' || rawCookieToken.length === 0) {
    return null;
  }

  const tokenHash = digestOpaqueToken(rawCookieToken);
  const now = new Date();

  let rows;
  try {
    rows = await db
      .select({
        sessionId: sessions.id,
        userId: users.id,
        name: users.name,
        email: users.email,
        userStatus: users.status,
        emailVerifiedAt: users.emailVerifiedAt,
        legacyDemo: users.legacyDemo,
        portal: sessions.portal,
        activeRole: sessions.activeRole,
        activeCompanyId: sessions.activeCompanyId,
        activeFacilityId: sessions.activeFacilityId,
        membershipId: sessions.membershipId,
        sessionMembershipVersion: sessions.membershipVersion,
        isIdentityOnly: sessions.isIdentityOnly,
        lastSeenAt: sessions.lastSeenAt,
        revokedAt: sessions.revokedAt,
        companyName: companyProfiles.companyName,
        companyDescription: companyProfiles.companyDescription,
        membershipStatus: companyMemberships.status,
        membershipVersion: companyMemberships.version,
        membershipCompanyId: companyMemberships.companyId,
        membershipRole: companyMemberships.role,
        membershipFacilityId: companyMemberships.facilityId,
        facilityName: facilities.name,
        facilityCode: facilities.code,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .leftJoin(companyProfiles, eq(sessions.activeCompanyId, companyProfiles.id))
      .leftJoin(companyMemberships, eq(sessions.membershipId, companyMemberships.id))
      .leftJoin(facilities, eq(sessions.activeFacilityId, facilities.id))
      .where(
        and(
          eq(sessions.tokenHash, tokenHash),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, now)
        )
      )
      .limit(1);
  } catch (err) {
    if (isSchemaMissingError(err)) {
      req.v4SchemaMissing = true;
      if (!loggedMissingV4SchemaWarning) {
        loggedMissingV4SchemaWarning = true;
        console.warn(
          '[TrustMart V4 Auth] Connected database is missing V4 auth tables/columns (apply drizzle/0002_trustmart_v4_auth_rbac.sql). Failing closed until migrated.'
        );
      }
      return null;
    }
    throw err;
  }

  if (rows.length === 0) {
    return null;
  }

  const row = rows[0];

  // Legacy demo accounts must NEVER hold active authenticated sessions in V4
  if (row.legacyDemo === 1) {
    await revokeSessionByHash(tokenHash, 'LEGACY_DEMO_BLOCKED');
    return null;
  }

  // Suspended or disabled accounts lose access immediately
  if (row.userStatus !== 'ACTIVE') {
    await revokeSessionByHash(tokenHash, 'USER_INACTIVE');
    return null;
  }

  const isIdentityOnly = row.isIdentityOnly === 1 || !row.activeRole;
  const activeRole = row.activeRole ?? null;
  const portal: PortalKind = row.portal === 'COMPANY' ? 'COMPANY' : 'CUSTOMER';

  // Enforce idle timeout for staff sessions
  if (isSessionIdleExpired(row.lastSeenAt, activeRole, isIdentityOnly, now)) {
    await revokeSessionByHash(tokenHash, 'STAFF_IDLE_TIMEOUT');
    return null;
  }

  // Staff sessions must still match an ACTIVE membership with unchanged version
  if (!isIdentityOnly && activeRole && activeRole !== 'CUSTOMER') {
    const validMembership =
      Boolean(row.membershipId) &&
      row.membershipStatus === 'ACTIVE' &&
      row.membershipRole === activeRole &&
      row.membershipCompanyId === row.activeCompanyId &&
      row.membershipVersion === row.sessionMembershipVersion;

    if (!validMembership) {
      await revokeSessionByHash(tokenHash, 'MEMBERSHIP_INVALIDATED');
      return null;
    }
  }

  req.sessionTokenHash = tokenHash;

  // Throttle last_seen_at DB writes to once per minute to limit write churn
  if (now.getTime() - row.lastSeenAt.getTime() > 60_000) {
    void touchSessionLastSeen(tokenHash, now).catch(() => undefined);
  }

  const authUser: AuthenticatedUser = {
    id: row.userId,
    name: row.name,
    email: row.email,
    emailVerified: row.emailVerifiedAt !== null,
    status: row.userStatus,
    role: portal === 'COMPANY' ? 'COMPANY' : 'CUSTOMER',
    portal,
    isIdentityOnly,
    activeRole,
    activeCompanyId: row.activeCompanyId ?? null,
    activeFacilityId: row.activeFacilityId ?? null,
    activeFacilityName: row.facilityName ?? null,
    activeFacilityCode: row.facilityCode ?? null,
    membershipId: row.membershipId ?? null,
    membershipStatus: row.membershipStatus ?? null,
    membershipVersion: row.membershipVersion ?? null,
    companyProfile:
      row.activeCompanyId && row.companyName
        ? {
            id: row.activeCompanyId,
            companyName: row.companyName,
            companyDescription: row.companyDescription || '',
          }
        : null,
  };

  req.policySubject = buildPolicySubjectFromAuthUser(
    authUser,
    row.sessionMembershipVersion ?? null,
    false
  );

  return authUser;
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await resolveAuthUser(req);
    if (!user) {
      res.status(401).json({
        error: 'Authentication required. Please sign in with Google.',
        code: 'UNAUTHENTICATED',
      });
      return;
    }
    req.authUser = user;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireAction(
  action: AuthzAction,
  getResource?: (req: AuthRequest) => PolicyResource
) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const resource = getResource ? getResource(req) : {};
    const decision = authorizeAction(req.policySubject, action, resource);
    if (!decision.allowed) {
      res.status(decision.statusCode).json({
        error: decision.reason,
        code: decision.code,
      });
      return;
    }
    next();
  };
}

export function requireCompany(req: AuthRequest, res: Response, next: NextFunction): void {
  const decision = authorizeAction(req.policySubject, 'company:dashboard:read');
  if (!decision.allowed || !req.authUser?.companyProfile) {
    res.status(decision.allowed ? 403 : decision.statusCode).json({
      error: decision.allowed
        ? 'An active approved company role is required.'
        : decision.reason,
      code: decision.allowed ? 'NO_ACTIVE_MEMBERSHIP' : decision.code,
    });
    return;
  }
  next();
}

export function requireCustomer(req: AuthRequest, res: Response, next: NextFunction): void {
  const decision = authorizeAction(req.policySubject, 'customer:dashboard:read');
  if (!decision.allowed) {
    res.status(decision.statusCode).json({
      error: decision.reason,
      code: decision.code,
    });
    return;
  }
  next();
}
