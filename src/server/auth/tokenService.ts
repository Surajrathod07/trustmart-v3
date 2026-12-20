import crypto from 'node:crypto';
import type { DecodedIdToken } from 'firebase-admin/auth';
import {
  adminAuth,
  firebaseProjectId,
  hasFirebaseAdminCredentials,
} from '../../lib/firebase-admin.ts';

export const DEFAULT_MAX_AUTH_AGE_SECONDS = 15 * 60; // 15 minutes for fresh sign-in exchange
export const INVITE_TOKEN_BYTES = 32; // 256-bit CSPRNG entropy

export interface VerifiedGoogleIdentity {
  firebaseProjectId: string;
  firebaseUid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  authTime: Date;
  provider: 'google.com';
  verificationMode?: 'FULL_ADMIN' | 'PUBLIC_KEY_ONLY';
}

export class IdentityVerificationError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, code: string, statusCode = 401) {
    super(message);
    this.name = 'IdentityVerificationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function normalizeExactEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Exact verified email match only — intentionally does NOT perform
 * Gmail dot-folding or plus-alias stripping to avoid account collision attacks.
 */
export function emailsMatchExact(a: string, b: string): boolean {
  const normA = normalizeExactEmail(a);
  const normB = normalizeExactEmail(b);
  if (!normA || !normB || !normA.includes('@') || !normB.includes('@')) {
    return false;
  }
  const bufA = Buffer.from(normA, 'utf8');
  const bufB = Buffer.from(normB, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function digestOpaqueToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim(), 'utf8').digest('hex');
}

export function timingSafeEqualDigest(digestA: string, digestB: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(digestA) || !/^[a-f0-9]{64}$/i.test(digestB)) {
    return false;
  }
  return crypto.timingSafeEqual(
    Buffer.from(digestA.toLowerCase(), 'hex'),
    Buffer.from(digestB.toLowerCase(), 'hex')
  );
}

export interface ValidateDecodedGoogleTokenOptions {
  expectedProjectId: string;
  nowSeconds?: number;
  maxAuthAgeSeconds?: number;
  verificationMode?: 'FULL_ADMIN' | 'PUBLIC_KEY_ONLY';
}

/**
 * Pure validation of a Firebase decoded ID token (post cryptographic RS256 signature verification).
 * Rejects wrong project/audience/issuer, expired tokens, stale auth_time, unverified email,
 * and non-Google providers.
 */
export function validateDecodedGoogleToken(
  decoded: Partial<DecodedIdToken>,
  options: ValidateDecodedGoogleTokenOptions
): VerifiedGoogleIdentity {
  const expectedProjectId = options.expectedProjectId?.trim();
  if (!expectedProjectId) {
    throw new IdentityVerificationError(
      'Firebase authentication project is not configured on the server.',
      'FIREBASE_NOT_CONFIGURED',
      503
    );
  }

  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const maxAuthAgeSeconds = options.maxAuthAgeSeconds ?? DEFAULT_MAX_AUTH_AGE_SECONDS;
  const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;

  if (decoded.aud !== expectedProjectId) {
    throw new IdentityVerificationError(
      'Google sign-in token does not belong to this TrustMart project.',
      'INVALID_AUDIENCE',
      401
    );
  }

  if (decoded.iss !== expectedIssuer) {
    throw new IdentityVerificationError(
      'Google sign-in token issuer is invalid.',
      'INVALID_ISSUER',
      401
    );
  }

  if (typeof decoded.exp !== 'number' || decoded.exp <= nowSeconds) {
    throw new IdentityVerificationError(
      'Google sign-in token has expired. Please sign in again.',
      'TOKEN_EXPIRED',
      401
    );
  }

  if (typeof decoded.auth_time !== 'number' || decoded.auth_time > nowSeconds + 60) {
    throw new IdentityVerificationError(
      'Google sign-in authentication timestamp is invalid.',
      'INVALID_AUTH_TIME',
      401
    );
  }

  if (nowSeconds - decoded.auth_time > maxAuthAgeSeconds) {
    throw new IdentityVerificationError(
      'Please re-authenticate with Google to continue.',
      'STALE_AUTH_TIME',
      401
    );
  }

  const provider = decoded.firebase?.sign_in_provider;
  if (provider !== 'google.com') {
    throw new IdentityVerificationError(
      'Only Google Sign-In accounts are permitted on TrustMart.',
      'INVALID_PROVIDER',
      403
    );
  }

  if (decoded.email_verified !== true || !decoded.email) {
    throw new IdentityVerificationError(
      'A verified Google email address is required to sign in.',
      'EMAIL_NOT_VERIFIED',
      403
    );
  }

  const uid = decoded.uid?.trim();
  if (!uid) {
    throw new IdentityVerificationError(
      'Google identity UID is missing.',
      'MISSING_UID',
      401
    );
  }

  const email = normalizeExactEmail(decoded.email);
  const rawName = typeof decoded.name === 'string' ? decoded.name.trim() : '';
  const displayName = rawName.length >= 2 ? rawName.slice(0, 120) : email.split('@')[0];

  return {
    firebaseProjectId: expectedProjectId,
    firebaseUid: uid,
    email,
    emailVerified: true,
    displayName,
    authTime: new Date(decoded.auth_time * 1000),
    provider: 'google.com',
    verificationMode: options.verificationMode ?? 'FULL_ADMIN',
  };
}

