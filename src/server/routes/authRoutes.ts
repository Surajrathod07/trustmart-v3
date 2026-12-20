import { Router } from 'express';
import { z } from 'zod';
import { and, eq, desc } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  users,
  userIdentities,
  companyProfiles,
  companyMemberships,
  companyApplications,
  companyInvitations,
  facilities,
} from '../../db/schema.ts';
import {
  AuthRequest,
  SESSION_COOKIE_NAME,
  requireAuth,
  resolveAuthUser,
  setSessionCookie,
  clearSessionCookie,
} from '../middleware/auth.ts';
import { isSchemaMissingError } from '../auth/schemaError.ts';
import {
  verifyGoogleIdToken,
  digestOpaqueToken,
  emailsMatchExact,
  normalizeExactEmail,
  IdentityVerificationError,
  type GoogleTokenVerifier,
} from '../auth/tokenService.ts';
import {
  createDbSession,
  rotateSession,
  revokeSessionByHash,
} from '../auth/sessionService.ts';
import { recordAccessAuditEvent } from '../auth/auditService.ts';
import {
  CHECKPOINT_ROLES,
  getRolePortal,
  type V4Role,
} from '../../shared/authRoles.ts';

const googleSignInSchema = z.object({
  idToken: z.string().min(40).max(16384),
  portal: z.enum(['COMPANY', 'CUSTOMER']),
  preferredCheckpoint: z.enum(['CP1', 'CP2', 'CP3', 'CP4']).optional(),
});

const activateScopeSchema = z.object({
  portal: z.enum(['COMPANY', 'CUSTOMER']),
  membershipId: z.string().uuid().optional(),
  role: z.enum(['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN', 'CUSTOMER']).optional(),
});

const companyApplicationSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  companyDescription: z.string().trim().max(500).optional().default(''),
  requestedCheckpoint: z.enum(['CP1', 'CP2', 'CP3', 'CP4']).optional().default('CP1'),
});

const acceptInviteSchema = z.object({
  inviteToken: z.string().trim().min(20).max(256),
});

async function loadUserScopes(userId: string) {
  const rows = await db
    .select({
      membershipId: companyMemberships.id,
      companyId: companyMemberships.companyId,
      companyName: companyProfiles.companyName,
      companyDescription: companyProfiles.companyDescription,
      role: companyMemberships.role,
      facilityId: companyMemberships.facilityId,
      facilityCode: facilities.code,
      facilityName: facilities.name,
      status: companyMemberships.status,
      version: companyMemberships.version,
    })
    .from(companyMemberships)
    .innerJoin(companyProfiles, eq(companyMemberships.companyId, companyProfiles.id))
    .leftJoin(facilities, eq(companyMemberships.facilityId, facilities.id))
    .where(and(eq(companyMemberships.userId, userId), eq(companyMemberships.status, 'ACTIVE')));

  return rows.map((row) => ({
    membershipId: row.membershipId,
    companyId: row.companyId,
    companyName: row.companyName,
    companyDescription: row.companyDescription || '',
    role: row.role,
    facilityId: row.facilityId,
    facilityCode: row.facilityCode,
    facilityName: row.facilityName,
    version: row.version,
  }));
}

async function loadPendingApplications(userId: string) {
  return db
    .select({
      id: companyApplications.id,
      companyName: companyApplications.companyName,
      companyDescription: companyApplications.companyDescription,
      requestedCheckpoint: companyApplications.requestedCheckpoint,
      status: companyApplications.status,
      createdAt: companyApplications.createdAt,
      reviewNote: companyApplications.reviewNote,
    })
    .from(companyApplications)
    .where(eq(companyApplications.applicantUserId, userId))
    .orderBy(desc(companyApplications.createdAt));
}

