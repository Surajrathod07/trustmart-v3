import type { PortalKind, V4Role, UserStatus, ApplicationStatus } from '../shared/authRoles';

export type UserRole = 'COMPANY' | 'CUSTOMER';

export type { PortalKind, V4Role, UserStatus, ApplicationStatus };

export interface CompanyProfile {
  id: string;
  companyName: string;
  companyDescription: string;
}

export interface AuthScope {
  membershipId: string;
  companyId: string;
  companyName: string;
  companyDescription: string;
  role: V4Role;
  facilityId: string | null;
  facilityCode: string | null;
  facilityName: string | null;
  version: number;
}

export interface PendingCompanyApplication {
  id: string;
  companyName: string;
  companyDescription: string;
  requestedCheckpoint: V4Role;
  status: ApplicationStatus;
  createdAt: string;
  reviewNote?: string | null;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  emailVerified?: boolean;
  status?: UserStatus;
  role: UserRole;
  portal: PortalKind;
  isIdentityOnly: boolean;
  activeRole: V4Role | null;
  activeCompanyId: string | null;
  activeFacilityId: string | null;
  activeFacilityCode: string | null;
  activeFacilityName: string | null;
  membershipId: string | null;
  membershipVersion: number | null;
  companyProfile: CompanyProfile | null;
}

export type ProductCategory = 'Cosmetics' | 'Electronics' | 'Pharmaceuticals' | 'Apparel';

export interface ProductListing {
  id: string;
  companyId?: string;
  companyName?: string;
  companyDescription?: string;
  name: string;
  brand: string;
  category: ProductCategory;
  description: string;
  modelNumber: string;
  manufacturingDetails: string;
  price: number;
  imageUrl: string;
  createdAt: string;
  updatedAt?: string;
  availableStock: number;
  registeredUnits?: number;
  assignedUnits?: number;
  verifiedUnits?: number;
}

export type UnitStatus = 'AVAILABLE' | 'ASSIGNED' | 'VERIFIED' | 'REVOKED';

export interface ProductUnitSummary {
  id: string;
  unitCode: string;
  productListingId: string;
  productName?: string;
  brand?: string;
  category?: string;
  serialNumber: string;
  batchNumber: string;
  manufacturingDate: string;
  maskedHash: string;
  status: UnitStatus;
  hasPufSeal?: boolean;
  pufSealId?: string | null;
  pufSealCode?: string | null;
  pufEnrollmentStatus?: PufEnrollmentStatus | null;
  pufTemplateCommitment?: string | null;
  createdAt: string;
  verifiedAt?: string | null;
  qrDataUrl?: string;
}

export type OrderStatus = 'PLACED' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'VERIFIED';
export type ItemVerificationStatus = 'PENDING' | 'VERIFIED' | 'FAILED';

export interface OrderItem {
  id: string;
  orderId: string;
  productUnitId: string;
  unitPrice: number;
  verificationStatus: ItemVerificationStatus;
  verifiedAt: string | null;
  serialNumber: string;
  batchNumber?: string;
  manufacturingDate?: string;
  unitCode: string;
  productListingId?: string;
  productName: string;
  brand: string;
  category?: string;
  imageUrl?: string;
  companyName?: string;
  maskedExpectedHash?: string;
  hasPufSeal?: boolean;
  pufSealId?: string | null;
  pufSealCode?: string | null;
  pufTemplateVersion?: string | null;
  pufTemplateCommitment?: string | null;
  dualLayerStatus?: string;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  customerName?: string;
  customerEmail?: string;
  status: OrderStatus;
  totalAmount: number;
  shippedAt?: string | null;
  deliveredAt?: string | null;
  createdAt: string;
  updatedAt?: string;
  items: OrderItem[];
}

export interface OrderShippingLabel {
  orderItemId: string;
  productUnitId: string;
  unitCode: string;
  serialNumber: string;
  batchNumber: string;
  manufacturingDate: string;
  productName: string;
  brand: string;
  imageUrl: string;
  unitPrice: number;
  verificationStatus: ItemVerificationStatus;
  maskedHash: string;
  qrDataUrl: string;
  hasPufSeal?: boolean;
  pufSealCode?: string | null;
}

export interface OrderShippingLabelsResponse {
  order: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    customerName: string;
    customerEmail: string;
    totalAmount: number;
    createdAt: string;
    shippedAt: string | null;
    deliveredAt: string | null;
  };
  labels: OrderShippingLabel[];
}

export type VerificationResultType = 'SUCCESS' | 'FAILED' | 'ALREADY_VERIFIED';

export interface VerificationLogEntry {
  id: string;
  verificationReference: string;
  result: VerificationResultType;
  reason: string;
  createdAt: string;
  orderId: string;
  orderNumber: string;
  orderItemId?: string;
  serialNumber: string;
  batchNumber?: string;
  unitCode: string;
  productName: string;
  brand?: string;
  imageUrl?: string;
  companyName?: string;
  maskedHash?: string;
}

export interface VerificationApiResponse {
  verified: boolean;
  result: VerificationResultType;
  reasonCode: string;
  reason: string;
  verificationId?: string;
  verificationReference?: string;
  timestamp?: string;
  orderId: string;
  orderNumber: string;
  orderItemId?: string;
  productName?: string;
  brand?: string;
  companyName?: string;
  imageUrl?: string;
  serialNumber?: string;
  batchNumber?: string;
  manufacturingDate?: string;
  unitCode?: string;
  maskedHash?: string;
  pufRequired?: boolean;
  pufSealId?: string | null;
  pufSealCode?: string | null;
  pufTemplateCommitment?: string | null;
  dualLayerStatus?: string;
  pufReport?: PufVerificationReportDto | null;
}

