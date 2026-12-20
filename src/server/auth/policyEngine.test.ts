import test from 'node:test';
import assert from 'node:assert/strict';
import { authorizeAction, type PolicySubject } from './policyEngine.ts';

function makeSubject(overrides: Partial<PolicySubject> = {}): PolicySubject {
  return {
    userId: 'user-1',
    userStatus: 'ACTIVE',
    emailVerified: true,
    portal: 'COMPANY',
    isIdentityOnly: false,
    activeRole: 'CP1',
    activeCompanyId: 'comp-a',
    activeFacilityId: 'fac-1',
    membershipId: 'mem-1',
    membershipStatus: 'ACTIVE',
    membershipVersion: 1,
    sessionMembershipVersion: 1,
    sessionRevoked: false,
    ...overrides,
  };
}

test('denies unauthenticated, revoked, suspended, and unverified subjects', () => {
  assert.equal(authorizeAction(null, 'company:dashboard:read').code, 'UNAUTHENTICATED');
  assert.equal(
    authorizeAction(makeSubject({ sessionRevoked: true }), 'company:dashboard:read').code,
    'SESSION_REVOKED'
  );
  assert.equal(
    authorizeAction(makeSubject({ userStatus: 'SUSPENDED' }), 'company:dashboard:read').code,
    'USER_SUSPENDED'
  );
  assert.equal(
    authorizeAction(makeSubject({ emailVerified: false }), 'company:dashboard:read').code,
    'EMAIL_NOT_VERIFIED'
  );
  assert.equal(
    authorizeAction(makeSubject({ isIdentityOnly: true, activeRole: null }), 'company:dashboard:read')
      .code,
    'SCOPE_NOT_ACTIVATED'
  );
});

test('enforces membership status and version match on staff sessions', () => {
  assert.equal(
    authorizeAction(makeSubject({ membershipStatus: 'SUSPENDED' }), 'company:orders:read').code,
    'MEMBERSHIP_INACTIVE'
  );
  assert.equal(
    authorizeAction(
      makeSubject({ membershipVersion: 2, sessionMembershipVersion: 1 }),
      'company:orders:read'
    ).code,
    'MEMBERSHIP_VERSION_STALE'
  );
});

test('enforces separation of duties: COMPANY_ADMIN cannot process units or enroll/revoke seals', () => {
  const admin = makeSubject({ activeRole: 'COMPANY_ADMIN' });
  assert.equal(authorizeAction(admin, 'admin:invitations:manage').allowed, true);
  assert.equal(authorizeAction(admin, 'admin:memberships:manage').allowed, true);
  assert.equal(authorizeAction(admin, 'company:dashboard:read').allowed, true);

  for (const op of [
    'cp1:products:write',
    'cp1:units:mint',
    'cp1:units:revoke',
    'cp1:puf:enroll',
    'cp1:puf:seals:revoke',
    'cp1:puf:calibration:write',
    'checkpoint:orders:update_status',
  ] as const) {
    const decision = authorizeAction(admin, op);
    assert.equal(decision.allowed, false, `Expected COMPANY_ADMIN to be denied for ${op}`);
    assert.equal(decision.code, 'ADMIN_SEPARATION_OF_DUTIES');
  }
});

test('enforces CP1-CP4 checkpoint role restrictions and order status transitions', () => {
  const cp1 = makeSubject({ activeRole: 'CP1' });
  const cp2 = makeSubject({ activeRole: 'CP2' });
  const cp3 = makeSubject({ activeRole: 'CP3' });
  const cp4 = makeSubject({ activeRole: 'CP4' });

  assert.equal(authorizeAction(cp1, 'cp1:units:mint').allowed, true);
  assert.equal(authorizeAction(cp1, 'cp1:puf:enroll').allowed, true);
  assert.equal(authorizeAction(cp2, 'cp1:units:mint').allowed, false);
  assert.equal(authorizeAction(cp3, 'cp1:puf:enroll').allowed, false);
  assert.equal(authorizeAction(cp4, 'cp1:units:revoke').allowed, false);

  assert.equal(
    authorizeAction(cp1, 'checkpoint:orders:update_status', { orderTargetStatus: 'PROCESSING' })
      .allowed,
    true
  );
  assert.equal(
    authorizeAction(cp2, 'checkpoint:orders:update_status', { orderTargetStatus: 'PROCESSING' })
      .allowed,
    false
  );
  assert.equal(
    authorizeAction(cp3, 'checkpoint:orders:update_status', { orderTargetStatus: 'SHIPPED' })
      .allowed,
    true
  );
  assert.equal(
    authorizeAction(cp4, 'checkpoint:orders:update_status', { orderTargetStatus: 'SHIPPED' })
      .allowed,
    false
  );
  assert.equal(
    authorizeAction(cp4, 'checkpoint:orders:update_status', { orderTargetStatus: 'DELIVERED' })
      .allowed,
    true
  );
});

test('enforces tenant, facility, parcel assignment, ownership, and self-approval isolation', () => {
  const staff = makeSubject({ activeCompanyId: 'comp-a', activeFacilityId: 'fac-1' });
  assert.equal(
    authorizeAction(staff, 'company:orders:read', { companyId: 'comp-b' }).code,
    'TENANT_MISMATCH'
  );
  assert.equal(
    authorizeAction(staff, 'company:orders:read', { companyId: 'comp-a', facilityId: 'fac-2' }).code,
    'FACILITY_MISMATCH'
  );

  const cp4 = makeSubject({ activeRole: 'CP4', userId: 'driver-1' });
  assert.equal(
    authorizeAction(cp4, 'checkpoint:orders:update_status', {
      orderTargetStatus: 'DELIVERED',
      assignedUserId: 'driver-2',
    }).code,
    'NOT_ASSIGNED'
  );

  const customer = makeSubject({
    portal: 'CUSTOMER',
    activeRole: 'CUSTOMER',
    activeCompanyId: null,
    activeFacilityId: null,
    membershipId: null,
    membershipStatus: null,
    membershipVersion: null,
    sessionMembershipVersion: null,
  });
  assert.equal(authorizeAction(customer, 'customer:orders:read', { ownerUserId: 'user-1' }).allowed, true);
  assert.equal(authorizeAction(customer, 'customer:orders:read', { ownerUserId: 'user-2' }).code, 'OWNERSHIP_MISMATCH');
  assert.equal(authorizeAction(customer, 'company:dashboard:read').code, 'ROLE_FORBIDDEN');
  assert.equal(
    authorizeAction({ ...customer, portal: 'COMPANY' }, 'customer:orders:read').code,
    'PORTAL_MISMATCH'
  );

  const admin = makeSubject({ activeRole: 'COMPANY_ADMIN', userId: 'admin-1' });
  assert.equal(
    authorizeAction(admin, 'admin:applications:review', { incidentActorUserId: 'admin-1' }).code,
    'SELF_APPROVAL_DENIED'
  );
});
