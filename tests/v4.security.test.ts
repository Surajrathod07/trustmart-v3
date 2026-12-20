import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApiApp } from '../src/server/app.ts';
import {
  CUSTODY_TRANSITION_RULES,
  GENESIS_CUSTODY_HASH,
  computeCustodyEventHash,
  evaluateCustodyTransition,
  verifyCustodyChain,
  type VerifiableCustodyEvent,
} from '../src/server/custody/custodyEngine.ts';
import {
  authorizeAction,
  type PolicySubject,
} from '../src/server/auth/policyEngine.ts';
import {
  buildQrPayload,
  generateProductToken,
  hashProductToken,
  parseQrPayload,
  timingSafeEqualHex,
} from '../src/server/crypto/cryptoService.ts';

async function withApiServer(run: (baseUrl: string) => Promise<void>) {
  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function makeSubject(overrides: Partial<PolicySubject>): PolicySubject {
  return {
    userId: 'user-default',
    userStatus: 'ACTIVE',
    emailVerified: true,
    portal: 'COMPANY',
    isIdentityOnly: false,
    activeRole: 'CP1',
    activeCompanyId: 'company-a',
    activeFacilityId: 'facility-a1',
    membershipId: 'mem-1',
    membershipStatus: 'ACTIVE',
    membershipVersion: 1,
    sessionMembershipVersion: 1,
    sessionRevoked: false,
    ...overrides,
  };
}

test('T02/T03/T11: full Express API blocks unauthenticated calls, cross-site CSRF mutations, and sets no-store on /api/*', async () => {
  await withApiServer(async (baseUrl) => {
    // Protected endpoints fail closed with 401
    for (const [method, path] of [
      ['GET', '/api/company/dashboard'],
      ['GET', '/api/company/products'],
      ['GET', '/api/company/orders'],
      ['GET', '/api/company/puf/seals'],
      ['GET', '/api/company/puf/calibration'],
      ['GET', '/api/customer/orders'],
      ['POST', '/api/customer/verify'],
      ['POST', '/api/customer/puf/challenge/start'],
      ['GET', '/api/admin/memberships'],
      ['GET', '/api/custody/units'],
      ['POST', '/api/custody/handover'],
    ] as const) {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(method === 'POST' ? { body: JSON.stringify({}) } : {}),
      });
      assert.equal(res.status, 401, `Expected 401 for ${method} ${path}`);
      const cacheControl = res.headers.get('cache-control') || '';
      assert.ok(cacheControl.includes('no-store'), `Expected no-store header on ${path}`);
    }

    // Cross-origin CSRF mutation blocked with 403
    const csrfRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example.org',
      },
      body: '{}',
    });
    assert.equal(csrfRes.status, 403);

    // Unknown API route returns clean 404 JSON without stack traces
    const notFoundRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
    const nfBody = (await notFoundRes.json()) as { error: string };
    assert.equal(nfBody.error, 'API endpoint not found');
  });
});

test('T02: cross-tenant, cross-facility, unassigned courier, and wrong-role access are strictly denied', () => {
  const cp2 = makeSubject({ userId: 'u-cp2', activeRole: 'CP2', activeFacilityId: 'fac-inv-1' });
  const cp4 = makeSubject({ userId: 'u-cp4-a', activeRole: 'CP4', activeFacilityId: 'fac-del-1' });
  const custA = makeSubject({
    userId: 'cust-a',
    portal: 'CUSTOMER',
    activeRole: 'CUSTOMER',
    activeCompanyId: null,
    activeFacilityId: null,
    membershipId: null,
  });

  // Inventory (CP2) cannot mint units or enroll PUF seals
  assert.equal(authorizeAction(cp2, 'cp1:units:mint', { companyId: 'company-a' }).allowed, false);
  assert.equal(authorizeAction(cp2, 'cp1:puf:enroll', { companyId: 'company-a' }).allowed, false);

  // Inventory cannot access another company or facility
  assert.equal(
    authorizeAction(cp2, 'company:orders:read', { companyId: 'company-b' }).code,
    'TENANT_MISMATCH'
  );
  assert.equal(
    authorizeAction(cp2, 'company:orders:read', {
      companyId: 'company-a',
      facilityId: 'fac-inv-2',
    }).code,
    'FACILITY_MISMATCH'
  );

  // Unassigned CP4 cannot act on another courier's parcel
  assert.equal(
    authorizeAction(cp4, 'custody:handover', {
      companyId: 'company-a',
      assignedUserId: 'u-cp4-b',
    }).code,
    'NOT_ASSIGNED'
  );

  // Customer cannot view another buyer's order
  assert.equal(
    authorizeAction(custA, 'customer:orders:read', { ownerUserId: 'cust-b' }).code,
    'OWNERSHIP_MISMATCH'
  );

  // Customer cannot access company custody routes
  assert.equal(authorizeAction(custA, 'custody:read').allowed, false);
});

