import 'dotenv/config';
import { and, eq, isNull } from 'drizzle-orm';
import { db, pool } from '../../db/index.ts';
import {
  accessAuditEvents,
  companyMemberships,
  companyProfiles,
  userIdentities,
  users,
} from '../../db/schema.ts';

function getArg(name: string): string | null {
  const prefix = `--${name}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length).trim() : null;
}

const hasConfirm = process.argv.includes('--confirm');
const firebaseUid = getArg('uid');
const companyId = getArg('company-id');
const projectId = getArg('project-id');

async function main(): Promise<void> {
  if (!firebaseUid || !companyId || !hasConfirm) {
    console.error(
      'Usage: npm run auth:bootstrap-admin -- --uid=<VERIFIED_FIREBASE_UID> --company-id=<COMPANY_UUID> [--project-id=<FIREBASE_PROJECT_ID>] --confirm'
    );
    console.error(
      'Safety: Refusing to run without explicit --uid, --company-id, and --confirm flags.'
    );
    process.exitCode = 1;
    return;
  }

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(companyId)) {
    console.error('Error: --company-id must be a valid UUID.');
    process.exitCode = 1;
    return;
  }

  await db.transaction(async (tx) => {
    const companyRows = await tx
      .select({ id: companyProfiles.id, companyName: companyProfiles.companyName })
      .from(companyProfiles)
      .where(eq(companyProfiles.id, companyId))
      .limit(1);

    if (companyRows.length === 0) {
      throw new Error(`Company profile not found for ID: ${companyId}`);
    }

    const identityConditions = projectId
      ? and(
          eq(userIdentities.firebaseUid, firebaseUid),
          eq(userIdentities.firebaseProjectId, projectId)
        )
      : eq(userIdentities.firebaseUid, firebaseUid);

    const identityRows = await tx
      .select({
        userId: userIdentities.userId,
        email: userIdentities.email,
        emailVerified: userIdentities.emailVerified,
        firebaseProjectId: userIdentities.firebaseProjectId,
        userStatus: users.status,
      })
      .from(userIdentities)
      .innerJoin(users, eq(userIdentities.userId, users.id))
      .where(identityConditions)
      .limit(2);

    if (identityRows.length === 0) {
      throw new Error(
        'No verified Google identity found for this UID. Have the user sign in with Google once before running bootstrap.'
      );
    }

    if (identityRows.length > 1) {
      throw new Error(
        'Multiple project identities match this UID. Specify --project-id=<FIREBASE_PROJECT_ID>.'
      );
    }

    const identity = identityRows[0];
    if (identity.emailVerified !== 1) {
      throw new Error('Target identity email is not verified. Bootstrap refused.');
    }
    if (identity.userStatus !== 'ACTIVE') {
      throw new Error('Target user account is not ACTIVE. Bootstrap refused.');
    }

    const existing = await tx
      .select({
        id: companyMemberships.id,
        status: companyMemberships.status,
        version: companyMemberships.version,
      })
      .from(companyMemberships)
      .where(
        and(
          eq(companyMemberships.userId, identity.userId),
          eq(companyMemberships.companyId, companyId),
          eq(companyMemberships.role, 'COMPANY_ADMIN'),
          isNull(companyMemberships.facilityId)
        )
      )
      .limit(1);

    const now = new Date();
    if (existing.length > 0 && existing[0].status === 'ACTIVE') {
      console.log(
        `Idempotent: COMPANY_ADMIN membership is already ACTIVE for company "${companyRows[0].companyName}" (${companyId}).`
      );
      return;
    }

    if (existing.length > 0) {
      await tx
        .update(companyMemberships)
        .set({
          status: 'ACTIVE',
          version: existing[0].version + 1,
          approvedByUserId: identity.userId,
          approvedAt: now,
          suspendedAt: null,
          suspendedReason: null,
          updatedAt: now,
        })
        .where(eq(companyMemberships.id, existing[0].id));
    } else {
      await tx.insert(companyMemberships).values({
        userId: identity.userId,
        companyId,
        role: 'COMPANY_ADMIN',
        facilityId: null,
        status: 'ACTIVE',
        version: 1,
        approvedByUserId: identity.userId,
        approvedAt: now,
      });
    }

    await tx.insert(accessAuditEvents).values({
      actorUserId: null,
      companyId,
      targetUserId: identity.userId,
      action: 'BOOTSTRAP_FIRST_COMPANY_ADMIN',
      outcome: 'ALLOWED',
      role: 'COMPANY_ADMIN',
      facilityId: null,
      metadataJson: JSON.stringify({
        source: 'adminBootstrapCli',
        firebaseProjectId: identity.firebaseProjectId,
      }),
    });

    console.log(
      `Success: Activated COMPANY_ADMIN membership for user ${identity.userId} on company "${companyRows[0].companyName}".`
    );
  });
}

main()
  .catch((err) => {
    console.error('Bootstrap failed:', err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
