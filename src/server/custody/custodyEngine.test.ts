import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GENESIS_CUSTODY_HASH,
  computeCustodyEventHash,
  evaluateCustodyTransition,
  verifyCustodyChain,
  type VerifiableCustodyEvent,
} from './custodyEngine.ts';

test('enforces strict CP1 -> CP2 -> CP3 -> CP4 custody sequence and order synchronization', () => {
  // CP1 bind + release
  const bind = evaluateCustodyTransition({
    currentStage: 'AT_FACTORY',
    holdFlag: false,
    eventType: 'FACTORY_BOUND',
    actorUserId: 'cp1-user',
    actorRole: 'CP1',
    assignedCourierUserId: null,
    qrCheckPassed: true,
    sealCheckStatus: 'PASSED',
  });
  assert.equal(bind.allowed, true);
  assert.equal(bind.orderStatusSync, 'PROCESSING');

  const releaseFactory = evaluateCustodyTransition({
    currentStage: 'AT_FACTORY',
    holdFlag: false,
    eventType: 'FACTORY_RELEASED',
    actorUserId: 'cp1-user',
    actorRole: 'CP1',
    assignedCourierUserId: null,
    qrCheckPassed: true,
    sealCheckStatus: 'PASSED',
  });
  assert.equal(releaseFactory.toStage, 'IN_TRANSIT_TO_INVENTORY');

  // CP2 cannot skip directly to DISPATCH_RELEASED
  const illegalSkip = evaluateCustodyTransition({
    currentStage: 'IN_TRANSIT_TO_INVENTORY',
    holdFlag: false,
    eventType: 'DISPATCH_RELEASED',
    actorUserId: 'cp2-user',
    actorRole: 'CP2',
    assignedCourierUserId: 'cp4-user',
    qrCheckPassed: true,
    sealCheckStatus: 'PASSED',
  });
  assert.equal(illegalSkip.allowed, false);

  // CP3 release requires courier assigned and syncs order -> SHIPPED
  const noCourier = evaluateCustodyTransition({
    currentStage: 'AT_DISPATCH_HUB',
    holdFlag: false,
    eventType: 'DISPATCH_RELEASED',
    actorUserId: 'cp3-user',
    actorRole: 'CP3',
    assignedCourierUserId: null,
    qrCheckPassed: true,
    sealCheckStatus: 'PASSED',
  });
  assert.equal(noCourier.code, 'COURIER_REQUIRED');

  const shipOk = evaluateCustodyTransition({
    currentStage: 'AT_DISPATCH_HUB',
    holdFlag: false,
    eventType: 'DISPATCH_RELEASED',
    actorUserId: 'cp3-user',
    actorRole: 'CP3',
    assignedCourierUserId: 'cp4-user',
    qrCheckPassed: true,
    sealCheckStatus: 'PASSED',
  });
  assert.equal(shipOk.allowed, true);
  assert.equal(shipOk.orderStatusSync, 'SHIPPED');

  // CP4 handover restricted to assigned courier and syncs order -> DELIVERED
  const wrongCourier = evaluateCustodyTransition({
    currentStage: 'OUT_FOR_DELIVERY',
    holdFlag: false,
    eventType: 'DELIVERY_HANDOVER_VERIFIED',
    actorUserId: 'other-cp4',
    actorRole: 'CP4',
    assignedCourierUserId: 'cp4-user',
    qrCheckPassed: true,
    sealCheckStatus: 'PASSED',
  });
  assert.equal(wrongCourier.code, 'COURIER_NOT_ASSIGNED');

  const delivered = evaluateCustodyTransition({
    currentStage: 'OUT_FOR_DELIVERY',
    holdFlag: false,
    eventType: 'DELIVERY_HANDOVER_VERIFIED',
    actorUserId: 'cp4-user',
    actorRole: 'CP4',
    assignedCourierUserId: 'cp4-user',
    qrCheckPassed: true,
    sealCheckStatus: 'PASSED',
  });
  assert.equal(delivered.allowed, true);
  assert.equal(delivered.orderStatusSync, 'DELIVERED');
});