export interface CompanyDashboardData {
  stats: {
    totalRegisteredUnits: number;
    availableInventory: number;
    totalOrders: number;
    verifiedProducts: number;
    failedVerifications: number;
    pendingDeliveries: number;
  };
  recentOrders: Array<{
    orderId: string;
    orderNumber: string;
    customerName: string;
    productName: string;
    serialNumber: string;
    status: OrderStatus;
    createdAt: string;
  }>;
  recentVerifications: Array<{
    id: string;
    verificationReference: string;
    orderNumber: string;
    serialNumber: string;
    productName: string;
    result: VerificationResultType;
    reason: string;
    createdAt: string;
  }>;
}

export interface CustomerDashboardData {
  stats: {
    totalOrders: number;
    awaitingVerification: number;
    verifiedProducts: number;
  };
  recentOrders: OrderRecord[];
}

export type PufPoseId =
  | 'POSE_A_NORMAL'
  | 'POSE_B_LEFT_30'
  | 'POSE_C_RIGHT_30'
  | 'POSE_D_FWD_30'
  | 'POSE_E_BACK_30';

export type PufEnrollmentStatus = 'PENDING' | 'ENROLLED' | 'REVOKED';

export type PufVerificationOutcome =
  | 'DUAL_LAYER_VERIFICATION_PASSED'
  | 'DIGITAL_ONLY_VERIFIED'
  | 'PHYSICAL_SEAL_MISMATCH'
  | 'CAPTURE_QUALITY_INSUFFICIENT'
  | 'POSE_ALIGNMENT_FAILED'
  | 'CHALLENGE_EXPIRED'
  | 'REPLAY_SUSPECTED'
  | 'SEAL_NOT_ENROLLED'
  | 'MATCH_UNCALIBRATED'
  | 'VERIFICATION_UNAVAILABLE'
  | 'DIGITAL_IDENTITY_FAILED';

export interface PufPoseDefinition {
  poseId: PufPoseId;
  label: string;
  shortLabel: string;
  targetPitch: number;
  targetYaw: number;
  guidanceText: string;
}

export interface PufQualityCheckResult {
  passed: boolean;
  qualityScore: number;
  sharpnessScore: number;
  glareRatio: number;
  meanBrightness: number;
  contrastStd: number;
  estimatedPitchDeg: number;
  estimatedYawDeg: number;
  orientationLabel: string;
  poseConsistencyScore: number;
  reasons: string[];
}

export interface PufPoseTemplateSummary {
  id: string;
  poseId: PufPoseId;
  sampleIndex: number;
  targetAnglePitch: number;
  targetAngleYaw: number;
  estimatedOrientation: string;
  qualityScore: number;
  imageSha256: string;
  cropPreviewDataUrl: string | null;
  createdAt: string;
}

export interface PufSealSummary {
  id: string;
  sealCode: string;
  productUnitId: string;
  unitCode: string;
  serialNumber: string;
  batchNumber: string;
  productName: string;
  brand: string;
  enrollmentStatus: PufEnrollmentStatus;
  enrollmentMode: string;
  templateVersion: string;
  algorithmVersion: string;
  templateCommitment: string;
  calibrationStatus: string;
  sealDescription: string;
  referenceImageCount: number;
  templateCount?: number;
  enrolledAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  templates?: PufPoseTemplateSummary[];
}

export interface PufCalibrationSettingsDto {
  id: string;
  calibrationName: string;
  weightGeometric: number;
  weightTexture: number;
  weightStructural: number;
  weightReflectance: number;
  passThreshold: number;
  inconclusiveThreshold: number;
  minSharpnessScore: number;
  maxGlareRatio: number;
  updatedAt: string;
}

export interface PufChallengeSessionDto {
  sessionToken: string;
  challengeNonce: string;
  requestedPoses: PufPoseDefinition[];
  expiresAt: string;
  sealCode: string;
  algorithmVersion: string;
  templateCommitment: string;
}

export interface PufPoseScoreBreakdown {
  poseId: PufPoseId;
  sampleIndexMatched: number;
  overallPoseScore: number;
  geometricScore: number;
  textureScore: number;
  structuralScore: number;
  reflectanceScore: number;
  geometryStatus: 'ALIGNED' | 'MISALIGNED';
  qualityStatus: 'PASSED' | 'INSUFFICIENT';
  poseAligned: boolean;
  sharpnessScore: number;
  glareRatio: number;
  meanBrightness: number;
  estimatedPitchDeg: number;
  estimatedYawDeg: number;
}

export interface PufVerificationReportDto {
  id: string;
  verificationReference: string;
  orderItemId: string;
  pufSealId: string | null;
  sealCode?: string | null;
  digitalVerificationStatus: string;
  physicalVerificationStatus: string;
  overallDualStatus: PufVerificationOutcome;
  overallScore: number;
  perPoseScores: PufPoseScoreBreakdown[];
  geometryStatus: string;
  imageQualityStatus: string;
  algorithmVersion: string;
  decisionReason: string;
  templateCommitment?: string | null;
  verifiedAt: string;
}