function buildAuthResponseUser(user: NonNullable<AuthRequest['authUser']>) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    status: user.status,
    role: user.role,
    portal: user.portal,
    isIdentityOnly: user.isIdentityOnly,
    activeRole: user.activeRole,
    activeCompanyId: user.activeCompanyId,
    activeFacilityId: user.activeFacilityId,
    activeFacilityCode: user.activeFacilityCode,
    activeFacilityName: user.activeFacilityName,
    membershipId: user.membershipId,
    membershipVersion: user.membershipVersion,
    companyProfile: user.companyProfile,
  };
}

export interface AuthRouterDeps {
  verifyGoogleIdToken?: GoogleTokenVerifier;
}

export function createAuthRouter(deps: AuthRouterDeps = {}) {
  const router = Router();
  const verifyToken: GoogleTokenVerifier = deps.verifyGoogleIdToken ?? verifyGoogleIdToken;

  // --- Legacy password / public registration / unhardened firebase routes disabled ---
  const legacyDisabled = (_req: AuthRequest, res: import('express').Response) => {
    res.status(410).json({
      error:
        'Legacy password, public staff registration, and demo login endpoints are permanently disabled. Please continue with Google.',
      code: 'LEGACY_AUTH_DISABLED',
    });
  };

  router.post('/login', legacyDisabled);
  router.post('/company/register', legacyDisabled);
  router.post('/customer/register', legacyDisabled);
  router.post('/firebase', legacyDisabled);

  // --- Real Google Sign-In ---
  router.post('/google', async (req: AuthRequest, res, next) => {
    try {
      const parsed = googleSignInSchema.parse(req.body);

      let verified;
      try {
        verified = await verifyToken(parsed.idToken);
      } catch (err) {
        if (err instanceof IdentityVerificationError) {
          await recordAccessAuditEvent({
            action: 'AUTH_GOOGLE_SIGNIN',
            outcome: 'DENIED',
            metadata: { code: err.code, portal: parsed.portal },
          });
          res.status(err.statusCode).json({ error: err.message, code: err.code });
          return;
        }
        throw err;
      }

      const now = new Date();
      const txResult = await db.transaction(async (tx) => {
        // 1. Canonical lookup by (firebase_project_id, firebase_uid) ONLY
        const existingIdentity = await tx
          .select({
            identityId: userIdentities.id,
            userId: users.id,
            name: users.name,
            email: users.email,
            status: users.status,
            legacyDemo: users.legacyDemo,
            role: users.role,
          })
          .from(userIdentities)
          .innerJoin(users, eq(userIdentities.userId, users.id))
          .where(
            and(
              eq(userIdentities.firebaseProjectId, verified.firebaseProjectId),
              eq(userIdentities.firebaseUid, verified.firebaseUid)
            )
          )
          .limit(1);

        if (existingIdentity.length > 0) {
          const user = existingIdentity[0];
          if (user.legacyDemo === 1) {
            return { blocked: 'LEGACY_DEMO_ACCOUNT' as const };
          }
          if (user.status !== 'ACTIVE') {
            return { blocked: 'ACCOUNT_SUSPENDED' as const };
          }

          await tx
            .update(userIdentities)
            .set({
              email: verified.email,
              emailVerified: 1,
              lastAuthTime: verified.authTime,
              updatedAt: now,
            })
            .where(eq(userIdentities.id, user.identityId));

          await tx
            .update(users)
            .set({
              lastGoogleAuthAt: verified.authTime,
              emailVerifiedAt: now,
              updatedAt: now,
            })
            .where(eq(users.id, user.userId));

          return {
            blocked: null,
            user: {
              id: user.userId,
              name: user.name,
              email: verified.email,
              legacyRole: user.role,
            },
          };
        }

        // 2. Refuse silent email merge with any existing account (prevents account takeover & demo conversion)
        const existingEmailRow = await tx
          .select({
            id: users.id,
            legacyDemo: users.legacyDemo,
            role: users.role,
            firebaseUid: users.firebaseUid,
          })
          .from(users)
          .where(eq(users.email, verified.email))
          .limit(1);

        if (existingEmailRow.length > 0) {
          return {
            blocked:
              existingEmailRow[0].legacyDemo === 1
                ? ('LEGACY_DEMO_EMAIL_CONFLICT' as const)
                : ('EMAIL_REQUIRES_CONTROLLED_LINK' as const),
          };
        }

        // 3. Create brand-new Google-verified identity record (never auto-grants company role or admin!)
        const [newUser] = await tx
          .insert(users)
          .values({
            name: verified.displayName,
            email: verified.email,
            passwordHash: null,
            firebaseUid: verified.firebaseUid,
            firebaseProjectId: verified.firebaseProjectId,
            role: 'CUSTOMER',
            status: 'ACTIVE',
            emailVerifiedAt: now,
            legacyDemo: 0,
            lastGoogleAuthAt: verified.authTime,
          })
          .returning({
            id: users.id,
            name: users.name,
            email: users.email,
            role: users.role,
          });

        await tx.insert(userIdentities).values({
          userId: newUser.id,
          firebaseProjectId: verified.firebaseProjectId,
          firebaseUid: verified.firebaseUid,
          provider: 'google.com',
          email: verified.email,
          emailVerified: 1,
          lastAuthTime: verified.authTime,
        });

        return {
          blocked: null,
          user: {
            id: newUser.id,
            name: newUser.name,
            email: newUser.email,
            legacyRole: newUser.role,
          },
        };
      });

      if (txResult.blocked) {
        const messageMap: Record<string, { status: number; message: string }> = {
          LEGACY_DEMO_ACCOUNT: {
            status: 403,
            message: 'Legacy demo accounts cannot sign in with TrustMart V4.',
          },
          LEGACY_DEMO_EMAIL_CONFLICT: {
            status: 409,
            message:
              'This email is associated with an archived legacy demo record and cannot be auto-linked. Contact an administrator.',
          },
          EMAIL_REQUIRES_CONTROLLED_LINK: {
            status: 409,
            message:
              'An existing account already uses this email. Silent email merging is disabled — request controlled administrator linking.',
          },
          ACCOUNT_SUSPENDED: {
            status: 403,
            message: 'Your TrustMart account is suspended or disabled.',
          },
        };
        const info = messageMap[txResult.blocked];
        await recordAccessAuditEvent({
          action: 'AUTH_GOOGLE_SIGNIN',
          outcome: 'DENIED',
          metadata: { code: txResult.blocked, portal: parsed.portal },
        });
        res.status(info.status).json({ error: info.message, code: txResult.blocked });
        return;
      }

      const signedInUser = txResult.user;

      // Revoke any pre-existing session cookie (session fixation protection)
      const prevCookie = req.cookies?.tm_session;
      if (typeof prevCookie === 'string' && prevCookie.length > 0) {
        await revokeSessionByHash(digestOpaqueToken(prevCookie), 'REAUTH_ROTATION');
      }

      // Customer portal receives an immediate scoped CUSTOMER session;
      // Company portal ALWAYS receives a short-lived identity-only pre-scope session first!
      const isCustomerPortal = parsed.portal === 'CUSTOMER';
      const session = await createDbSession({
        userId: signedInUser.id,
        portal: parsed.portal,
        isIdentityOnly: !isCustomerPortal,
        activeRole: isCustomerPortal ? 'CUSTOMER' : null,
      });

      setSessionCookie(req, res, session.rawToken, session.maxAgeSeconds);

      const scopes = isCustomerPortal ? [] : await loadUserScopes(signedInUser.id);
      const pendingApplications = isCustomerPortal
        ? []
        : await loadPendingApplications(signedInUser.id);

      await recordAccessAuditEvent({
        actorUserId: signedInUser.id,
        action: 'AUTH_GOOGLE_SIGNIN',
        outcome: 'ALLOWED',
        role: isCustomerPortal ? 'CUSTOMER' : null,
        metadata: {
          portal: parsed.portal,
          isIdentityOnly: !isCustomerPortal,
          availableScopesCount: scopes.length,
        },
      });

      res.json({
        user: {
          id: signedInUser.id,
          name: signedInUser.name,
          email: signedInUser.email,
          emailVerified: true,
          status: 'ACTIVE',
          role: parsed.portal,
          portal: parsed.portal,
          isIdentityOnly: !isCustomerPortal,
          activeRole: isCustomerPortal ? 'CUSTOMER' : null,
          activeCompanyId: null,
          activeFacilityId: null,
          activeFacilityCode: null,
          activeFacilityName: null,
          membershipId: null,
          membershipVersion: null,
          companyProfile: null,
        },
        scopes,
        pendingApplications,
        preferredCheckpoint: parsed.preferredCheckpoint ?? null,
        checkpointRoles: CHECKPOINT_ROLES,
      });
    } catch (error) {
      if (isSchemaMissingError(error)) {
        res.status(503).json({
          error:
            'TrustMart V4 database migration (0002_trustmart_v4_auth_rbac.sql) has not been applied to this database yet.',
          code: 'V4_SCHEMA_MIGRATION_REQUIRED',
        });
        return;
      }
      next(error);
    }
  });

  // --- Current session & allowed scopes ---
  router.get('/me', async (req: AuthRequest, res, next) => {
    try {
      const user = await resolveAuthUser(req);
      if (!user) {
        if (req.cookies?.[SESSION_COOKIE_NAME]) {
          clearSessionCookie(req, res);
        }
        res.json({
          user: null,
          scopes: [],
          pendingApplications: [],
          ...(req.v4SchemaMissing ? { schemaMigrationRequired: true } : {}),
        });
        return;
      }
      const scopes = user.portal === 'COMPANY' ? await loadUserScopes(user.id) : [];
      const pendingApplications =
        user.portal === 'COMPANY' ? await loadPendingApplications(user.id) : [];

      res.json({
        user: buildAuthResponseUser(user),
        scopes,
        pendingApplications,
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/scopes', requireAuth, async (req: AuthRequest, res, next) => {
    try {
      const user = req.authUser!;
      const scopes = await loadUserScopes(user.id);
      const pendingApplications = await loadPendingApplications(user.id);
      res.json({ scopes, pendingApplications });
    } catch (error) {
      next(error);
    }
  });

  // --- Explicit scope activation & role switching (always rotates session) ---
  async function handleScopeActivation(req: AuthRequest, res: import('express').Response) {
    const parsed = activateScopeSchema.parse(req.body);
    const currentUser = req.authUser!;

    if (parsed.portal === 'CUSTOMER') {
      const rotated = await rotateSession(req.sessionTokenHash, {
        userId: currentUser.id,
        portal: 'CUSTOMER',
        isIdentityOnly: false,
        activeRole: 'CUSTOMER',
      });
      setSessionCookie(req, res, rotated.rawToken, rotated.maxAgeSeconds);
      await recordAccessAuditEvent({
        actorUserId: currentUser.id,
        action: 'AUTH_ACTIVATE_SCOPE',
        outcome: 'ALLOWED',
        role: 'CUSTOMER',
      });
      res.json({
        user: {
          ...buildAuthResponseUser(currentUser),
          role: 'CUSTOMER',
          portal: 'CUSTOMER',
          isIdentityOnly: false,
          activeRole: 'CUSTOMER',
          activeCompanyId: null,
          activeFacilityId: null,
          activeFacilityCode: null,
          activeFacilityName: null,
          membershipId: null,
          membershipVersion: null,
          companyProfile: null,
        },
        scopes: [],
      });
      return;
    }

    if (!parsed.membershipId) {
      res.status(400).json({
        error: 'Please select an approved company role assignment to activate.',
        code: 'MEMBERSHIP_ID_REQUIRED',
      });
      return;
    }

    const membershipRows = await db
      .select({
        id: companyMemberships.id,
        userId: companyMemberships.userId,
        companyId: companyMemberships.companyId,
        companyName: companyProfiles.companyName,
        companyDescription: companyProfiles.companyDescription,
        role: companyMemberships.role,
        facilityId: companyMemberships.facilityId,
        facilityCode: facilities.code,
        facilityName: facilities.name,
        status: companyMemberships.status,
        version: companyMemberships.version,
      })
      .from(companyMemberships)
      .innerJoin(companyProfiles, eq(companyMemberships.companyId, companyProfiles.id))
      .leftJoin(facilities, eq(companyMemberships.facilityId, facilities.id))
      .where(
        and(
          eq(companyMemberships.id, parsed.membershipId),
          eq(companyMemberships.userId, currentUser.id)
        )
      )
      .limit(1);

    if (membershipRows.length === 0) {
      await recordAccessAuditEvent({
        actorUserId: currentUser.id,
        action: 'AUTH_ACTIVATE_SCOPE',
        outcome: 'DENIED',
        metadata: { reason: 'MEMBERSHIP_NOT_FOUND' },
      });
      res.status(403).json({
        error: 'You are not authorized for the selected role assignment.',
        code: 'SCOPE_FORBIDDEN',
      });
      return;
    }

    const grant = membershipRows[0];
    if (grant.status !== 'ACTIVE') {
      await recordAccessAuditEvent({
        actorUserId: currentUser.id,
        companyId: grant.companyId,
        action: 'AUTH_ACTIVATE_SCOPE',
        outcome: 'DENIED',
        role: grant.role,
        metadata: { reason: 'MEMBERSHIP_NOT_ACTIVE', status: grant.status },
      });
      res.status(403).json({
        error: 'This role assignment is currently suspended or pending approval.',
        code: 'MEMBERSHIP_INACTIVE',
      });
      return;
    }

    if (parsed.role && parsed.role !== grant.role) {
      res.status(403).json({
        error: 'Selected role does not match the authorized membership grant.',
        code: 'ROLE_MISMATCH',
      });
      return;
    }

    const rolePortal = getRolePortal(grant.role as V4Role);
    if (rolePortal !== 'COMPANY') {
      res.status(403).json({
        error: 'Selected membership is not a Company Portal role.',
        code: 'PORTAL_MISMATCH',
      });
      return;
    }

    const rotated = await rotateSession(req.sessionTokenHash, {
      userId: currentUser.id,
      portal: 'COMPANY',
      isIdentityOnly: false,
      activeRole: grant.role,
      activeCompanyId: grant.companyId,
      activeFacilityId: grant.facilityId,
      membershipId: grant.id,
      membershipVersion: grant.version,
    });

    setSessionCookie(req, res, rotated.rawToken, rotated.maxAgeSeconds);

    await recordAccessAuditEvent({
      actorUserId: currentUser.id,
      companyId: grant.companyId,
      action: 'AUTH_ACTIVATE_SCOPE',
      outcome: 'ALLOWED',
      role: grant.role,
      facilityId: grant.facilityId,
      metadata: { membershipId: grant.id, version: grant.version },
    });

    const scopes = await loadUserScopes(currentUser.id);
    res.json({
      user: {
        ...buildAuthResponseUser(currentUser),
        role: 'COMPANY',
        portal: 'COMPANY',
        isIdentityOnly: false,
        activeRole: grant.role,
        activeCompanyId: grant.companyId,
        activeFacilityId: grant.facilityId,
        activeFacilityCode: grant.facilityCode,
        activeFacilityName: grant.facilityName,
        membershipId: grant.id,
        membershipVersion: grant.version,
        companyProfile: {
          id: grant.companyId,
          companyName: grant.companyName,
          companyDescription: grant.companyDescription || '',
        },
      },
      scopes,
    });
  }

  router.post('/activate-scope', requireAuth, async (req: AuthRequest, res, next) => {
    try {
      await handleScopeActivation(req, res);
    } catch (error) {
      next(error);
    }
  });

  router.post('/switch-scope', requireAuth, async (req: AuthRequest, res, next) => {
    try {
      await handleScopeActivation(req, res);
    } catch (error) {
      next(error);
    }
  });

  // --- Submit Pending Company Application (never auto-approves or grants admin) ---
  router.post('/company-application', requireAuth, async (req: AuthRequest, res, next) => {
    try {
      const parsed = companyApplicationSchema.parse(req.body);
      const user = req.authUser!;

      if (!user.emailVerified) {
        res.status(403).json({ error: 'A verified Google email is required to apply.' });
        return;
      }

      const [created] = await db
        .insert(companyApplications)
        .values({
          applicantUserId: user.id,
          companyName: parsed.companyName,
          companyDescription: parsed.companyDescription,
          requestedCheckpoint: parsed.requestedCheckpoint,
          status: 'PENDING',
        })
        .returning({
          id: companyApplications.id,
          companyName: companyApplications.companyName,
          companyDescription: companyApplications.companyDescription,
          requestedCheckpoint: companyApplications.requestedCheckpoint,
          status: companyApplications.status,
          createdAt: companyApplications.createdAt,
        });

      await recordAccessAuditEvent({
        actorUserId: user.id,
        action: 'COMPANY_APPLICATION_SUBMITTED',
        outcome: 'ALLOWED',
        role: parsed.requestedCheckpoint,
        metadata: { applicationId: created.id },
      });

      res.status(201).json({
        application: created,
        message:
          'Your company access request is pending operator approval. No operational access has been granted yet.',
      });
    } catch (error) {
      next(error);
    }
  });

  // --- Accept Single-Use Expiring Invitation (token in JSON body only, exact email match) ---
  router.post('/invitations/accept', requireAuth, async (req: AuthRequest, res, next) => {
    try {
      const parsed = acceptInviteSchema.parse(req.body);
      const user = req.authUser!;

      if (!user.emailVerified) {
        res.status(403).json({
          error: 'A verified Google email address is required to accept invitations.',
          code: 'EMAIL_NOT_VERIFIED',
        });
        return;
      }

      const tokenDigest = digestOpaqueToken(parsed.inviteToken);
      const now = new Date();

      const result = await db.transaction(async (tx) => {
        const inviteRows = await tx
          .select()
          .from(companyInvitations)
          .where(eq(companyInvitations.tokenDigest, tokenDigest))
          .limit(1);

        if (inviteRows.length === 0) {
          return { error: 'Invalid invitation token.', code: 'INVITE_NOT_FOUND', status: 404 };
        }

        const invite = inviteRows[0];

        if (invite.status === 'ACCEPTED') {
          return {
            error: 'This invitation has already been used.',
            code: 'INVITE_ALREADY_USED',
            status: 409,
          };
        }

        if (invite.status === 'REVOKED') {
          return {
            error: 'This invitation has been revoked by an administrator.',
            code: 'INVITE_REVOKED',
            status: 403,
          };
        }

        if (invite.status === 'EXPIRED' || invite.expiresAt.getTime() <= now.getTime()) {
          await tx
            .update(companyInvitations)
            .set({ status: 'EXPIRED' })
            .where(eq(companyInvitations.id, invite.id));
          return {
            error: 'This invitation has expired. Ask an administrator for a new invite.',
            code: 'INVITE_EXPIRED',
            status: 410,
          };
        }

        // Exact verified email match only (no Gmail dot/plus alias folding)
        if (!emailsMatchExact(normalizeExactEmail(user.email), invite.invitedEmail)) {
          return {
            error: 'This invitation is issued to a different verified email address.',
            code: 'INVITE_EMAIL_MISMATCH',
            status: 403,
          };
        }

        const identityRows = await tx
          .select({ firebaseUid: userIdentities.firebaseUid })
          .from(userIdentities)
          .where(eq(userIdentities.userId, user.id))
          .limit(1);

        const firebaseUid = identityRows[0]?.firebaseUid ?? null;
        if (!firebaseUid) {
          return {
            error: 'Verified Google identity binding is missing.',
            code: 'IDENTITY_BINDING_MISSING',
            status: 403,
          };
        }

        // Atomic single-use claim using WHERE status = 'PENDING'
        const claimed = await tx
          .update(companyInvitations)
          .set({
            status: 'ACCEPTED',
            acceptedByUserId: user.id,
            acceptedByFirebaseUid: firebaseUid,
            acceptedAt: now,
          })
          .where(
            and(
              eq(companyInvitations.id, invite.id),
              eq(companyInvitations.status, 'PENDING')
            )
          )
          .returning({ id: companyInvitations.id });

        if (claimed.length === 0) {
          return {
            error: 'This invitation was already claimed.',
            code: 'INVITE_ALREADY_USED',
            status: 409,
          };
        }

        // Create or activate membership grant
        const existingMemberships = await tx
          .select()
          .from(companyMemberships)
          .where(
            and(
              eq(companyMemberships.userId, user.id),
              eq(companyMemberships.companyId, invite.companyId),
              eq(companyMemberships.role, invite.role)
            )
          );

        const matchingMembership = existingMemberships.find(
          (m) => (m.facilityId ?? null) === (invite.facilityId ?? null)
        );

        let membershipId: string;
        if (matchingMembership) {
          const [updated] = await tx
            .update(companyMemberships)
            .set({
              status: 'ACTIVE',
              version: matchingMembership.version + 1,
              approvedByUserId: invite.createdByUserId,
              approvedAt: now,
              suspendedAt: null,
              suspendedReason: null,
              updatedAt: now,
            })
            .where(eq(companyMemberships.id, matchingMembership.id))
            .returning({ id: companyMemberships.id });
          membershipId = updated.id;
        } else {
          const [created] = await tx
            .insert(companyMemberships)
            .values({
              userId: user.id,
              companyId: invite.companyId,
              role: invite.role,
              facilityId: invite.facilityId,
              status: 'ACTIVE',
              version: 1,
              approvedByUserId: invite.createdByUserId,
              approvedAt: now,
            })
            .returning({ id: companyMemberships.id });
          membershipId = created.id;
        }

        return {
          error: null,
          inviteId: invite.id,
          companyId: invite.companyId,
          role: invite.role,
          facilityId: invite.facilityId,
          membershipId,
        };
      });

      if (result.error) {
        await recordAccessAuditEvent({
          actorUserId: user.id,
          action: 'INVITATION_ACCEPT',
          outcome: 'DENIED',
          metadata: { code: result.code },
        });
        res.status(result.status!).json({ error: result.error, code: result.code });
        return;
      }

      await recordAccessAuditEvent({
        actorUserId: user.id,
        companyId: result.companyId,
        targetUserId: user.id,
        action: 'INVITATION_ACCEPT',
        outcome: 'ALLOWED',
        role: result.role,
        facilityId: result.facilityId,
        metadata: { inviteId: result.inviteId, membershipId: result.membershipId },
      });

      const scopes = await loadUserScopes(user.id);
      res.json({
        accepted: true,
        membershipId: result.membershipId,
        role: result.role,
        scopes,
        message: 'Invitation accepted. Confirm your role assignment to enter the workspace.',
      });
    } catch (error) {
      next(error);
    }
  });

  // --- Logout (immediate DB session revocation) ---
  router.post('/logout', async (req: AuthRequest, res, next) => {
    try {
      const rawCookieToken = req.cookies?.[SESSION_COOKIE_NAME];
      if (typeof rawCookieToken === 'string' && rawCookieToken.length > 0) {
        const tokenHash = digestOpaqueToken(rawCookieToken);
        try {
          await revokeSessionByHash(tokenHash, 'USER_LOGOUT');
        } catch (err) {
          if (!isSchemaMissingError(err)) {
            throw err;
          }
        }
      }
      clearSessionCookie(req, res);
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export default createAuthRouter();