export type GoogleTokenVerifier = (
  idToken: string,
  options?: { maxAuthAgeSeconds?: number }
) => Promise<VerifiedGoogleIdentity>;

/**
 * Verifies a Firebase Google ID token.
 * - With service account / ADC credentials: full signature + revocation + disabled check.
 * - Firebase Starter Tier (no service account JSON): verifies RS256 cryptographic signature
 *   against Google's public Secure Token x509 certificates + issuer/audience/expiry/auth_time/provider/email_verified.
 */
export async function verifyGoogleIdToken(
  idToken: string,
  options?: { maxAuthAgeSeconds?: number }
): Promise<VerifiedGoogleIdentity> {
  if (!adminAuth || !firebaseProjectId) {
    throw new IdentityVerificationError(
      'Google Sign-In verification is not configured on the server (missing FIREBASE_PROJECT_ID).',
      'FIREBASE_ADMIN_UNAVAILABLE',
      503
    );
  }

  const trimmed = typeof idToken === 'string' ? idToken.trim() : '';
  if (!trimmed || trimmed.length < 40) {
    throw new IdentityVerificationError(
      'A valid Google ID token is required.',
      'MISSING_ID_TOKEN',
      400
    );
  }

  const verificationMode: 'FULL_ADMIN' | 'PUBLIC_KEY_ONLY' = hasFirebaseAdminCredentials
    ? 'FULL_ADMIN'
    : 'PUBLIC_KEY_ONLY';

  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(trimmed, hasFirebaseAdminCredentials);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/id-token-revoked') {
      throw new IdentityVerificationError(
        'This Google session was revoked. Please sign in again.',
        'TOKEN_REVOKED',
        401
      );
    }
    if (code === 'auth/user-disabled') {
      throw new IdentityVerificationError(
        'This Google account has been disabled.',
        'USER_DISABLED',
        403
      );
    }
    if (code === 'auth/id-token-expired') {
      throw new IdentityVerificationError(
        'Google sign-in token expired. Please sign in again.',
        'TOKEN_EXPIRED',
        401
      );
    }
    throw new IdentityVerificationError(
      'Google sign-in verification failed.',
      'INVALID_ID_TOKEN',
      401
    );
  }

  // Only invoke IAM-backed getUser when Admin credentials are configured (not required on Spark/Starter Tier)
  if (hasFirebaseAdminCredentials) {
    try {
      const userRecord = await adminAuth.getUser(decoded.uid);
      if (userRecord.disabled) {
        throw new IdentityVerificationError(
          'This Google account has been disabled.',
          'USER_DISABLED',
          403
        );
      }
    } catch (err) {
      if (err instanceof IdentityVerificationError) {
        throw err;
      }
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/user-not-found') {
        throw new IdentityVerificationError(
          'Google account could not be found.',
          'USER_NOT_FOUND',
          401
        );
      }
    }
  }

  return validateDecodedGoogleToken(decoded, {
    expectedProjectId: firebaseProjectId,
    maxAuthAgeSeconds: options?.maxAuthAgeSeconds ?? DEFAULT_MAX_AUTH_AGE_SECONDS,
    verificationMode,
  });
}
