export const V4_ROLES = [
  'CP1',
  'CP2',
  'CP3',
  'CP4',
  'COMPANY_ADMIN',
  'CUSTOMER',
] as const;

export type V4Role = (typeof V4_ROLES)[number];

export const CHECKPOINT_ROLES = ['CP1', 'CP2', 'CP3', 'CP4'] as const;
export type CheckpointRole = (typeof CHECKPOINT_ROLES)[number];

export const STAFF_ROLES = ['CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export type PortalKind = 'COMPANY' | 'CUSTOMER';

export const USER_STATUSES = ['ACTIVE', 'SUSPENDED', 'DISABLED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const MEMBERSHIP_STATUSES = ['PENDING', 'ACTIVE', 'SUSPENDED', 'REVOKED'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const INVITATION_STATUSES = ['PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED'] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

export const APPLICATION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export interface RoleDefinition {
  role: V4Role;
  code: string;
  label: string;
  shortTitle: string;
  description: string;
  portal: PortalKind;
  isCheckpoint: boolean;
  requiresFacility: boolean;
}

export const ROLE_DEFINITIONS: Record<V4Role, RoleDefinition> = {
  CP1: {
    role: 'CP1',
    code: 'CP1',
    label: 'Checkpoint 1 — Manufacturer',
    shortTitle: 'Manufacturer',
    description: 'Register units, enroll optical seal, accept orders, bind units, and release from factory.',
    portal: 'COMPANY',
    isCheckpoint: true,
    requiresFacility: false,
  },
  CP2: {
    role: 'CP2',
    code: 'CP2',
    label: 'Checkpoint 2 — Inventory',
    shortTitle: 'Inventory',
    description: 'Receive and verify assigned units, hold discrepancies, verify outbound stock, release to dispatch.',
    portal: 'COMPANY',
    isCheckpoint: true,
    requiresFacility: false,
  },
  CP3: {
    role: 'CP3',
    code: 'CP3',
    label: 'Checkpoint 3 — Dispatch',
    shortTitle: 'Dispatch',
    description: 'Receive at hub, verify seals, assign eligible courier, verify and release parcel to courier.',
    portal: 'COMPANY',
    isCheckpoint: true,
    requiresFacility: false,
  },
  CP4: {
    role: 'CP4',
    code: 'CP4',
    label: 'Checkpoint 4 — Delivery',
    shortTitle: 'Delivery',
    description: 'Receive only assigned parcels, verify pickup and doorstep handover, record delivery.',
    portal: 'COMPANY',
    isCheckpoint: true,
    requiresFacility: false,
  },
  COMPANY_ADMIN: {
    role: 'COMPANY_ADMIN',
    code: 'ADMIN',
    label: 'Company Administrator',
    shortTitle: 'Admin',
    description: 'Manage invitations, facility scope, role assignments, suspension, and access audit logs.',
    portal: 'COMPANY',
    isCheckpoint: false,
    requiresFacility: false,
  },
  CUSTOMER: {
    role: 'CUSTOMER',
    code: 'CUSTOMER',
    label: 'Customer',
    shortTitle: 'Customer',
    description: 'Browse catalog, place orders, confirm delivery, and verify product QR and optical seals.',
    portal: 'CUSTOMER',
    isCheckpoint: false,
    requiresFacility: false,
  },
};

export function isStaffRole(role: string | null | undefined): role is StaffRole {
  return (
    role === 'CP1' ||
    role === 'CP2' ||
    role === 'CP3' ||
    role === 'CP4' ||
    role === 'COMPANY_ADMIN'
  );
}

export function isCheckpointRole(role: string | null | undefined): role is CheckpointRole {
  return role === 'CP1' || role === 'CP2' || role === 'CP3' || role === 'CP4';
}

export function isV4Role(role: string | null | undefined): role is V4Role {
  return isStaffRole(role) || role === 'CUSTOMER';
}

export function getRolePortal(role: V4Role): PortalKind {
  return role === 'CUSTOMER' ? 'CUSTOMER' : 'COMPANY';
}
