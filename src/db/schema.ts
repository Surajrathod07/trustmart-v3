import {
  pgTable,
  pgEnum,
  uuid,
  text,
  integer,
  timestamp,
  varchar,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';

export const userRoleEnum = pgEnum('user_role', ['COMPANY', 'CUSTOMER']);
export const v4RoleEnum = pgEnum('v4_role', [
  'CP1',
  'CP2',
  'CP3',
  'CP4',
  'COMPANY_ADMIN',
  'CUSTOMER',
]);
export const userStatusEnum = pgEnum('user_status', ['ACTIVE', 'SUSPENDED', 'DISABLED']);
export const membershipStatusEnum = pgEnum('membership_status', [
  'PENDING',
  'ACTIVE',
  'SUSPENDED',
  'REVOKED',
]);
export const invitationStatusEnum = pgEnum('invitation_status', [
  'PENDING',
  'ACCEPTED',
  'REVOKED',
  'EXPIRED',
]);
export const applicationStatusEnum = pgEnum('application_status', [
  'PENDING',
  'APPROVED',
  'REJECTED',
]);
export const legacyLinkStatusEnum = pgEnum('legacy_link_status', [
  'PENDING',
  'APPROVED',
  'REJECTED',
]);
export const custodyStageEnum = pgEnum('custody_stage', [
  'AT_FACTORY',
  'IN_TRANSIT_TO_INVENTORY',
  'AT_INVENTORY',
  'DISCREPANCY_HOLD',
  'IN_TRANSIT_TO_DISPATCH',
  'AT_DISPATCH_HUB',
  'OUT_FOR_DELIVERY',
  'DELIVERED_TO_CUSTOMER',
]);
export const custodyEventTypeEnum = pgEnum('custody_event_type', [
  'FACTORY_BOUND',
  'FACTORY_RELEASED',
  'INVENTORY_RECEIVED',
  'INVENTORY_HELD',
  'INVENTORY_RELEASED',
  'DISPATCH_RECEIVED',
  'COURIER_ASSIGNED',
  'DISPATCH_RELEASED',
  'DELIVERY_PICKED_UP',
  'DELIVERY_HANDOVER_VERIFIED',
  'DISCREPANCY_FLAGGED',
  'DISCREPANCY_RESOLVED',
]);
export const sealCheckStatusEnum = pgEnum('seal_check_status', [
  'NOT_CHECKED',
  'PASSED',
  'MISMATCH',
  'QUALITY_INSUFFICIENT',
  'TAMPERED',
]);
export const discrepancyStatusEnum = pgEnum('discrepancy_status', [
  'OPEN',
  'UNDER_REVIEW',
  'RESOLVED_CLEARED',
  'RESOLVED_QUARANTINED',
]);
export const unitStatusEnum = pgEnum('unit_status', [
  'AVAILABLE',
  'ASSIGNED',
  'VERIFIED',
  'REVOKED',
]);
export const orderStatusEnum = pgEnum('order_status', [
  'PLACED',
  'PROCESSING',
  'SHIPPED',
  'DELIVERED',
  'VERIFIED',
]);
export const itemVerificationStatusEnum = pgEnum('item_verification_status', [
  'PENDING',
  'VERIFIED',
  'FAILED',
]);
export const verificationResultEnum = pgEnum('verification_result', [
  'SUCCESS',
  'FAILED',
  'ALREADY_VERIFIED',
]);

export const pufEnrollmentStatusEnum = pgEnum('puf_enrollment_status', [
  'PENDING',
  'ENROLLED',
  'REVOKED',
]);

export const pufPoseIdEnum = pgEnum('puf_pose_id', [
  'POSE_A_NORMAL',
  'POSE_B_LEFT_30',
  'POSE_C_RIGHT_30',
  'POSE_D_FWD_30',
  'POSE_E_BACK_30',
]);

export const pufVerificationOutcomeEnum = pgEnum('puf_verification_outcome', [
  'DUAL_LAYER_VERIFICATION_PASSED',
  'DIGITAL_ONLY_VERIFIED',
  'PHYSICAL_SEAL_MISMATCH',
  'CAPTURE_QUALITY_INSUFFICIENT',
  'POSE_ALIGNMENT_FAILED',
  'CHALLENGE_EXPIRED',
  'REPLAY_SUSPECTED',
  'SEAL_NOT_ENROLLED',
  'MATCH_UNCALIBRATED',
  'VERIFICATION_UNAVAILABLE',
  'DIGITAL_IDENTITY_FAILED',
]);

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    passwordHash: text('password_hash'),
    firebaseUid: text('firebase_uid'),
    firebaseProjectId: text('firebase_project_id'),
    role: userRoleEnum('role').notNull(),
    status: userStatusEnum('status').default('ACTIVE').notNull(),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    legacyDemo: integer('legacy_demo').default(0).notNull(),
    lastGoogleAuthAt: timestamp('last_google_auth_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('users_email_unique').on(table.email),
    uniqueIndex('users_firebase_uid_unique').on(table.firebaseUid),
  ]
);

