import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, ne } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  accessAuditEvents,
  companyApplications,
  companyInvitations,
  companyMemberships,
  companyProfiles,
  facilities,
  legacyOwnershipLinks,
  users,
} from '../../db/schema.ts';
import { AuthRequest, requireAuth, requireAction } from '../middleware/auth.ts';
import {
  digestOpaqueToken,
  generateOpaqueToken,
  INVITE_TOKEN_BYTES,
  normalizeExactEmail,
} from '../auth/tokenService.ts';
import { revokeSessionsByMembership } from '../auth/sessionService.ts';
import { recordAccessAuditEvent } from '../auth/auditService.ts';

const router = Router();
router.use(requireAuth);

const createFacilitySchema = z.object({
  code: z.string().trim().min(2).max(32).regex(/^[A-Za-z0-9_-]+$/),
  name: z.string().trim().min(2).max(120),
  checkpointType: z.enum(['CP1', 'CP2', 'CP3', 'CP4']),
  address: z.string().trim().max(300).optional().default(''),
});

const updateFacilitySchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  address: z.string().trim().max(300).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
});

const createInviteSchema = z.object({
  invitedEmail: z.string().trim().email().max(180),
  role: z.enum(['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN']),
  facilityId: z.string().uuid().nullable().optional(),
  expiresInHours: z.number().int().min(1).max(168).optional().default(48),
});

const suspendMembershipSchema = z.object({
  reason: z.string().trim().max(240).optional().default('Suspended by company administrator'),
});

const updateMembershipSchema = z.object({
  role: z.enum(['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN']).optional(),
  facilityId: z.string().uuid().nullable().optional(),
});

const reviewApplicationSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reviewNote: z.string().trim().max(300).optional().default(''),
  facilityId: z.string().uuid().nullable().optional(),
});

const createLegacyLinkSchema = z.object({
  targetUserId: z.string().uuid(),
  justification: z.string().trim().min(10).max(500),
});

const reviewLegacyLinkSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reviewNote: z.string().trim().max(300).optional().default(''),
});

