import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateDecodedGoogleToken,
  emailsMatchExact,
  generateOpaqueToken,
  digestOpaqueToken,
  timingSafeEqualDigest,
  IdentityVerificationError,
} from './tokenService.ts';

const NOW = 1_800_000_000;
const PROJECT_ID = 'trustmart-v4-test';

function validDecodedToken(overrides: Record<string, unknown> = {}) {
  return {
    aud: PROJECT_ID,
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    exp: NOW + 3600,
    auth_time: NOW - 60,
    uid: 'google-uid-123',
    email: 'Operator@Example.com',
    email_verified: true,
    name: 'Test Operator',
    firebase: { sign_in_provider: 'google.com', identities: {} },
    ...overrides,
  };
}

test('accepts valid verified Google ID token and normalizes email', () => {
  const identity = validateDecodedGoogleToken(validDecodedToken(), {
    expectedProjectId: PROJECT_ID,
    nowSeconds: NOW,
  });
  assert.equal(identity.firebaseProjectId, PROJECT_ID);
  assert.equal(identity.firebaseUid, 'google-uid-123');
  assert.equal(identity.email, 'operator@example.com');
  assert.equal(identity.provider, 'google.com');
  assert.equal(identity.emailVerified, true);
});

test('rejects wrong project audience, wrong issuer, expired token, stale auth_time, non-Google provider, and unverified email', () => {
  const cases: Array<{ label: string; overrides: Record<string, unknown>; code: string }> = [
    { label: 'wrong audience', overrides: { aud: 'other-project' }, code: 'INVALID_AUDIENCE' },
    {
      label: 'wrong issuer',
      overrides: { iss: 'https://securetoken.google.com/other-project' },
      code: 'INVALID_ISSUER',
    },
    { label: 'expired token', overrides: { exp: NOW - 1 }, code: 'TOKEN_EXPIRED' },
    { label: 'stale auth_time', overrides: { auth_time: NOW - 2000 }, code: 'STALE_AUTH_TIME' },
    {
      label: 'password provider',
      overrides: { firebase: { sign_in_provider: 'password' } },
      code: 'INVALID_PROVIDER',
    },
    {
      label: 'unverified email',
      overrides: { email_verified: false },
      code: 'EMAIL_NOT_VERIFIED',
    },
  ];

  for (const c of cases) {
    assert.throws(
      () =>
        validateDecodedGoogleToken(validDecodedToken(c.overrides), {
          expectedProjectId: PROJECT_ID,
          nowSeconds: NOW,
        }),
      (err: unknown) => {
        assert.ok(err instanceof IdentityVerificationError, `Expected IdentityVerificationError for ${c.label}`);
        assert.equal(err.code, c.code, `Unexpected code for ${c.label}`);
        return true;
      }
    );
  }
});

test('emailsMatchExact enforces strict equality without Gmail dot or plus alias folding', () => {
  assert.equal(emailsMatchExact('Alice@Company.com', 'alice@company.com'), true);
  assert.equal(emailsMatchExact('alice.smith@gmail.com', 'alicesmith@gmail.com'), false);
  assert.equal(emailsMatchExact('alice+tag@gmail.com', 'alice@gmail.com'), false);
  assert.equal(emailsMatchExact('alice@company.com', 'bob@company.com'), false);
});

test('opaque token generation and SHA-256 digest verification are high-entropy and constant-time', () => {
  const token1 = generateOpaqueToken(32);
  const token2 = generateOpaqueToken(32);
  assert.notEqual(token1, token2);
  assert.ok(token1.length >= 40);

  const digest1 = digestOpaqueToken(token1);
  const digest2 = digestOpaqueToken(token2);
  assert.equal(digest1.length, 64);
  assert.equal(timingSafeEqualDigest(digest1, digest1), true);
  assert.equal(timingSafeEqualDigest(digest1, digest2), false);
});