export const companyProfiles = pgTable(
  'company_profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    companyName: text('company_name').notNull(),
    companyDescription: text('company_description').default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('company_profiles_user_id_unique').on(table.userId)]
);

export const productListings = pgTable(
  'product_listings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companyProfiles.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    brand: text('brand').notNull(),
    category: text('category').notNull(),
    description: text('description').notNull(),
    modelNumber: text('model_number').default('').notNull(),
    manufacturingDetails: text('manufacturing_details').default('').notNull(),
    price: integer('price').notNull(),
    imageUrl: text('image_url').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('product_listings_company_idx').on(table.companyId),
    index('product_listings_category_idx').on(table.category),
  ]
);

export const productUnits = pgTable(
  'product_units',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    unitCode: varchar('unit_code', { length: 32 }).notNull(),
    productListingId: uuid('product_listing_id')
      .notNull()
      .references(() => productListings.id, { onDelete: 'cascade' }),
    serialNumber: text('serial_number').notNull(),
    batchNumber: text('batch_number').notNull(),
    manufacturingDate: text('manufacturing_date').notNull(),
    verificationHash: varchar('verification_hash', { length: 64 }).notNull(),
    encryptedToken: text('encrypted_token').notNull(),
    encryptionIV: text('encryption_iv').notNull(),
    encryptionAuthTag: text('encryption_auth_tag').notNull(),
    status: unitStatusEnum('status').default('AVAILABLE').notNull(),
    hasPufSeal: integer('has_puf_seal').default(0).notNull(),
    pufSealId: uuid('puf_seal_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('product_units_unit_code_unique').on(table.unitCode),
    uniqueIndex('product_units_serial_number_unique').on(table.serialNumber),
    uniqueIndex('product_units_verification_hash_unique').on(table.verificationHash),
    index('product_units_listing_status_idx').on(table.productListingId, table.status),
  ]
);

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderNumber: varchar('order_number', { length: 32 }).notNull(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: orderStatusEnum('status').default('PLACED').notNull(),
    totalAmount: integer('total_amount').notNull(),
    shippedAt: timestamp('shipped_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('orders_order_number_unique').on(table.orderNumber),
    index('orders_customer_idx').on(table.customerId),
    index('orders_status_idx').on(table.status),
  ]
);

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productUnitId: uuid('product_unit_id')
      .notNull()
      .references(() => productUnits.id, { onDelete: 'restrict' }),
    expectedVerificationHash: varchar('expected_verification_hash', { length: 64 }).notNull(),
    unitPrice: integer('unit_price').notNull(),
    verificationStatus: itemVerificationStatusEnum('verification_status')
      .default('PENDING')
      .notNull(),
    pufSealId: uuid('puf_seal_id'),
    pufTemplateVersion: varchar('puf_template_version', { length: 24 }),
    pufTemplateCommitment: varchar('puf_template_commitment', { length: 64 }),
    dualLayerStatus: varchar('dual_layer_status', { length: 48 }).default('PENDING').notNull(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('order_items_product_unit_unique').on(table.productUnitId),
    index('order_items_order_idx').on(table.orderId),
  ]
);

