import { eq, and, isNull, gt } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { sessions, companyMemberships } from '../../db/schema.ts';
import { generateOpaqueToken, digestOpaqueToken } from './tokenService.ts';
import type { PortalKind, V4Role } from '../../shared/authRoles.ts';

import {
  getIdentitySessionMinutes,
  getStaffIdleMinutes,
  getStaffAbsoluteHours,
  getCustomerSessionDays,
} from '../config.ts';

export function getIdentitySessionTtlMs(): number {
  return getIdentitySessionMinutes() * 60 * 1000;
}

export function getStaffIdleTtlMs(): number {
  return getStaffIdleMinutes() * 60 * 1000;
}

export function getStaffAbsoluteTtlMs(): number {
  return getStaffAbsoluteHours() * 60 * 60 * 1000;
}

export function getCustomerSessionTtlMs(): number {
  return getCustomerSessionDays() * 24 * 60 * 60 * 1000;
}

export interface CreateSessionOptions {
  userId: string;
  portal: PortalKind;
  isIdentityOnly: boolean;
  activeRole?: V4Role | null;
  activeCompanyId?: string | null;
  activeFacilityId?: string | null;
  membershipId?: string | null;
  membershipVersion?: number | null;
  now?: Date;
}

export interface CreatedSession {
  rawToken: string;
  tokenHash: string;
  expiresAt: Date;
  maxAgeSeconds: number;
}

export function computeSessionExpiry(
  options: Pick<CreateSessionOptions, 'isIdentityOnly' | 'activeRole'>,
  now: Date
): Date {
  if (options.isIdentityOnly || !options.activeRole) {
    return new Date(now.getTime() + getIdentitySessionTtlMs());
  }
  if (options.activeRole === 'CUSTOMER') {
    return new Date(now.getTime() + getCustomerSessionTtlMs());
  }
  return new Date(now.getTime() + getStaffAbsoluteTtlMs());
}

export function isSessionIdleExpired(
  lastSeenAt: Date,
  activeRole: V4Role | null,
  isIdentityOnly: boolean,
  now: Date
): boolean {
  if (isIdentityOnly || !activeRole || activeRole === 'CUSTOMER') {
    return false;
  }
  return now.getTime() - lastSeenAt.getTime() > getStaffIdleTtlMs();
}

export async function createDbSession(options: CreateSessionOptions): Promise<CreatedSession> {
  const now = options.now ?? new Date();
  const rawToken = generateOpaqueToken(32);
  const tokenHash = digestOpaqueToken(rawToken);
  const expiresAt = computeSessionExpiry(options, now);

  await db.insert(sessions).values({
    tokenHash,
    userId: options.userId,
    portal: options.portal,
    activeRole: options.activeRole ?? null,
    activeCompanyId: options.activeCompanyId ?? null,
    activeFacilityId: options.activeFacilityId ?? null,
    membershipId: options.membershipId ?? null,
    membershipVersion: options.membershipVersion ?? null,
    isIdentityOnly: options.isIdentityOnly ? 1 : 0,
    lastSeenAt: now,
    revokedAt: null,
    revokedReason: null,
    expiresAt,
  });

  return {
    rawToken,
    tokenHash,
    expiresAt,
    maxAgeSeconds: Math.max(60, Math.floor((expiresAt.getTime() - now.getTime()) / 1000)),
  };
}

export async function revokeSessionByHash(tokenHash: string, reason: string): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: new Date(), revokedReason: reason })
    .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)));
}

export async function revokeAllUserSessions(userId: string, reason: string): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: new Date(), revokedReason: reason })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}

export async function revokeSessionsByMembership(
  membershipId: string,
  reason: string
): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: new Date(), revokedReason: reason })
    .where(and(eq(sessions.membershipId, membershipId), isNull(sessions.revokedAt)));
}

export async function rotateSession(
  oldTokenHash: string | undefined,
  options: CreateSessionOptions
): Promise<CreatedSession> {
  if (oldTokenHash) {
    await revokeSessionByHash(oldTokenHash, 'ROTATED');
  }
  return createDbSession(options);
}

export async function touchSessionLastSeen(tokenHash: string, now = new Date()): Promise<void> {
  await db
    .update(sessions)
    .set({ lastSeenAt: now })
    .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt), gt(sessions.expiresAt, now)));
}

export async function fetchUserActiveMemberships(userId: string) {
  return db
    .select({
      membershipId: companyMemberships.id,
      companyId: companyMemberships.companyId,
      role: companyMemberships.role,
      facilityId: companyMemberships.facilityId,
      status: companyMemberships.status,
      version: companyMemberships.version,
    })
    .from(companyMemberships)
    .where(
      and(eq(companyMemberships.userId, userId), eq(companyMemberships.status, 'ACTIVE'))
    );
}
