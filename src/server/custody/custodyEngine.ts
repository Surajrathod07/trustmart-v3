import crypto from 'node:crypto';
import type { V4Role } from '../../shared/authRoles.ts';

export type CustodyStage =
  | 'AT_FACTORY'
  | 'IN_TRANSIT_TO_INVENTORY'
  | 'AT_INVENTORY'
  | 'DISCREPANCY_HOLD'
  | 'IN_TRANSIT_TO_DISPATCH'
  | 'AT_DISPATCH_HUB'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED_TO_CUSTOMER';

export type CustodyEventType =
  | 'FACTORY_BOUND'
  | 'FACTORY_RELEASED'
  | 'INVENTORY_RECEIVED'
  | 'INVENTORY_HELD'
  | 'INVENTORY_RELEASED'
  | 'DISPATCH_RECEIVED'
  | 'COURIER_ASSIGNED'
  | 'DISPATCH_RELEASED'
  | 'DELIVERY_PICKED_UP'
  | 'DELIVERY_HANDOVER_VERIFIED'
  | 'DISCREPANCY_FLAGGED'
  | 'DISCREPANCY_RESOLVED';

export type SealCheckStatus =
  | 'NOT_CHECKED'
  | 'PASSED'
  | 'MISMATCH'
  | 'QUALITY_INSUFFICIENT'
  | 'TAMPERED';

export const GENESIS_CUSTODY_HASH = '0'.repeat(64);

export interface CustodyTransitionRule {
  eventType: CustodyEventType;
  allowedFromStages: readonly CustodyStage[];
  toStage: CustodyStage;
  allowedRoles: readonly V4Role[];
  requiresQrCheck: boolean;
  requiresCourierAssigned: boolean;
  requiresAssignedCourierMatch: boolean;
  orderStatusSync?: 'PROCESSING' | 'SHIPPED' | 'DELIVERED';
  description: string;
}