// --- Facilities ---
router.get(
  '/facilities',
  requireAction('admin:facilities:manage'),
  async (req: AuthRequest, res, next) => {
    try {
      const companyId = req.authUser!.activeCompanyId!;
      const rows = await db
        .select()
        .from(facilities)
        .where(eq(facilities.companyId, companyId))
        .orderBy(desc(facilities.createdAt));
      res.json({ facilities: rows });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/facilities',
  requireAction('admin:facilities:manage'),
  async (req: AuthRequest, res, next) => {
    try {
      const parsed = createFacilitySchema.parse(req.body);
      const companyId = req.authUser!.activeCompanyId!;
      const actorId = req.authUser!.id;

      const [created] = await db
        .insert(facilities)
        .values({
          companyId,
          code: parsed.code.toUpperCase(),
          name: parsed.name,
          checkpointType: parsed.checkpointType,
          address: parsed.address,
          status: 'ACTIVE',
          createdByUserId: actorId,
        })
        .returning();

      await recordAccessAuditEvent({
        actorUserId: actorId,
        companyId,
        action: 'ADMIN_FACILITY_CREATED',
        outcome: 'ALLOWED',
        role: parsed.checkpointType,
        facilityId: created.id,
        metadata: { code: created.code },
      });

      res.status(201).json({ facility: created });
    } catch (error) {
      next(error);
    }
  }
);

router.patch(
  '/facilities/:id',
  requireAction('admin:facilities:manage'),
  async (req: AuthRequest, res, next) => {
    try {
      const parsed = updateFacilitySchema.parse(req.body);
      const companyId = req.authUser!.activeCompanyId!;
      const actorId = req.authUser!.id;
      const facilityId = String(req.params.id);

      const existing = await db
        .select()
        .from(facilities)
        .where(and(eq(facilities.id, facilityId), eq(facilities.companyId, companyId)))
        .limit(1);

      if (existing.length === 0) {
        res.status(404).json({ error: 'Facility not found in this company.' });
        return;
      }

      const [updated] = await db
        .update(facilities)
        .set({
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.address !== undefined ? { address: parsed.address } : {}),
          ...(parsed.status !== undefined ? { status: parsed.status } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(facilities.id, facilityId), eq(facilities.companyId, companyId)))
        .returning();

      await recordAccessAuditEvent({
        actorUserId: actorId,
        companyId,
        action: 'ADMIN_FACILITY_UPDATED',
        outcome: 'ALLOWED',
        facilityId,
        metadata: { status: updated.status },
      });

      res.json({ facility: updated });
    } catch (error) {
      next(error);
    }
  }
);

// --- Invitations (copy-once high-entropy tokens; digest only stored) ---
router.get(
  '/invitations',
  requireAction('admin:invitations:manage'),
  async (req: AuthRequest, res, next) => {
    try {
      const companyId = req.authUser!.activeCompanyId!;
      const rows = await db
        .select({
          id: companyInvitations.id,
          invitedEmail: companyInvitations.invitedEmail,
          role: companyInvitations.role,
          facilityId: companyInvitations.facilityId,
          facilityCode: facilities.code,
          facilityName: facilities.name,
          status: companyInvitations.status,
          expiresAt: companyInvitations.expiresAt,
          acceptedAt: companyInvitations.acceptedAt,
          revokedAt: companyInvitations.revokedAt,
          createdAt: companyInvitations.createdAt,
        })
        .from(companyInvitations)
        .leftJoin(facilities, eq(companyInvitations.facilityId, facilities.id))
        .where(eq(companyInvitations.companyId, companyId))
        .orderBy(desc(companyInvitations.createdAt));

      res.json({ invitations: rows });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/invitations',
  requireAction('admin:invitations:manage'),
  async (req: AuthRequest, res, next) => {
    try {
      const parsed = createInviteSchema.parse(req.body);
      const companyId = req.authUser!.activeCompanyId!;
      const actorId = req.authUser!.id;
      const invitedEmail = normalizeExactEmail(parsed.invitedEmail);

      // Verify facility belongs to the admin's company
      if (parsed.facilityId) {
        const fac = await db
          .select({ id: facilities.id, checkpointType: facilities.checkpointType })
          .from(facilities)
          .where(and(eq(facilities.id, parsed.facilityId), eq(facilities.companyId, companyId)))
          .limit(1);

        if (fac.length === 0) {
          res.status(403).json({
            error: 'Cannot assign an invitation to a facility outside your company.',
            code: 'OUT_OF_SCOPE_FACILITY',
          });
          return;
        }
      }

      const rawToken = generateOpaqueToken(INVITE_TOKEN_BYTES);
      const tokenDigest = digestOpaqueToken(rawToken);
      const expiresAt = new Date(Date.now() + parsed.expiresInHours * 60 * 60 * 1000);

      const [created] = await db
        .insert(companyInvitations)
        .values({
          companyId,
          invitedEmail,
          role: parsed.role,
          facilityId: parsed.facilityId ?? null,
          tokenDigest,
          status: 'PENDING',
          expiresAt,
          createdByUserId: actorId,
        })
        .returning({
          id: companyInvitations.id,
          invitedEmail: companyInvitations.invitedEmail,
          role: companyInvitations.role,
          facilityId: companyInvitations.facilityId,
          status: companyInvitations.status,
          expiresAt: companyInvitations.expiresAt,
          createdAt: companyInvitations.createdAt,
        });

      await recordAccessAuditEvent({
        actorUserId: actorId,
        companyId,
        action: 'ADMIN_INVITATION_CREATED',
        outcome: 'ALLOWED',
        role: parsed.role,
        facilityId: parsed.facilityId ?? null,
        metadata: { inviteId: created.id, expiresAt: created.expiresAt.toISOString() },
      });

      // Raw token returned ONCE for copy-once handoff (no email claim)
      res.status(201).json({
        invitation: created,
        oneTimeToken: rawToken,
        notice:
          'Copy this invitation token now — it will not be shown again and is NOT sent by email automatically.',
      });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/invitations/:id/revoke',
  requireAction('admin:invitations:manage'),
  async (req: AuthRequest, res, next) => {
    try {
      const companyId = req.authUser!.activeCompanyId!;
      const actorId = req.authUser!.id;
      const inviteId = String(req.params.id);

      const updated = await db
        .update(companyInvitations)
        .set({
          status: 'REVOKED',
          revokedByUserId: actorId,
          revokedAt: new Date(),
        })
        .where(
          and(
            eq(companyInvitations.id, inviteId),
            eq(companyInvitations.companyId, companyId),
            eq(companyInvitations.status, 'PENDING')
          )
        )
        .returning({ id: companyInvitations.id, role: companyInvitations.role });

      if (updated.length === 0) {
        res.status(404).json({ error: 'Pending invitation not found in this company.' });
        return;
      }

      await recordAccessAuditEvent({
        actorUserId: actorId,
        companyId,
        action: 'ADMIN_INVITATION_REVOKED',
        outcome: 'ALLOWED',
        role: updated[0].role,
        metadata: { inviteId },
      });

      res.json({ success: true, inviteId });
    } catch (error) {
      next(error);
    }
  }
);

// --- Memberships (prevent self-escalation, out-of-scope grants, removing last active admin) ---
router.get(
  '/memberships',
  requireAction('admin:memberships:manage'),
  async (req: AuthRequest, res, next) => {
    try {
      const companyId = req.authUser!.activeCompanyId!;
      const rows = await db
        .select({
          id: companyMemberships.id,
          userId: companyMemberships.userId,
          userName: users.name,
          userEmail: users.email,
          userStatus: users.status,
          role: companyMemberships.role,
          facilityId: companyMemberships.facilityId,
          facilityCode: facilities.code,
          facilityName: facilities.name,
          status: companyMemberships.status,
          version: companyMemberships.version,
          approvedAt: companyMemberships.approvedAt,
          suspendedAt: companyMemberships.suspendedAt,
          suspendedReason: companyMemberships.suspendedReason,
          createdAt: companyMemberships.createdAt,
        })
        .from(companyMemberships)
        .innerJoin(users, eq(companyMemberships.userId, users.id))
        .leftJoin(facilities, eq(companyMemberships.facilityId, facilities.id))
        .where(eq(companyMemberships.companyId, companyId))
        .orderBy(desc(companyMemberships.createdAt));

      res.json({ memberships: rows });
    } catch (error) {
      next(error);
    }
  }
);

router.patch(
  '/memberships/:id',
  requireAction('admin:memberships:manage'),
  async (req: AuthRequest, res, next) => {
    try {
      const parsed = updateMembershipSchema.parse(req.body);
      const companyId = req.authUser!.activeCompanyId!;
      const actorId = req.authUser!.id;
      const membershipId = String(req.params.id);

      const existingRows = await db
        .select()
        .from(companyMemberships)
        .where(
          and(
            eq(companyMemberships.id, membershipId),
            eq(companyMemberships.companyId, companyId)
          )
        )
        .limit(1);

      if (existingRows.length === 0) {
        res.status(404).json({ error: 'Membership not found in this company.' });
        return;
      }

      const target = existingRows[0];

      // Prevent self-escalation / changing own role directly
      if (target.userId === actorId && parsed.role && parsed.role !== target.role) {
        res.status(403).json({
          error: 'Administrators cannot modify or escalate their own role assignment.',
          code: 'SELF_ESCALATION_DENIED',
        });
        return;
      }

      // Prevent removing the last active COMPANY_ADMIN
      if (
        target.role === 'COMPANY_ADMIN' &&
        target.status === 'ACTIVE' &&
        parsed.role &&
        parsed.role !== 'COMPANY_ADMIN'
      ) {
        const otherAdmins = await db
          .select({ id: companyMemberships.id })
          .from(companyMemberships)
          .where(
            and(
              eq(companyMemberships.companyId, companyId),
              eq(companyMemberships.role, 'COMPANY_ADMIN'),
              eq(companyMemberships.status, 'ACTIVE'),
              ne(companyMemberships.id, target.id)
            )
          );
        if (otherAdmins.length === 0) {
          res.status(409).json({
            error: 'Cannot demote the last active Company Administrator.',
            code: 'LAST_ADMIN_PROTECTED',
          });
          return;
        }
      }

      if (parsed.facilityId) {
        const fac = await db
          .select({ id: facilities.id })
          .from(facilities)
          .where(and(eq(facilities.id, parsed.facilityId), eq(facilities.companyId, companyId)))
          .limit(1);
        if (fac.length === 0) {
          res.status(403).json({
            error: 'Target facility does not belong to this company.',
            code: 'OUT_OF_SCOPE_FACILITY',
          });
          return;
        }
      }

      const [updated] = await db
        .update(companyMemberships)
        .set({
          ...(parsed.role !== undefined ? { role: parsed.role } : {}),
          ...(parsed.facilityId !== undefined ? { facilityId: parsed.facilityId } : {}),
          version: target.version + 1,
          updatedAt: new Date(),
        })
        .where(eq(companyMemberships.id, target.id))
        .returning();

      await revokeSessionsByMembership(target.id, 'MEMBERSHIP_UPDATED');

      await recordAccessAuditEvent({
        actorUserId: actorId,
        companyId,
        targetUserId: target.userId,
        action: 'ADMIN_MEMBERSHIP_UPDATED',
        outcome: 'ALLOWED',
        role: updated.role,
        facilityId: updated.facilityId,
        metadata: { membershipId: target.id, newVersion: updated.version },
      });

      res.json({ membership: updated });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/memberships/:id/suspend',
  requireAction('admin:memberships:manage'),
  async (req: AuthRequest, res, next) => {
    try {
      const parsed = suspendMembershipSchema.parse(req.body ?? {});
      const companyId = req.authUser!.activeCompanyId!;
      const actorId = req.authUser!.id;
      const membershipId = String(req.params.id);

      const existingRows = await db
        .select()
        .from(companyMemberships)
        .where(
          and(
            eq(companyMemberships.id, membershipId),
            eq(companyMemberships.companyId, companyId)
          )
        )
        .limit(1);

      if (existingRows.length === 0) {
        res.status(404).json({ error: 'Membership not found in this company.' });
        return;
      }

      const target = existingRows[0];

      // Protect the last active COMPANY_ADMIN
      if (target.role === 'COMPANY_ADMIN' && target.status === 'ACTIVE') {
        const otherAdmins = await db
          .select({ id: companyMemberships.id })
          .from(companyMemberships)
          .where(
            and(
              eq(companyMemberships.companyId, companyId),
              eq(companyMemberships.role, 'COMPANY_ADMIN'),
              eq(companyMemberships.status, 'ACTIVE'),
              ne(companyMemberships.id, target.id)
            )
          );
        if (otherAdmins.length === 0) {
          res.status(409).json({
            error: 'Cannot suspend the last active Company Administrator.',
            code: 'LAST_ADMIN_PROTECTED',
          });
          return;
        }
      }

      const now = new Date();
      const [updated] = await db
        .update(companyMemberships)
        .set({
          status: 'SUSPENDED',
          version: target.version + 1,
          suspendedAt: now,
          suspendedReason: parsed.reason,
          updatedAt: now,
        })
        .where(eq(companyMemberships.id, target.id))
        .returning();

      // Immediate revocation of active sessions bound to this membership
      await revokeSessionsByMembership(target.id, 'MEMBERSHIP_SUSPENDED');

      await recordAccessAuditEvent({
        actorUserId: actorId,
        companyId,
        targetUserId: target.userId,
        action: 'ADMIN_MEMBERSHIP_SUSPENDED',
        outcome: 'ALLOWED',
        role: target.role,
        facilityId: target.facilityId,
        metadata: { membershipId: target.id, reason: parsed.reason },
      });

      res.json({ membership: updated });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/memberships/:id/reactivate',
  requireAction('admin:memberships:manage'),
  async (req: AuthRequest, res, next) => {
    try {
      const companyId = req.authUser!.activeCompanyId!;
      const actorId = req.authUser!.id;
      const membershipId = String(req.params.id);

      const existingRows = await db
        .select()
        .from(companyMemberships)
        .where(
          and(
            eq(companyMemberships.id, membershipId),
            eq(companyMemberships.companyId, companyId)
          )
        )
        .limit(1);

      if (existingRows.length === 0) {
        res.status(404).json({ error: 'Membership not found in this company.' });
        return;
      }

      const target = existingRows[0];
      const now = new Date();
      const [updated] = await db
        .update(companyMemberships)
        .set({
          status: 'ACTIVE',
          version: target.version + 1,
          approvedByUserId: actorId,
          approvedAt: now,
          suspendedAt: null,
          suspendedReason: null,
          updatedAt: now,
        })
        .where(eq(companyMemberships.id, target.id))
        .returning();

      await recordAccessAuditEvent({
        actorUserId: actorId,
        companyId,
        targetUserId: target.userId,
        action: 'ADMIN_MEMBERSHIP_REACTIVATED',
        outcome: 'ALLOWED',
        role: target.role,
        facilityId: target.facilityId,
        metadata: { membershipId: target.id },
      });

      res.json({ membership: updated });
    } catch (error) {
      next(error);
    }
  }
);

// --- Company Applications (scoped review) ---
router.get(
  '/applications',
  requireAction('admin:applications:review'),
  async (req: AuthRequest, res, next) => {
    try {
      const companyId = req.authUser!.activeCompanyId!;
      const companyRow = await db
        .select({ companyName: companyProfiles.companyName })
        .from(companyProfiles)
        .where(eq(companyProfiles.id, companyId))
        .limit(1);

      const rows = await db
        .select({
          id: companyApplications.id,
          applicantUserId: companyApplications.applicantUserId,
          applicantName: users.name,
          applicantEmail: users.email,
          companyName: companyApplications.companyName,
          companyDescription: companyApplications.companyDescription,
          requestedCheckpoint: companyApplications.requestedCheckpoint,
          status: companyApplications.status,
          reviewNote: companyApplications.reviewNote,
          reviewedAt: companyApplications.reviewedAt,
          createdAt: companyApplications.createdAt,
        })
        .from(companyApplications)
        .innerJoin(users, eq(companyApplications.applicantUserId, users.id))
        .where(eq(companyApplications.status, 'PENDING'))
        .orderBy(desc(companyApplications.createdAt));

      const companyNameLower = companyRow[0]?.companyName.trim().toLowerCase() ?? '';
      const scoped = rows.filter(
        (row) => row.companyName.trim().toLowerCase() === companyNameLower
      );

      res.json({ applications: scoped });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/applications/:id/review',
  requireAction('admin:applications:review'),
  async (req: AuthRequest, res, next) => {
    try {
      const parsed = reviewApplicationSchema.parse(req.body);
      const companyId = req.authUser!.activeCompanyId!;
      const actorId = req.authUser!.id;
      const appId = String(req.params.id);

      const existingRows = await db
        .select()
        .from(companyApplications)
        .where(
          and(
            eq(companyApplications.id, appId),
            eq(companyApplications.status, 'PENDING')
          )
        )
        .limit(1);

      if (existingRows.length === 0) {
        res.status(404).json({ error: 'Pending application not found.' });
        return;
      }

      const appRow = existingRows[0];
      if (appRow.applicantUserId === actorId) {
        res.status(403).json({
          error: 'You cannot approve or review your own application.',
          code: 'SELF_APPROVAL_DENIED',
        });
        return;
      }

      const now = new Date();
      await db.transaction(async (tx) => {
        await tx
          .update(companyApplications)
          .set({
            status: parsed.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
            reviewNote: parsed.reviewNote,
            reviewedByUserId: actorId,
            reviewedAt: now,
            linkedCompanyId: companyId,
            updatedAt: now,
          })
          .where(eq(companyApplications.id, appId));

        if (parsed.decision === 'APPROVE') {
          await tx.insert(companyMemberships).values({
            userId: appRow.applicantUserId,
            companyId,
            role: appRow.requestedCheckpoint,
            facilityId: parsed.facilityId ?? null,
            status: 'ACTIVE',
            version: 1,
            approvedByUserId: actorId,
            approvedAt: now,
          });
        }
      });

      await recordAccessAuditEvent({
        actorUserId: actorId,
        companyId,
        targetUserId: appRow.applicantUserId,
        action:
          parsed.decision === 'APPROVE'
            ? 'ADMIN_APPLICATION_APPROVED'
            : 'ADMIN_APPLICATION_REJECTED',
        outcome: 'ALLOWED',
        role: appRow.requestedCheckpoint,
        metadata: { applicationId: appId },
      });

      res.json({ success: true, decision: parsed.decision });
    } catch (error) {
      next(error);
    }
  }
);

// --- Audit Events ---
router.get(
  '/audit-events',
  requireAction('admin:audit:read'),
  async (req: AuthRequest, res, next) => {
    try {
      const companyId = req.authUser!.activeCompanyId!;
      const rows = await db
        .select({
          id: accessAuditEvents.id,
          actorUserId: accessAuditEvents.actorUserId,
          targetUserId: accessAuditEvents.targetUserId,
          action: accessAuditEvents.action,
          outcome: accessAuditEvents.outcome,
          role: accessAuditEvents.role,
          facilityId: accessAuditEvents.facilityId,
          metadataJson: accessAuditEvents.metadataJson,
          createdAt: accessAuditEvents.createdAt,
        })
        .from(accessAuditEvents)
        .where(eq(accessAuditEvents.companyId, companyId))
        .orderBy(desc(accessAuditEvents.createdAt))
        .limit(100);

      res.json({ events: rows });
    } catch (error) {
      next(error);
    }
  }
);

// --- Controlled Legacy Ownership Linking ---
router.get(
  '/legacy-links',
  requireAction('admin:legacy_links:manage'),
  async (req: AuthRequest, res, next) => {
    try {
      const companyId = req.authUser!.activeCompanyId!;
      const rows = await db
        .select()
        .from(legacyOwnershipLinks)
        .where(eq(legacyOwnershipLinks.legacyCompanyId, companyId))
        .orderBy(desc(legacyOwnershipLinks.createdAt));
      res.json({ links: rows });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/legacy-links',
  requireAction('admin:legacy_links:manage'),
  async (req: AuthRequest, res, next) => {
    try {
      const parsed = createLegacyLinkSchema.parse(req.body);
      const companyId = req.authUser!.activeCompanyId!;
      const actorId = req.authUser!.id;

      const [created] = await db
        .insert(legacyOwnershipLinks)
        .values({
          legacyCompanyId: companyId,
          targetUserId: parsed.targetUserId,
          requestedByUserId: actorId,
          status: 'PENDING',
          justification: parsed.justification,
        })
        .returning();

      await recordAccessAuditEvent({
        actorUserId: actorId,
        companyId,
        targetUserId: parsed.targetUserId,
        action: 'LEGACY_LINK_REQUESTED',
        outcome: 'ALLOWED',
        metadata: { linkId: created.id },
      });

      res.status(201).json({ link: created });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/legacy-links/:id/review',
  requireAction('admin:legacy_links:manage'),
  async (req: AuthRequest, res, next) => {
    try {
      const parsed = reviewLegacyLinkSchema.parse(req.body);
      const companyId = req.authUser!.activeCompanyId!;
      const actorId = req.authUser!.id;
      const linkId = String(req.params.id);

      const rows = await db
        .select()
        .from(legacyOwnershipLinks)
        .where(
          and(
            eq(legacyOwnershipLinks.id, linkId),
            eq(legacyOwnershipLinks.legacyCompanyId, companyId),
            eq(legacyOwnershipLinks.status, 'PENDING')
          )
        )
        .limit(1);

      if (rows.length === 0) {
        res.status(404).json({ error: 'Pending legacy link request not found.' });
        return;
      }

      const linkRow = rows[0];
      if (linkRow.requestedByUserId === actorId) {
        res.status(403).json({
          error: 'A second administrator must review this legacy ownership-link request.',
          code: 'SELF_APPROVAL_DENIED',
        });
        return;
      }

      const now = new Date();
      const [updated] = await db
        .update(legacyOwnershipLinks)
        .set({
          status: parsed.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
          reviewedByUserId: actorId,
          reviewNote: parsed.reviewNote,
          reviewedAt: now,
        })
        .where(eq(legacyOwnershipLinks.id, linkId))
        .returning();

      await recordAccessAuditEvent({
        actorUserId: actorId,
        companyId,
        targetUserId: linkRow.targetUserId,
        action:
          parsed.decision === 'APPROVE' ? 'LEGACY_LINK_APPROVED' : 'LEGACY_LINK_REJECTED',
        outcome: 'ALLOWED',
        metadata: { linkId },
      });

      res.json({ link: updated });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