test('T07: CP3 mismatch forces DISCREPANCY_HOLD, preserves CP2 history, blocks CP4, and blocks self-resolution', () => {
  const unitId = 'unit-t07';
  const companyId = 'company-a';
  const orderId = 'order-t07';
  const chain: VerifiableCustodyEvent[] = [];

  function appendEvent(
    eventType: VerifiableCustodyEvent['eventType'],
    fromStage: VerifiableCustodyEvent['fromStage'],
    toStage: VerifiableCustodyEvent['toStage'],
    actorUserId: string,
    actorRole: VerifiableCustodyEvent['actorRole'],
    qrCheckPassed: boolean,
    sealCheckStatus: VerifiableCustodyEvent['sealCheckStatus'],
    createdAtIso: string
  ) {
    const prevEventHash = chain.length === 0 ? GENESIS_CUSTODY_HASH : chain[chain.length - 1].eventHash;
    const eventHash = computeCustodyEventHash({
      prevEventHash,
      companyId,
      productUnitId: unitId,
      orderId,
      eventType,
      fromStage,
      toStage,
      actorUserId,
      actorRole,
      qrCheckPassed,
      sealCheckStatus,
      createdAtIso,
    });
    chain.push({
      prevEventHash,
      companyId,
      productUnitId: unitId,
      orderId,
      eventType,
      fromStage,
      toStage,
      actorUserId,
      actorRole,
      qrCheckPassed,
      sealCheckStatus,
      createdAtIso,
      eventHash,
    });
  }

  // CP2 verifies and releases
  const cp2Release = evaluateCustodyTransition({
    currentStage: 'AT_INVENTORY',
    holdFlag: false,
    eventType: 'INVENTORY_RELEASED',
    actorUserId: 'cp2-user',
    actorRole: 'CP2',
    assignedCourierUserId: null,
    qrCheckPassed: true,
    sealCheckStatus: 'PASSED',
  });
  assert.equal(cp2Release.allowed, true);
  assert.equal(cp2Release.toStage, 'IN_TRANSIT_TO_DISPATCH');
  appendEvent(
    'INVENTORY_RELEASED',
    'AT_INVENTORY',
    'IN_TRANSIT_TO_DISPATCH',
    'cp2-user',
    'CP2',
    true,
    'PASSED',
    '2026-12-20T10:00:00.000Z'
  );

  // CP3 presents same QR with MISMATCH seal
  const cp3Attempt = evaluateCustodyTransition({
    currentStage: 'IN_TRANSIT_TO_DISPATCH',
    holdFlag: false,
    eventType: 'DISPATCH_RECEIVED',
    actorUserId: 'cp3-user',
    actorRole: 'CP3',
    assignedCourierUserId: null,
    qrCheckPassed: true,
    sealCheckStatus: 'MISMATCH',
  });
  assert.equal(cp3Attempt.allowed, true);
  assert.equal(cp3Attempt.forcedHold, true);
  assert.equal(cp3Attempt.toStage, 'DISCREPANCY_HOLD');
  appendEvent(
    'DISPATCH_RECEIVED',
    'IN_TRANSIT_TO_DISPATCH',
    'DISCREPANCY_HOLD',
    'cp3-user',
    'CP3',
    true,
    'MISMATCH',
    '2026-12-20T10:05:00.000Z'
  );

  // CP4 cannot pick up held unit
  const cp4Blocked = evaluateCustodyTransition({
    currentStage: 'DISCREPANCY_HOLD',
    holdFlag: true,
    eventType: 'DELIVERY_PICKED_UP',
    actorUserId: 'cp4-user',
    actorRole: 'CP4',
    assignedCourierUserId: 'cp4-user',
    qrCheckPassed: true,
    sealCheckStatus: 'PASSED',
  });
  assert.equal(cp4Blocked.allowed, false);
  assert.equal(cp4Blocked.code, 'UNIT_ON_HOLD');

  // Reporter cannot resolve own discrepancy (even if holding COMPANY_ADMIN)
  const selfResolve = evaluateCustodyTransition({
    currentStage: 'DISCREPANCY_HOLD',
    holdFlag: true,
    eventType: 'DISCREPANCY_RESOLVED',
    actorUserId: 'cp3-user',
    actorRole: 'COMPANY_ADMIN',
    assignedCourierUserId: null,
    qrCheckPassed: false,
    sealCheckStatus: 'NOT_CHECKED',
    discrepancyReporterUserId: 'cp3-user',
  });
  assert.equal(selfResolve.allowed, false);
  assert.equal(selfResolve.code, 'SELF_APPROVAL_DENIED');

  // Independent admin clears back to AT_INVENTORY (cannot turn mismatch directly into DELIVERED)
  const adminResolve = evaluateCustodyTransition({
    currentStage: 'DISCREPANCY_HOLD',
    holdFlag: true,
    eventType: 'DISCREPANCY_RESOLVED',
    actorUserId: 'admin-independent',
    actorRole: 'COMPANY_ADMIN',
    assignedCourierUserId: null,
    qrCheckPassed: false,
    sealCheckStatus: 'NOT_CHECKED',
    discrepancyReporterUserId: 'cp3-user',
  });
  assert.equal(adminResolve.allowed, true);
  assert.equal(adminResolve.toStage, 'AT_INVENTORY');
  assert.equal(adminResolve.orderStatusSync, undefined);
  appendEvent(
    'DISCREPANCY_RESOLVED',
    'DISCREPANCY_HOLD',
    'AT_INVENTORY',
    'admin-independent',
    'COMPANY_ADMIN',
    false,
    'NOT_CHECKED',
    '2026-12-20T10:12:00.000Z'
  );

  // Entire chain remains valid and still retains the original CP3 MISMATCH record
  assert.equal(verifyCustodyChain(chain).valid, true);
  assert.equal(chain[1].sealCheckStatus, 'MISMATCH');
  assert.equal(chain[0].toStage, 'IN_TRANSIT_TO_DISPATCH');
});

test('T08/V3 compatibility: out-of-order transitions blocked and TM1 QR hashes match in constant time', () => {
  // Confirm single source of transition truth blocks skipped stages
  assert.equal(CUSTODY_TRANSITION_RULES.DISPATCH_RELEASED.requiresQrCheck, true);
  assert.equal(
    evaluateCustodyTransition({
      currentStage: 'AT_FACTORY',
      holdFlag: false,
      eventType: 'DISPATCH_RELEASED',
      actorUserId: 'cp3',
      actorRole: 'CP3',
      assignedCourierUserId: 'cp4',
      qrCheckPassed: true,
      sealCheckStatus: 'PASSED',
    }).code,
    'INVALID_STAGE_TRANSITION'
  );

  // V3 TM1 QR token format & constant-time hash comparison
  const token = generateProductToken();
  const payload = buildQrPayload(token);
  const parsed = parseQrPayload(payload);
  assert.equal(parsed.valid, true);
  assert.ok(parsed.token);
  assert.equal(timingSafeEqualHex(hashProductToken(parsed.token!), hashProductToken(token)), true);
  assert.equal(parseQrPayload('https://phishing.example/qr').valid, false);
});