export const CUSTODY_TRANSITION_RULES: Record<CustodyEventType, CustodyTransitionRule> = {
  FACTORY_BOUND: {
    eventType: 'FACTORY_BOUND',
    allowedFromStages: ['AT_FACTORY'],
    toStage: 'AT_FACTORY',
    allowedRoles: ['CP1'],
    requiresQrCheck: true,
    requiresCourierAssigned: false,
    requiresAssignedCourierMatch: false,
    orderStatusSync: 'PROCESSING',
    description: 'Bind verified physical unit to customer order at factory.',
  },
  FACTORY_RELEASED: {
    eventType: 'FACTORY_RELEASED',
    allowedFromStages: ['AT_FACTORY'],
    toStage: 'IN_TRANSIT_TO_INVENTORY',
    allowedRoles: ['CP1'],
    requiresQrCheck: true,
    requiresCourierAssigned: false,
    requiresAssignedCourierMatch: false,
    description: 'Release verified unit from factory toward inventory warehouse.',
  },
  INVENTORY_RECEIVED: {
    eventType: 'INVENTORY_RECEIVED',
    allowedFromStages: ['IN_TRANSIT_TO_INVENTORY'],
    toStage: 'AT_INVENTORY',
    allowedRoles: ['CP2'],
    requiresQrCheck: true,
    requiresCourierAssigned: false,
    requiresAssignedCourierMatch: false,
    description: 'Receive and inspect unit entering warehouse.',
  },
  INVENTORY_HELD: {
    eventType: 'INVENTORY_HELD',
    allowedFromStages: ['IN_TRANSIT_TO_INVENTORY', 'AT_INVENTORY'],
    toStage: 'DISCREPANCY_HOLD',
    allowedRoles: ['CP2'],
    requiresQrCheck: false,
    requiresCourierAssigned: false,
    requiresAssignedCourierMatch: false,
    description: 'Place unit on discrepancy hold pending independent review.',
  },
  INVENTORY_RELEASED: {
    eventType: 'INVENTORY_RELEASED',
    allowedFromStages: ['AT_INVENTORY'],
    toStage: 'IN_TRANSIT_TO_DISPATCH',
    allowedRoles: ['CP2'],
    requiresQrCheck: true,
    requiresCourierAssigned: false,
    requiresAssignedCourierMatch: false,
    description: 'Verify outbound stock and release to dispatch hub.',
  },
  DISPATCH_RECEIVED: {
    eventType: 'DISPATCH_RECEIVED',
    allowedFromStages: ['IN_TRANSIT_TO_DISPATCH'],
    toStage: 'AT_DISPATCH_HUB',
    allowedRoles: ['CP3'],
    requiresQrCheck: true,
    requiresCourierAssigned: false,
    requiresAssignedCourierMatch: false,
    description: 'Receive parcel at dispatch hub and confirm integrity.',
  },
  COURIER_ASSIGNED: {
    eventType: 'COURIER_ASSIGNED',
    allowedFromStages: ['AT_DISPATCH_HUB'],
    toStage: 'AT_DISPATCH_HUB',
    allowedRoles: ['CP3'],
    requiresQrCheck: false,
    requiresCourierAssigned: true,
    requiresAssignedCourierMatch: false,
    description: 'Assign eligible active CP4 delivery courier.',
  },
  DISPATCH_RELEASED: {
    eventType: 'DISPATCH_RELEASED',
    allowedFromStages: ['AT_DISPATCH_HUB'],
    toStage: 'OUT_FOR_DELIVERY',
    allowedRoles: ['CP3'],
    requiresQrCheck: true,
    requiresCourierAssigned: true,
    requiresAssignedCourierMatch: false,
    orderStatusSync: 'SHIPPED',
    description: 'Verify and release parcel to assigned delivery courier.',
  },
  DELIVERY_PICKED_UP: {
    eventType: 'DELIVERY_PICKED_UP',
    allowedFromStages: ['OUT_FOR_DELIVERY'],
    toStage: 'OUT_FOR_DELIVERY',
    allowedRoles: ['CP4'],
    requiresQrCheck: true,
    requiresCourierAssigned: true,
    requiresAssignedCourierMatch: true,
    description: 'Assigned courier confirms parcel pickup and seal check.',
  },
  DELIVERY_HANDOVER_VERIFIED: {
    eventType: 'DELIVERY_HANDOVER_VERIFIED',
    allowedFromStages: ['OUT_FOR_DELIVERY'],
    toStage: 'DELIVERED_TO_CUSTOMER',
    allowedRoles: ['CP4'],
    requiresQrCheck: true,
    requiresCourierAssigned: true,
    requiresAssignedCourierMatch: true,
    orderStatusSync: 'DELIVERED',
    description: 'Verify doorstep handover and synchronize order delivery status.',
  },
  DISCREPANCY_FLAGGED: {
    eventType: 'DISCREPANCY_FLAGGED',
    allowedFromStages: [
      'AT_FACTORY',
      'IN_TRANSIT_TO_INVENTORY',
      'AT_INVENTORY',
      'IN_TRANSIT_TO_DISPATCH',
      'AT_DISPATCH_HUB',
      'OUT_FOR_DELIVERY',
    ],
    toStage: 'DISCREPANCY_HOLD',
    allowedRoles: ['CP1', 'CP2', 'CP3', 'CP4'],
    requiresQrCheck: false,
    requiresCourierAssigned: false,
    requiresAssignedCourierMatch: false,
    description: 'Flag tamper or mismatch discrepancy and place unit on hold.',
  },
  DISCREPANCY_RESOLVED: {
    eventType: 'DISCREPANCY_RESOLVED',
    allowedFromStages: ['DISCREPANCY_HOLD'],
    toStage: 'AT_INVENTORY',
    allowedRoles: ['COMPANY_ADMIN'],
    requiresQrCheck: false,
    requiresCourierAssigned: false,
    requiresAssignedCourierMatch: false,
    description: 'Independent administrator resolution of a flagged discrepancy.',
  },
};

