import type {
  MembershipStatus,
  PortalKind,
  UserStatus,
  V4Role,
} from '../../shared/authRoles.ts';
import { getRolePortal } from '../../shared/authRoles.ts';

export type AuthzAction =
  // Company read/reporting views
  | 'company:dashboard:read'
  | 'company:products:read'
  | 'company:units:read'
  | 'company:units:qr:read'
  | 'company:orders:read'
  | 'company:orders:labels:read'
  | 'company:verifications:read'
  | 'company:settings:update'
  // CP1 — Manufacturer operations (COMPANY_ADMIN explicitly blocked)
  | 'cp1:products:write'
  | 'cp1:units:mint'
  | 'cp1:units:revoke'
  | 'cp1:puf:enroll'
  | 'cp1:puf:quality_check'
  | 'cp1:puf:calibration:read'
  | 'cp1:puf:calibration:write'
  | 'cp1:puf:seals:read'
  | 'cp1:puf:seals:revoke'
  | 'cp1:orders:process'
  // Cross-checkpoint order status transitions (validated per target status in handler)
  | 'checkpoint:orders:update_status'
  | 'checkpoint:puf:poses:read'
  | 'checkpoint:puf:unit:read'
  // Admin management (separate from unit/seal processing)
  | 'admin:facilities:manage'
  | 'admin:invitations:manage'
  | 'admin:memberships:manage'
  | 'admin:applications:review'
  | 'admin:audit:read'
  | 'admin:legacy_links:manage'
  // Task 2 Physical Custody Handover Ledger
  | 'custody:read'
  | 'custody:handover'
  | 'custody:couriers:read'
  | 'custody:discrepancy:resolve'
  // Customer portal actions
  | 'customer:dashboard:read'
  | 'customer:orders:create'
  | 'customer:orders:read'
  | 'customer:orders:confirm_delivery'
  | 'customer:verify:qr'
  | 'customer:verify:puf'
  | 'customer:verifications:read';

export interface PolicySubject {
  userId: string;
  userStatus: UserStatus;
  emailVerified: boolean;
  portal: PortalKind;
  isIdentityOnly: boolean;
  activeRole: V4Role | null;
  activeCompanyId: string | null;
  activeFacilityId: string | null;
  membershipId: string | null;
  membershipStatus: MembershipStatus | null;
  membershipVersion: number | null;
  sessionMembershipVersion: number | null;
  sessionRevoked: boolean;
}

export interface PolicyResource {
  companyId?: string | null;
  facilityId?: string | null;
  ownerUserId?: string | null;
  assignedUserId?: string | null;
  orderTargetStatus?: string | null;
  incidentActorUserId?: string | null;
}

export interface PolicyDecision {
  allowed: boolean;
  reason: string;
  code: string;
  statusCode: number;
}