test('forces DISCREPANCY_HOLD on seal mismatch/tamper and enforces separation of duties for COMPANY_ADMIN', () => {
  const mismatch = evaluateCustodyTransition({
    currentStage: 'IN_TRANSIT_TO_INVENTORY',
    holdFlag: false,
    eventType: 'INVENTORY_RECEIVED',
    actorUserId: 'cp2-user',
    actorRole: 'CP2',
    assignedCourierUserId: null,
    qrCheckPassed: true,
    sealCheckStatus: 'MISMATCH',
  });
  assert.equal(mismatch.allowed, true);
  assert.equal(mismatch.code, 'FORCED_DISCREPANCY_HOLD');
  assert.equal(mismatch.toStage, 'DISCREPANCY_HOLD');
  assert.equal(mismatch.forcedHold, true);

  // Unit on hold cannot move forward
  const blockedForward = evaluateCustodyTransition({
    currentStage: 'DISCREPANCY_HOLD',
    holdFlag: true,
    eventType: 'INVENTORY_RELEASED',
    actorUserId: 'cp2-user',
    actorRole: 'CP2',
    assignedCourierUserId: null,
    qrCheckPassed: true,
    sealCheckStatus: 'PASSED',
  });
  assert.equal(blockedForward.code, 'UNIT_ON_HOLD');

  // COMPANY_ADMIN cannot execute operational handovers
  const adminHandover = evaluateCustodyTransition({
    currentStage: 'AT_FACTORY',
    holdFlag: false,
    eventType: 'FACTORY_RELEASED',
    actorUserId: 'admin-1',
    actorRole: 'COMPANY_ADMIN',
    assignedCourierUserId: null,
    qrCheckPassed: true,
    sealCheckStatus: 'PASSED',
  });
  assert.equal(adminHandover.code, 'ADMIN_SEPARATION_OF_DUTIES');

  // Admin cannot resolve their own flagged discrepancy
  const selfResolve = evaluateCustodyTransition({
    currentStage: 'DISCREPANCY_HOLD',
    holdFlag: true,
    eventType: 'DISCREPANCY_RESOLVED',
    actorUserId: 'admin-1',
    actorRole: 'COMPANY_ADMIN',
    assignedCourierUserId: null,
    qrCheckPassed: false,
    sealCheckStatus: 'NOT_CHECKED',
    discrepancyReporterUserId: 'admin-1',
  });
  assert.equal(selfResolve.code, 'SELF_APPROVAL_DENIED');

  // Independent admin can resolve another actor's discrepancy
  const indepResolve = evaluateCustodyTransition({
    currentStage: 'DISCREPANCY_HOLD',
    holdFlag: true,
    eventType: 'DISCREPANCY_RESOLVED',
    actorUserId: 'admin-2',
    actorRole: 'COMPANY_ADMIN',
    assignedCourierUserId: null,
    qrCheckPassed: false,
    sealCheckStatus: 'NOT_CHECKED',
    discrepancyReporterUserId: 'cp2-user',
  });
  assert.equal(indepResolve.allowed, true);
  assert.equal(indepResolve.toStage, 'AT_INVENTORY');
});

test('SHA-256 custody hash chain detects payload tampering and broken links', () => {
  const base1 = {
    prevEventHash: GENESIS_CUSTODY_HASH,
    companyId: 'comp-1',
    productUnitId: 'unit-1',
    orderId: 'ord-1',
    eventType: 'FACTORY_BOUND' as const,
    fromStage: 'AT_FACTORY' as const,
    toStage: 'AT_FACTORY' as const,
    actorUserId: 'cp1-user',
    actorRole: 'CP1' as const,
    qrCheckPassed: true,
    sealCheckStatus: 'PASSED' as const,
    createdAtIso: '2026-12-20T10:00:00.000Z',
  };
  const ev1: VerifiableCustodyEvent = { ...base1, eventHash: computeCustodyEventHash(base1) };

  const base2 = {
    ...base1,
    prevEventHash: ev1.eventHash,
    eventType: 'FACTORY_RELEASED' as const,
    toStage: 'IN_TRANSIT_TO_INVENTORY' as const,
    createdAtIso: '2026-12-20T10:05:00.000Z',
  };
  const ev2: VerifiableCustodyEvent = { ...base2, eventHash: computeCustodyEventHash(base2) };

  assert.equal(verifyCustodyChain([ev1, ev2]).valid, true);

  // Tamper seal status on event 1
  const tampered1 = { ...ev1, sealCheckStatus: 'TAMPERED' as const };
  const checkTampered = verifyCustodyChain([tampered1, ev2]);
  assert.equal(checkTampered.valid, false);
  assert.equal(checkTampered.brokenAtIndex, 0);

  // Drop event 1 (broken prev hash link on event 2)
  const checkBroken = verifyCustodyChain([ev2]);
  assert.equal(checkBroken.valid, false);
  assert.equal(checkBroken.brokenAtIndex, 0);
});