export interface EvaluateTransitionInput {
  currentStage: CustodyStage;
  holdFlag: boolean;
  eventType: CustodyEventType;
  actorUserId: string;
  actorRole: V4Role;
  assignedCourierUserId: string | null;
  targetCourierUserId?: string | null;
  qrCheckPassed: boolean;
  sealCheckStatus: SealCheckStatus;
  discrepancyReporterUserId?: string | null;
}

export interface EvaluateTransitionResult {
  allowed: boolean;
  code: string;
  reason: string;
  statusCode: number;
  toStage?: CustodyStage;
  forcedHold?: boolean;
  orderStatusSync?: 'PROCESSING' | 'SHIPPED' | 'DELIVERED';
}

export function evaluateCustodyTransition(
  input: EvaluateTransitionInput
): EvaluateTransitionResult {
  const rule = CUSTODY_TRANSITION_RULES[input.eventType];
  if (!rule) {
    return {
      allowed: false,
      code: 'UNKNOWN_EVENT',
      reason: 'Unsupported custody event type.',
      statusCode: 400,
    };
  }

  // Separation of duties: COMPANY_ADMIN cannot perform operational handovers
  if (
    input.actorRole === 'COMPANY_ADMIN' &&
    input.eventType !== 'DISCREPANCY_RESOLVED'
  ) {
    return {
      allowed: false,
      code: 'ADMIN_SEPARATION_OF_DUTIES',
      reason:
        'Company Administrators cannot execute physical unit handovers or mark seals as passed.',
      statusCode: 403,
    };
  }

  if (!rule.allowedRoles.includes(input.actorRole)) {
    return {
      allowed: false,
      code: 'CHECKPOINT_ROLE_DENIED',
      reason: `Active role (${input.actorRole}) cannot perform ${input.eventType}.`,
      statusCode: 403,
    };
  }

  // Separation of approval from processing on discrepancy resolution
  if (
    input.eventType === 'DISCREPANCY_RESOLVED' &&
    input.discrepancyReporterUserId &&
    input.discrepancyReporterUserId === input.actorUserId
  ) {
    return {
      allowed: false,
      code: 'SELF_APPROVAL_DENIED',
      reason: 'You cannot resolve a discrepancy that you personally flagged.',
      statusCode: 403,
    };
  }

  if (
    input.holdFlag &&
    input.eventType !== 'DISCREPANCY_RESOLVED' &&
    input.eventType !== 'DISCREPANCY_FLAGGED' &&
    input.eventType !== 'INVENTORY_HELD'
  ) {
    return {
      allowed: false,
      code: 'UNIT_ON_HOLD',
      reason: 'This unit is on discrepancy hold and cannot move forward until independently cleared.',
      statusCode: 409,
    };
  }

  if (!rule.allowedFromStages.includes(input.currentStage)) {
    return {
      allowed: false,
      code: 'INVALID_STAGE_TRANSITION',
      reason: `Cannot perform ${input.eventType} while unit is in stage ${input.currentStage}.`,
      statusCode: 409,
    };
  }

  // Automatically force hold if seal check fails with mismatch or tamper
  const isSealFailure =
    input.sealCheckStatus === 'MISMATCH' || input.sealCheckStatus === 'TAMPERED';
  if (
    isSealFailure &&
    input.eventType !== 'DISCREPANCY_FLAGGED' &&
    input.eventType !== 'INVENTORY_HELD'
  ) {
    return {
      allowed: true,
      code: 'FORCED_DISCREPANCY_HOLD',
      reason: `Seal check reported ${input.sealCheckStatus}; unit automatically placed on DISCREPANCY_HOLD.`,
      statusCode: 200,
      toStage: 'DISCREPANCY_HOLD',
      forcedHold: true,
    };
  }

  if (rule.requiresQrCheck && !input.qrCheckPassed) {
    return {
      allowed: false,
      code: 'QR_CHECK_REQUIRED',
      reason: `QR identity check must pass before recording ${input.eventType}.`,
      statusCode: 400,
    };
  }

  const effectiveCourier = input.targetCourierUserId || input.assignedCourierUserId;
  if (rule.requiresCourierAssigned && !effectiveCourier) {
    return {
      allowed: false,
      code: 'COURIER_REQUIRED',
      reason: `An eligible CP4 courier must be assigned before ${input.eventType}.`,
      statusCode: 400,
    };
  }

  if (
    rule.requiresAssignedCourierMatch &&
    input.assignedCourierUserId !== input.actorUserId
  ) {
    return {
      allowed: false,
      code: 'COURIER_NOT_ASSIGNED',
      reason: 'Only the assigned CP4 delivery courier may handle this parcel.',
      statusCode: 403,
    };
  }

  return {
    allowed: true,
    code: 'ALLOWED',
    reason: 'Custody transition authorized.',
    statusCode: 200,
    toStage: rule.toStage,
    forcedHold: rule.toStage === 'DISCREPANCY_HOLD',
    orderStatusSync: rule.orderStatusSync,
  };
}