const ACTION_ALLOWED_ROLES: Record<AuthzAction, readonly V4Role[]> = {
  'company:dashboard:read': ['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN'],
  'company:products:read': ['CP1', 'CP2', 'CP3', 'COMPANY_ADMIN'],
  'company:units:read': ['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN'],
  'company:units:qr:read': ['CP1', 'CP2', 'CP3'],
  'company:orders:read': ['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN'],
  'company:orders:labels:read': ['CP1', 'CP2', 'CP3', 'CP4'],
  'company:verifications:read': ['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN'],
  'company:settings:update': ['COMPANY_ADMIN'],

  // Operational CP1 actions — COMPANY_ADMIN is strictly excluded (separation of duties)
  'cp1:products:write': ['CP1'],
  'cp1:units:mint': ['CP1'],
  'cp1:units:revoke': ['CP1'],
  'cp1:puf:enroll': ['CP1'],
  'cp1:puf:quality_check': ['CP1', 'CP2', 'CP3', 'CP4'],
  'cp1:puf:calibration:read': ['CP1', 'COMPANY_ADMIN'],
  'cp1:puf:calibration:write': ['CP1'],
  'cp1:puf:seals:read': ['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN'],
  'cp1:puf:seals:revoke': ['CP1'],
  'cp1:orders:process': ['CP1'],

  // Checkpoint operations — COMPANY_ADMIN excluded
  'checkpoint:orders:update_status': ['CP1', 'CP2', 'CP3', 'CP4'],
  'checkpoint:puf:poses:read': ['CP1', 'CP2', 'CP3', 'CP4'],
  'checkpoint:puf:unit:read': ['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN'],

  // Company Admin management only
  'admin:facilities:manage': ['COMPANY_ADMIN'],
  'admin:invitations:manage': ['COMPANY_ADMIN'],
  'admin:memberships:manage': ['COMPANY_ADMIN'],
  'admin:applications:review': ['COMPANY_ADMIN'],
  'admin:audit:read': ['COMPANY_ADMIN'],
  'admin:legacy_links:manage': ['COMPANY_ADMIN'],

  // Task 2 Physical Custody Handover Ledger (COMPANY_ADMIN blocked from handover processing!)
  'custody:read': ['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN'],
  'custody:handover': ['CP1', 'CP2', 'CP3', 'CP4'],
  'custody:couriers:read': ['CP3', 'COMPANY_ADMIN'],
  'custody:discrepancy:resolve': ['COMPANY_ADMIN'],

  // Customer self-service
  'customer:dashboard:read': ['CUSTOMER'],
  'customer:orders:create': ['CUSTOMER'],
  'customer:orders:read': ['CUSTOMER'],
  'customer:orders:confirm_delivery': ['CUSTOMER'],
  'customer:verify:qr': ['CUSTOMER'],
  'customer:verify:puf': ['CUSTOMER'],
  'customer:verifications:read': ['CUSTOMER'],
};

const ORDER_STATUS_ALLOWED_ROLES: Record<string, readonly V4Role[]> = {
  PROCESSING: ['CP1'],
  SHIPPED: ['CP1', 'CP2', 'CP3'],
  DELIVERED: ['CP4'],
};

/**
 * Single deny-by-default authorization evaluator for TrustMart V4.
 * Checks identity, account status, email verification, active scope, membership status & version,
 * portal isolation, role permission, separation of duties, tenant company scope, facility scope,
 * ownership, and checkpoint order transition authority.
 */