export const verificationLogs = pgTable(
  'verification_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderItemId: uuid('order_item_id')
      .notNull()
      .references(() => orderItems.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    scannedProductUnitId: uuid('scanned_product_unit_id').references(
      () => productUnits.id,
      { onDelete: 'set null' }
    ),
    result: verificationResultEnum('result').notNull(),
    reason: text('reason').notNull(),
    verificationReference: varchar('verification_reference', { length: 48 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('verification_logs_ref_unique').on(table.verificationReference),
    index('verification_logs_order_item_idx').on(table.orderItemId),
    index('verification_logs_customer_idx').on(table.customerId),
  ]
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    portal: varchar('portal', { length: 16 }).default('CUSTOMER').notNull(),
    activeRole: v4RoleEnum('active_role'),
    activeCompanyId: uuid('active_company_id').references(() => companyProfiles.id, {
      onDelete: 'set null',
    }),
    activeFacilityId: uuid('active_facility_id'),
    membershipId: uuid('membership_id'),
    membershipVersion: integer('membership_version'),
    isIdentityOnly: integer('is_identity_only').default(0).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).defaultNow().notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedReason: text('revoked_reason'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('sessions_token_hash_unique').on(table.tokenHash),
    index('sessions_user_idx').on(table.userId),
    index('sessions_active_lookup_idx').on(table.userId, table.revokedAt, table.expiresAt),
    index('sessions_membership_idx').on(table.membershipId),
  ]
);

export const userIdentities = pgTable(
  'user_identities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    firebaseProjectId: text('firebase_project_id').notNull(),
    firebaseUid: text('firebase_uid').notNull(),
    provider: varchar('provider', { length: 64 }).default('google.com').notNull(),
    email: text('email').notNull(),
    emailVerified: integer('email_verified').default(0).notNull(),
    lastAuthTime: timestamp('last_auth_time', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('user_identities_project_uid_unique').on(
      table.firebaseProjectId,
      table.firebaseUid
    ),
    index('user_identities_user_idx').on(table.userId),
    index('user_identities_email_idx').on(table.email),
  ]
);

export const facilities = pgTable(
  'facilities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companyProfiles.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 32 }).notNull(),
    name: text('name').notNull(),
    checkpointType: v4RoleEnum('checkpoint_type').notNull(),
    address: text('address').default('').notNull(),
    status: membershipStatusEnum('status').default('ACTIVE').notNull(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('facilities_company_code_unique').on(table.companyId, table.code),
    index('facilities_company_idx').on(table.companyId),
  ]
);

export const companyMemberships = pgTable(
  'company_memberships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companyProfiles.id, { onDelete: 'cascade' }),
    role: v4RoleEnum('role').notNull(),
    facilityId: uuid('facility_id').references(() => facilities.id, {
      onDelete: 'set null',
    }),
    status: membershipStatusEnum('status').default('PENDING').notNull(),
    version: integer('version').default(1).notNull(),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    suspendedAt: timestamp('suspended_at', { withTimezone: true }),
    suspendedReason: text('suspended_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('company_memberships_user_idx').on(table.userId),
    index('company_memberships_company_role_idx').on(table.companyId, table.role, table.status),
  ]
);

export const companyApplications = pgTable(
  'company_applications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    applicantUserId: uuid('applicant_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    companyName: text('company_name').notNull(),
    companyDescription: text('company_description').default('').notNull(),
    requestedCheckpoint: v4RoleEnum('requested_checkpoint').default('CP1').notNull(),
    status: applicationStatusEnum('status').default('PENDING').notNull(),
    reviewNote: text('review_note'),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    linkedCompanyId: uuid('linked_company_id').references(() => companyProfiles.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('company_applications_applicant_idx').on(table.applicantUserId),
    index('company_applications_status_idx').on(table.status),
  ]
);

export const companyInvitations = pgTable(
  'company_invitations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companyProfiles.id, { onDelete: 'cascade' }),
    invitedEmail: text('invited_email').notNull(),
    role: v4RoleEnum('role').notNull(),
    facilityId: uuid('facility_id').references(() => facilities.id, {
      onDelete: 'set null',
    }),
    tokenDigest: varchar('token_digest', { length: 64 }).notNull(),
    status: invitationStatusEnum('status').default('PENDING').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    acceptedByUserId: uuid('accepted_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    acceptedByFirebaseUid: text('accepted_by_firebase_uid'),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    revokedByUserId: uuid('revoked_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('company_invitations_token_digest_unique').on(table.tokenDigest),
    index('company_invitations_company_idx').on(table.companyId, table.status),
    index('company_invitations_email_idx').on(table.invitedEmail, table.status),
  ]
);

export const accessAuditEvents = pgTable(
  'access_audit_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    companyId: uuid('company_id').references(() => companyProfiles.id, { onDelete: 'set null' }),
    targetUserId: uuid('target_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: varchar('action', { length: 96 }).notNull(),
    outcome: varchar('outcome', { length: 24 }).notNull(),
    role: v4RoleEnum('role'),
    facilityId: uuid('facility_id').references(() => facilities.id, { onDelete: 'set null' }),
    metadataJson: text('metadata_json').default('{}').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('access_audit_company_idx').on(table.companyId, table.createdAt),
    index('access_audit_actor_idx').on(table.actorUserId, table.createdAt),
    index('access_audit_action_idx').on(table.action),
  ]
);

export const legacyOwnershipLinks = pgTable(
  'legacy_ownership_links',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    legacyCompanyId: uuid('legacy_company_id')
      .notNull()
      .references(() => companyProfiles.id, { onDelete: 'cascade' }),
    targetUserId: uuid('target_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    requestedByUserId: uuid('requested_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    status: legacyLinkStatusEnum('status').default('PENDING').notNull(),
    justification: text('justification').default('').notNull(),
    reviewNote: text('review_note'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('legacy_ownership_links_company_idx').on(table.legacyCompanyId, table.status),
    index('legacy_ownership_links_target_idx').on(table.targetUserId),
  ]
);

export const unitCustodyState = pgTable(
  'unit_custody_state',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    productUnitId: uuid('product_unit_id')
      .notNull()
      .references(() => productUnits.id, { onDelete: 'cascade' }),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companyProfiles.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    orderItemId: uuid('order_item_id').references(() => orderItems.id, { onDelete: 'set null' }),
    stage: custodyStageEnum('stage').default('AT_FACTORY').notNull(),
    currentFacilityId: uuid('current_facility_id').references(() => facilities.id, {
      onDelete: 'set null',
    }),
    assignedCourierUserId: uuid('assigned_courier_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    lastSealCheckStatus: sealCheckStatusEnum('last_seal_check_status')
      .default('NOT_CHECKED')
      .notNull(),
    lastEventId: uuid('last_event_id'),
    lastEventHash: varchar('last_event_hash', { length: 64 }),
    holdFlag: integer('hold_flag').default(0).notNull(),
    version: integer('version').default(1).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('unit_custody_state_unit_unique').on(table.productUnitId),
    index('unit_custody_state_company_stage_idx').on(table.companyId, table.stage),
    index('unit_custody_state_courier_idx').on(table.assignedCourierUserId),
    index('unit_custody_state_order_idx').on(table.orderId),
  ]
);

export const custodyHandoverEvents = pgTable(
  'custody_handover_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companyProfiles.id, { onDelete: 'cascade' }),
    productUnitId: uuid('product_unit_id')
      .notNull()
      .references(() => productUnits.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    orderItemId: uuid('order_item_id').references(() => orderItems.id, { onDelete: 'set null' }),
    eventType: custodyEventTypeEnum('event_type').notNull(),
    fromStage: custodyStageEnum('from_stage'),
    toStage: custodyStageEnum('to_stage').notNull(),
    actorUserId: uuid('actor_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    actorRole: v4RoleEnum('actor_role').notNull(),
    fromFacilityId: uuid('from_facility_id').references(() => facilities.id, {
      onDelete: 'set null',
    }),
    toFacilityId: uuid('to_facility_id').references(() => facilities.id, {
      onDelete: 'set null',
    }),
    assignedCourierUserId: uuid('assigned_courier_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    qrCheckPassed: integer('qr_check_passed').default(0).notNull(),
    sealCheckStatus: sealCheckStatusEnum('seal_check_status').default('NOT_CHECKED').notNull(),
    sealScore: integer('seal_score'),
    notes: text('notes').default('').notNull(),
    prevEventHash: varchar('prev_event_hash', { length: 64 }).notNull(),
    eventHash: varchar('event_hash', { length: 64 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('custody_handover_events_hash_unique').on(table.eventHash),
    index('custody_handover_events_unit_idx').on(table.productUnitId, table.createdAt),
    index('custody_handover_events_company_idx').on(table.companyId, table.createdAt),
    index('custody_handover_events_order_idx').on(table.orderId),
  ]
);

export const custodyDiscrepancies = pgTable(
  'custody_discrepancies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companyProfiles.id, { onDelete: 'cascade' }),
    productUnitId: uuid('product_unit_id')
      .notNull()
      .references(() => productUnits.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    triggerEventId: uuid('trigger_event_id').references(() => custodyHandoverEvents.id, {
      onDelete: 'set null',
    }),
    reportedByUserId: uuid('reported_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    reportedByRole: v4RoleEnum('reported_by_role').notNull(),
    severity: varchar('severity', { length: 16 }).default('HIGH').notNull(),
    reason: text('reason').notNull(),
    status: discrepancyStatusEnum('status').default('OPEN').notNull(),
    resolvedByUserId: uuid('resolved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    resolutionNote: text('resolution_note'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('custody_discrepancies_company_status_idx').on(table.companyId, table.status),
    index('custody_discrepancies_unit_idx').on(table.productUnitId),
  ]
);

export const pufSeals = pgTable(
  'puf_seals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sealCode: varchar('seal_code', { length: 48 }).notNull(),
    manufacturerId: uuid('manufacturer_id')
      .notNull()
      .references(() => companyProfiles.id, { onDelete: 'cascade' }),
    productUnitId: uuid('product_unit_id')
      .notNull()
      .references(() => productUnits.id, { onDelete: 'cascade' }),
    enrollmentStatus: pufEnrollmentStatusEnum('enrollment_status').default('PENDING').notNull(),
    enrollmentMode: varchar('enrollment_mode', { length: 32 }).default('LIVE_CAMERA').notNull(),
    templateVersion: varchar('template_version', { length: 24 }).default('v1.0').notNull(),
    algorithmVersion: varchar('algorithm_version', { length: 32 })
      .default('TRUSTMART-CV-ORB-LBP-v3')
      .notNull(),
    templateCommitment: varchar('template_commitment', { length: 64 }).notNull(),
    calibrationStatus: varchar('calibration_status', { length: 32 })
      .default('EXPERIMENTAL_CALIBRATED')
      .notNull(),
    sealDescription: text('seal_description').default('').notNull(),
    referenceImageCount: integer('reference_image_count').default(10).notNull(),
    enrolledAt: timestamp('enrolled_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('puf_seals_code_unique').on(table.sealCode),
    uniqueIndex('puf_seals_unit_unique').on(table.productUnitId),
    index('puf_seals_mfg_idx').on(table.manufacturerId),
  ]
);

export const pufPoseTemplates = pgTable(
  'puf_pose_templates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sealId: uuid('seal_id')
      .notNull()
      .references(() => pufSeals.id, { onDelete: 'cascade' }),
    poseId: pufPoseIdEnum('pose_id').notNull(),
    sampleIndex: integer('sample_index').default(1).notNull(),
    targetAnglePitch: integer('target_angle_pitch').notNull(),
    targetAngleYaw: integer('target_angle_yaw').notNull(),
    estimatedOrientation: text('estimated_orientation').notNull(),
    featureDescriptors: text('feature_descriptors').notNull(),
    referenceStatistics: text('reference_statistics').notNull(),
    qualityMetrics: text('quality_metrics').notNull(),
    qualityScore: integer('quality_score').default(0).notNull(),
    imageSha256: varchar('image_sha256', { length: 64 }).default('').notNull(),
    cropPreviewDataUrl: text('crop_preview_data_url'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('puf_pose_templates_seal_pose_sample_unique').on(
      table.sealId,
      table.poseId,
      table.sampleIndex
    ),
    index('puf_pose_templates_seal_idx').on(table.sealId),
  ]
);

export const pufVerificationSessions = pgTable(
  'puf_verification_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionToken: varchar('session_token', { length: 64 }).notNull(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    orderItemId: uuid('order_item_id')
      .notNull()
      .references(() => orderItems.id, { onDelete: 'cascade' }),
    productUnitId: uuid('product_unit_id')
      .notNull()
      .references(() => productUnits.id, { onDelete: 'cascade' }),
    pufSealId: uuid('puf_seal_id').references(() => pufSeals.id, { onDelete: 'set null' }),
    challengeNonce: varchar('challenge_nonce', { length: 64 }).notNull(),
    requestedPoses: text('requested_poses').notNull(),
    submittedImageHashes: text('submitted_image_hashes').default('[]').notNull(),
    consumed: integer('consumed').default(0).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('puf_ver_sess_token_unique').on(table.sessionToken),
    index('puf_ver_sess_item_idx').on(table.orderItemId),
    index('puf_ver_sess_cust_idx').on(table.customerId),
  ]
);

export const pufVerificationResults = pgTable(
  'puf_verification_results',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id').references(() => pufVerificationSessions.id, {
      onDelete: 'set null',
    }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orderItemId: uuid('order_item_id')
      .notNull()
      .references(() => orderItems.id, { onDelete: 'cascade' }),
    pufSealId: uuid('puf_seal_id').references(() => pufSeals.id, { onDelete: 'set null' }),
    digitalVerificationStatus: varchar('digital_verification_status', { length: 32 }).notNull(),
    physicalVerificationStatus: varchar('physical_verification_status', { length: 32 }).notNull(),
    overallDualStatus: pufVerificationOutcomeEnum('overall_dual_status').notNull(),
    overallScore: integer('overall_score').notNull(),
    perPoseScores: text('per_pose_scores').notNull(),
    geometryStatus: varchar('geometry_status', { length: 32 }).notNull(),
    imageQualityStatus: varchar('image_quality_status', { length: 32 }).notNull(),
    algorithmVersion: varchar('algorithm_version', { length: 32 }).notNull(),
    decisionReason: text('decision_reason').notNull(),
    verificationReference: varchar('verification_reference', { length: 48 }).notNull(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('puf_ver_results_ref_unique').on(table.verificationReference),
    index('puf_ver_results_item_idx').on(table.orderItemId),
    index('puf_ver_results_seal_idx').on(table.pufSealId),
    index('puf_ver_results_cust_idx').on(table.customerId),
  ]
);

export const pufCalibrationSettings = pgTable(
  'puf_calibration_settings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companyProfiles.id, { onDelete: 'cascade' }),
    calibrationName: varchar('calibration_name', { length: 64 })
      .default('Default Prototype Calibration')
      .notNull(),
    weightGeometric: integer('weight_geometric').default(40).notNull(),
    weightTexture: integer('weight_texture').default(25).notNull(),
    weightStructural: integer('weight_structural').default(20).notNull(),
    weightReflectance: integer('weight_reflectance').default(15).notNull(),
    passThreshold: integer('pass_threshold').default(680).notNull(),
    inconclusiveThreshold: integer('inconclusive_threshold').default(520).notNull(),
    minSharpnessScore: integer('min_sharpness_score').default(60).notNull(),
    maxGlareRatio: integer('max_glare_ratio').default(18).notNull(),
    isDefault: integer('is_default').default(1).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('puf_calib_company_idx').on(table.companyId)]
);

export const usersRelations = relations(users, ({ one, many }) => ({
  companyProfile: one(companyProfiles, {
    fields: [users.id],
    references: [companyProfiles.userId],
  }),
  orders: many(orders),
  sessions: many(sessions),
  verificationLogs: many(verificationLogs),
}));

export const companyProfilesRelations = relations(companyProfiles, ({ one, many }) => ({
  user: one(users, {
    fields: [companyProfiles.userId],
    references: [users.id],
  }),
  productListings: many(productListings),
}));

export const productListingsRelations = relations(productListings, ({ one, many }) => ({
  company: one(companyProfiles, {
    fields: [productListings.companyId],
    references: [companyProfiles.id],
  }),
  units: many(productUnits),
}));

export const productUnitsRelations = relations(productUnits, ({ one }) => ({
  productListing: one(productListings, {
    fields: [productUnits.productListingId],
    references: [productListings.id],
  }),
  orderItem: one(orderItems, {
    fields: [productUnits.id],
    references: [orderItems.productUnitId],
  }),
  pufSeal: one(pufSeals, {
    fields: [productUnits.pufSealId],
    references: [pufSeals.id],
  }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  customer: one(users, {
    fields: [orders.customerId],
    references: [users.id],
  }),
  items: many(orderItems),
}));

export const orderItemsRelations = relations(orderItems, ({ one, many }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
  productUnit: one(productUnits, {
    fields: [orderItems.productUnitId],
    references: [productUnits.id],
  }),
  pufSeal: one(pufSeals, {
    fields: [orderItems.pufSealId],
    references: [pufSeals.id],
  }),
  verificationLogs: many(verificationLogs),
  pufVerificationResults: many(pufVerificationResults),
}));

export const verificationLogsRelations = relations(verificationLogs, ({ one }) => ({
  orderItem: one(orderItems, {
    fields: [verificationLogs.orderItemId],
    references: [orderItems.id],
  }),
  customer: one(users, {
    fields: [verificationLogs.customerId],
    references: [users.id],
  }),
  scannedProductUnit: one(productUnits, {
    fields: [verificationLogs.scannedProductUnitId],
    references: [productUnits.id],
  }),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
}));

export const pufSealsRelations = relations(pufSeals, ({ one, many }) => ({
  company: one(companyProfiles, {
    fields: [pufSeals.manufacturerId],
    references: [companyProfiles.id],
  }),
  productUnit: one(productUnits, {
    fields: [pufSeals.productUnitId],
    references: [productUnits.id],
  }),
  poseTemplates: many(pufPoseTemplates),
  verificationResults: many(pufVerificationResults),
}));

export const pufPoseTemplatesRelations = relations(pufPoseTemplates, ({ one }) => ({
  seal: one(pufSeals, {
    fields: [pufPoseTemplates.sealId],
    references: [pufSeals.id],
  }),
}));

export const pufVerificationSessionsRelations = relations(
  pufVerificationSessions,
  ({ one, many }) => ({
    customer: one(users, {
      fields: [pufVerificationSessions.customerId],
      references: [users.id],
    }),
    order: one(orders, {
      fields: [pufVerificationSessions.orderId],
      references: [orders.id],
    }),
    orderItem: one(orderItems, {
      fields: [pufVerificationSessions.orderItemId],
      references: [orderItems.id],
    }),
    productUnit: one(productUnits, {
      fields: [pufVerificationSessions.productUnitId],
      references: [productUnits.id],
    }),
    pufSeal: one(pufSeals, {
      fields: [pufVerificationSessions.pufSealId],
      references: [pufSeals.id],
    }),
    results: many(pufVerificationResults),
  })
);

export const pufVerificationResultsRelations = relations(pufVerificationResults, ({ one }) => ({
  session: one(pufVerificationSessions, {
    fields: [pufVerificationResults.sessionId],
    references: [pufVerificationSessions.id],
  }),
  customer: one(users, {
    fields: [pufVerificationResults.customerId],
    references: [users.id],
  }),
  orderItem: one(orderItems, {
    fields: [pufVerificationResults.orderItemId],
    references: [orderItems.id],
  }),
  pufSeal: one(pufSeals, {
    fields: [pufVerificationResults.pufSealId],
    references: [pufSeals.id],
  }),
}));

export const pufCalibrationSettingsRelations = relations(pufCalibrationSettings, ({ one }) => ({
  company: one(companyProfiles, {
    fields: [pufCalibrationSettings.companyId],
    references: [companyProfiles.id],
  }),
}));
