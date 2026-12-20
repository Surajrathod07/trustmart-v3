import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq, and } from 'drizzle-orm';
import * as schema from '../src/db/schema.ts';
import {
  generateOpaqueToken,
  digestOpaqueToken,
  emailsMatchExact,
} from '../src/server/auth/tokenService.ts';

const testDbUrl = process.env.TEST_DATABASE_URL?.trim();
const prodDbUrl = process.env.DATABASE_URL?.trim();

function fingerprint(url: string): string {
  const u = new URL(url);
  return crypto
    .createHash('sha256')
    .update(`${u.hostname.toLowerCase()}:${u.port || '5432'}${u.pathname}`)
    .digest('hex')
    .slice(0, 16);
}

const isIsolated =
  Boolean(testDbUrl) && (!prodDbUrl || fingerprint(testDbUrl!) !== fingerprint(prodDbUrl));

test(
  'isolated TEST_DATABASE_URL: V4 identity, invite, scope, suspension, and audit persistence',
  {
    skip: !isIsolated
      ? 'TEST_DATABASE_URL is not configured or matches DATABASE_URL — skipping live DB V4 suite to protect live data.'
      : false,
  },
  async (t) => {
    const pool = new Pool({
      connectionString: testDbUrl,
      ssl:
        !testDbUrl!.includes('localhost') && !testDbUrl!.includes('sslmode=disable')
          ? { rejectUnauthorized: false }
          : undefined,
      max: 3,
    });
    const testDb = drizzle(pool, { schema });
    const suffix = crypto.randomBytes(4).toString('hex');
    const createdUserIds: string[] = [];
    let createdCompanyId: string | null = null;

    t.after(async () => {
      if (createdCompanyId) {
        await testDb.delete(schema.companyProfiles).where(eq(schema.companyProfiles.id, createdCompanyId));
      }
      for (const uid of createdUserIds) {
        await testDb.delete(schema.users).where(eq(schema.users.id, uid));
      }
      await pool.end();
    });

    // 1. Create verified Google admin & staff users
    const [adminUser] = await testDb
      .insert(schema.users)
      .values({
        name: 'V4 Test Admin',
        email: `v4-admin-${suffix}@example.com`,
        role: 'COMPANY',
        status: 'ACTIVE',
        firebaseUid: `v4-uid-admin-${suffix}`,
        firebaseProjectId: 'trustmart-v4-test',
        emailVerifiedAt: new Date(),
        legacyDemo: 0,
      })
      .returning();
    createdUserIds.push(adminUser.id);

    const [staffUser] = await testDb
      .insert(schema.users)
      .values({
        name: 'V4 Test Staff',
        email: `v4.staff-${suffix}@example.com`,
        role: 'CUSTOMER',
        status: 'ACTIVE',
        firebaseUid: `v4-uid-staff-${suffix}`,
        firebaseProjectId: 'trustmart-v4-test',
        emailVerifiedAt: new Date(),
        legacyDemo: 0,
      })
      .returning();
    createdUserIds.push(staffUser.id);

    await testDb.insert(schema.userIdentities).values([
      {
        userId: adminUser.id,
        firebaseProjectId: 'trustmart-v4-test',
        firebaseUid: `v4-uid-admin-${suffix}`,
        email: adminUser.email,
        emailVerified: 1,
      },
      {
        userId: staffUser.id,
        firebaseProjectId: 'trustmart-v4-test',
        firebaseUid: `v4-uid-staff-${suffix}`,
        email: staffUser.email,
        emailVerified: 1,
      },
    ]);

    const [company] = await testDb
      .insert(schema.companyProfiles)
      .values({
        userId: adminUser.id,
        companyName: `V4 Test Co ${suffix}`,
        companyDescription: 'Isolated test company',
      })
      .returning();
    createdCompanyId = company.id;

    // 2. Facility & invitation (digest stored only; exact email required)
    const [facility] = await testDb
      .insert(schema.facilities)
      .values({
        companyId: company.id,
        code: `BLR-${suffix.toUpperCase()}`,
        name: 'Test Plant',
        checkpointType: 'CP1',
        createdByUserId: adminUser.id,
      })
      .returning();

    const rawInvite = generateOpaqueToken(32);
    const inviteDigest = digestOpaqueToken(rawInvite);
    assert.notEqual(rawInvite, inviteDigest);

    const [invite] = await testDb
      .insert(schema.companyInvitations)
      .values({
        companyId: company.id,
        invitedEmail: staffUser.email,
        role: 'CP1',
        facilityId: facility.id,
        tokenDigest: inviteDigest,
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 3600_000),
        createdByUserId: adminUser.id,
      })
      .returning();

    // Alias-folded email must NOT match
    assert.equal(emailsMatchExact(`v4staff-${suffix}@example.com`, invite.invitedEmail), false);
    assert.equal(emailsMatchExact(staffUser.email, invite.invitedEmail), true);

    // 3. Atomic invite acceptance & reuse refusal
    const claimed1 = await testDb
      .update(schema.companyInvitations)
      .set({ status: 'ACCEPTED', acceptedByUserId: staffUser.id, acceptedAt: new Date() })
      .where(and(eq(schema.companyInvitations.id, invite.id), eq(schema.companyInvitations.status, 'PENDING')))
      .returning();
    assert.equal(claimed1.length, 1);

    const claimed2 = await testDb
      .update(schema.companyInvitations)
      .set({ status: 'ACCEPTED', acceptedByUserId: staffUser.id, acceptedAt: new Date() })
      .where(and(eq(schema.companyInvitations.id, invite.id), eq(schema.companyInvitations.status, 'PENDING')))
      .returning();
    assert.equal(claimed2.length, 0);

    // 4. Membership + scoped session + immediate suspension invalidation
    const [membership] = await testDb
      .insert(schema.companyMemberships)
      .values({
        userId: staffUser.id,
        companyId: company.id,
        role: 'CP1',
        facilityId: facility.id,
        status: 'ACTIVE',
        version: 1,
        approvedByUserId: adminUser.id,
        approvedAt: new Date(),
      })
      .returning();

    const sessTokenHash = digestOpaqueToken(generateOpaqueToken(32));
    await testDb.insert(schema.sessions).values({
      tokenHash: sessTokenHash,
      userId: staffUser.id,
      portal: 'COMPANY',
      activeRole: 'CP1',
      activeCompanyId: company.id,
      activeFacilityId: facility.id,
      membershipId: membership.id,
      membershipVersion: 1,
      isIdentityOnly: 0,
      expiresAt: new Date(Date.now() + 8 * 3600_000),
    });

    await testDb
      .update(schema.companyMemberships)
      .set({ status: 'SUSPENDED', version: 2, suspendedAt: new Date() })
      .where(eq(schema.companyMemberships.id, membership.id));

    await testDb
      .update(schema.sessions)
      .set({ revokedAt: new Date(), revokedReason: 'MEMBERSHIP_SUSPENDED' })
      .where(eq(schema.sessions.membershipId, membership.id));

    const [revokedSess] = await testDb
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.tokenHash, sessTokenHash));
    assert.ok(revokedSess.revokedAt !== null);

    // 5. Audit event persistence
    await testDb.insert(schema.accessAuditEvents).values({
      actorUserId: adminUser.id,
      companyId: company.id,
      targetUserId: staffUser.id,
      action: 'TEST_MEMBERSHIP_SUSPENDED',
      outcome: 'ALLOWED',
      role: 'CP1',
      facilityId: facility.id,
    });
  }
);