export interface CustodyHashPayload {
  prevEventHash: string;
  companyId: string;
  productUnitId: string;
  orderId: string | null;
  eventType: CustodyEventType;
  fromStage: CustodyStage | null;
  toStage: CustodyStage;
  actorUserId: string;
  actorRole: V4Role;
  qrCheckPassed: boolean;
  sealCheckStatus: SealCheckStatus;
  createdAtIso: string;
}

export function computeCustodyEventHash(payload: CustodyHashPayload): string {
  const canonical = [
    payload.prevEventHash,
    payload.companyId,
    payload.productUnitId,
    payload.orderId || 'NONE',
    payload.eventType,
    payload.fromStage || 'GENESIS',
    payload.toStage,
    payload.actorUserId,
    payload.actorRole,
    payload.qrCheckPassed ? '1' : '0',
    payload.sealCheckStatus,
    payload.createdAtIso,
  ].join('|');

  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export interface VerifiableCustodyEvent extends CustodyHashPayload {
  eventHash: string;
}

/**
 * Verifies the cryptographic SHA-256 chain integrity of an ordered unit custody ledger.
 */
export function verifyCustodyChain(events: VerifiableCustodyEvent[]): {
  valid: boolean;
  brokenAtIndex: number | null;
  reason?: string;
} {
  let expectedPrevHash = GENESIS_CUSTODY_HASH;

  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (ev.prevEventHash !== expectedPrevHash) {
      return {
        valid: false,
        brokenAtIndex: i,
        reason: `Broken chain link at event #${i + 1}: previous hash mismatch.`,
      };
    }

    const expectedHash = computeCustodyEventHash({
      prevEventHash: ev.prevEventHash,
      companyId: ev.companyId,
      productUnitId: ev.productUnitId,
      orderId: ev.orderId,
      eventType: ev.eventType,
      fromStage: ev.fromStage,
      toStage: ev.toStage,
      actorUserId: ev.actorUserId,
      actorRole: ev.actorRole,
      qrCheckPassed: ev.qrCheckPassed,
      sealCheckStatus: ev.sealCheckStatus,
      createdAtIso: ev.createdAtIso,
    });

    if (ev.eventHash !== expectedHash) {
      return {
        valid: false,
        brokenAtIndex: i,
        reason: `Tampered payload detected at event #${i + 1}: SHA-256 hash mismatch.`,
      };
    }

    expectedPrevHash = ev.eventHash;
  }

  return { valid: true, brokenAtIndex: null };
}

export const STAGE_LABELS: Record<CustodyStage, string> = {
  AT_FACTORY: 'At Factory (CP1)',
  IN_TRANSIT_TO_INVENTORY: 'In Transit → Inventory',
  AT_INVENTORY: 'At Inventory (CP2)',
  DISCREPANCY_HOLD: 'Discrepancy Hold',
  IN_TRANSIT_TO_DISPATCH: 'In Transit → Dispatch',
  AT_DISPATCH_HUB: 'At Dispatch Hub (CP3)',
  OUT_FOR_DELIVERY: 'Out for Delivery (CP4)',
  DELIVERED_TO_CUSTOMER: 'Delivered to Customer',
};