export function authorizeAction(
  subject: PolicySubject | null | undefined,
  action: AuthzAction,
  resource: PolicyResource = {}
): PolicyDecision {
  if (!subject) {
    return {
      allowed: false,
      code: 'UNAUTHENTICATED',
      reason: 'Authentication required. Please sign in with Google.',
      statusCode: 401,
    };
  }

  if (subject.sessionRevoked) {
    return {
      allowed: false,
      code: 'SESSION_REVOKED',
      reason: 'Your session has been revoked. Please sign in again.',
      statusCode: 401,
    };
  }

  if (subject.userStatus !== 'ACTIVE') {
    return {
      allowed: false,
      code: 'USER_SUSPENDED',
      reason: 'Your account is suspended or disabled.',
      statusCode: 403,
    };
  }

  if (!subject.emailVerified) {
    return {
      allowed: false,
      code: 'EMAIL_NOT_VERIFIED',
      reason: 'Verified Google identity is required.',
      statusCode: 403,
    };
  }

  if (subject.isIdentityOnly || !subject.activeRole) {
    return {
      allowed: false,
      code: 'SCOPE_NOT_ACTIVATED',
      reason: 'Please select and confirm an authorized role before accessing this workspace.',
      statusCode: 403,
    };
  }

  const allowedRoles = ACTION_ALLOWED_ROLES[action];
  if (!allowedRoles || allowedRoles.length === 0) {
    return {
      allowed: false,
      code: 'ACTION_DENIED',
      reason: 'Access denied by default policy.',
      statusCode: 403,
    };
  }

  const expectedPortal = getRolePortal(subject.activeRole);
  if (subject.portal !== expectedPortal) {
    return {
      allowed: false,
      code: 'PORTAL_MISMATCH',
      reason: 'Active session portal does not match this operation.',
      statusCode: 403,
    };
  }

  // Staff role checks require an active, version-matched company membership
  if (subject.activeRole !== 'CUSTOMER') {
    if (!subject.activeCompanyId || !subject.membershipId) {
      return {
        allowed: false,
        code: 'NO_ACTIVE_MEMBERSHIP',
        reason: 'An approved company role membership is required.',
        statusCode: 403,
      };
    }

    if (subject.membershipStatus !== 'ACTIVE') {
      return {
        allowed: false,
        code: 'MEMBERSHIP_INACTIVE',
        reason: 'Your company role membership is suspended or revoked.',
        statusCode: 403,
      };
    }

    if (
      subject.membershipVersion !== null &&
      subject.sessionMembershipVersion !== null &&
      subject.membershipVersion !== subject.sessionMembershipVersion
    ) {
      return {
        allowed: false,
        code: 'MEMBERSHIP_VERSION_STALE',
        reason: 'Your access permissions have changed. Please re-select your active role.',
        statusCode: 401,
      };
    }
  }

  // Explicit separation-of-duties message when COMPANY_ADMIN tries operational processing
  if (
    subject.activeRole === 'COMPANY_ADMIN' &&
    !allowedRoles.includes('COMPANY_ADMIN')
  ) {
    return {
      allowed: false,
      code: 'ADMIN_SEPARATION_OF_DUTIES',
      reason:
        'Company Administrators cannot process units, enroll/revoke seals, or mark seals as passed. Switch to an assigned checkpoint role.',
      statusCode: 403,
    };
  }

  if (!allowedRoles.includes(subject.activeRole)) {
    return {
      allowed: false,
      code: 'ROLE_FORBIDDEN',
      reason: `Active role (${subject.activeRole}) is not authorized for this action.`,
      statusCode: 403,
    };
  }

  // Cross-tenant company scope check
  if (
    resource.companyId &&
    subject.activeRole !== 'CUSTOMER' &&
    resource.companyId !== subject.activeCompanyId
  ) {
    return {
      allowed: false,
      code: 'TENANT_MISMATCH',
      reason: 'Access denied: resource belongs to a different company.',
      statusCode: 403,
    };
  }

  // Facility scope check when both subject and resource specify a facility
  if (
    resource.facilityId &&
    subject.activeFacilityId &&
    resource.facilityId !== subject.activeFacilityId
  ) {
    return {
      allowed: false,
      code: 'FACILITY_MISMATCH',
      reason: 'Access denied: resource belongs to a different facility.',
      statusCode: 403,
    };
  }

  // Customer ownership check
  if (
    resource.ownerUserId &&
    subject.activeRole === 'CUSTOMER' &&
    resource.ownerUserId !== subject.userId
  ) {
    return {
      allowed: false,
      code: 'OWNERSHIP_MISMATCH',
      reason: 'Access denied: you may only access your own records.',
      statusCode: 403,
    };
  }

  // Assigned parcel/task check for CP4 delivery staff when assignedUserId is present
  if (
    resource.assignedUserId &&
    subject.activeRole === 'CP4' &&
    resource.assignedUserId !== subject.userId
  ) {
    return {
      allowed: false,
      code: 'NOT_ASSIGNED',
      reason: 'Access denied: delivery staff can only handle parcels assigned to them.',
      statusCode: 403,
    };
  }

  // Checkpoint transition authority check
  if (action === 'checkpoint:orders:update_status' && resource.orderTargetStatus) {
    const allowedForStatus = ORDER_STATUS_ALLOWED_ROLES[resource.orderTargetStatus];
    if (!allowedForStatus || !allowedForStatus.includes(subject.activeRole)) {
      return {
        allowed: false,
        code: 'CHECKPOINT_TRANSITION_DENIED',
        reason: `Active role (${subject.activeRole}) cannot transition orders to ${resource.orderTargetStatus}.`,
        statusCode: 403,
      };
    }
  }

  // Separation of approval from processing on same incident
  if (
    resource.incidentActorUserId &&
    resource.incidentActorUserId === subject.userId
  ) {
    return {
      allowed: false,
      code: 'SELF_APPROVAL_DENIED',
      reason: 'You cannot approve or review an incident that you personally processed.',
      statusCode: 403,
    };
  }

  return {
    allowed: true,
    code: 'ALLOWED',
    reason: 'Authorized',
    statusCode: 200,
  };
}

export function canRolePerformAction(role: V4Role, action: AuthzAction): boolean {
  return ACTION_ALLOWED_ROLES[action]?.includes(role) ?? false;
}
