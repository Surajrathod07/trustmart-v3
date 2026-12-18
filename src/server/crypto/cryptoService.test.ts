import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateProductToken,
  hashProductToken,
  timingSafeEqualHex,
  encryptProductToken,
  decryptProductToken,
  decryptProductTokenWithFallback,
  buildQrPayload,
  parseQrPayload,
  maskVerificationHash,
} from './cryptoService.ts';
import {
  canCompanyTransitionOrder,
  canCustomerConfirmDelivery,
  isOrderEligibleForVerification,
} from '../services/orderLifecycle.ts';

test('CSPRNG generates unique 256-bit hex tokens and consistent SHA-256 hashes', () => {
  const t1 = generateProductToken();
  const t2 = generateProductToken();
  assert.equal(t1.length, 64);
  assert.equal(t2.length, 64);
  assert.notEqual(t1, t2);

  const h1 = hashProductToken(t1);
  const h1Again = hashProductToken(t1.toUpperCase());
  const h2 = hashProductToken(t2);
  assert.equal(h1.length, 64);
  assert.equal(h1, h1Again);
  assert.notEqual(h1, h2);
  assert.equal(timingSafeEqualHex(h1, h1Again), true);
  assert.equal(timingSafeEqualHex(h1, h2), false);
  assert.equal(timingSafeEqualHex('invalid', h1), false);
});

test('AES-256-GCM encryption recovers exact original product token', () => {
  const token = generateProductToken();
  const encrypted = encryptProductToken(token);
  assert.notEqual(encrypted.encryptedToken, token);
  const decrypted = decryptProductToken(
    encrypted.encryptedToken,
    encrypted.encryptionIV,
    encrypted.encryptionAuthTag
  );
  assert.equal(decrypted, token);

  const fallbackCheck = decryptProductTokenWithFallback(
    encrypted.encryptedToken,
    encrypted.encryptionIV,
    encrypted.encryptionAuthTag,
    hashProductToken(token)
  );
  assert.equal(fallbackCheck.token, token);
  assert.equal(fallbackCheck.usedLegacyKey, false);

  assert.throws(() =>
    decryptProductTokenWithFallback(
      encrypted.encryptedToken,
      encrypted.encryptionIV,
      '00'.repeat(16)
    )
  );
});

test('QR payload formatting and validation rejects malformed payloads', () => {
  const token = generateProductToken();
  const payload = buildQrPayload(token);
  const parsed = parseQrPayload(payload);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.token, token);

  assert.equal(parseQrPayload('https://example.com').valid, false);
  assert.equal(parseQrPayload('TM1:short').valid, false);
  assert.equal(maskVerificationHash(hashProductToken(token)).includes('••••••••'), true);
});

test('Order lifecycle enforces valid transitions and delivery prerequisites', () => {
  assert.equal(canCompanyTransitionOrder('PLACED', 'PROCESSING'), true);
  assert.equal(canCompanyTransitionOrder('PLACED', 'SHIPPED'), true);
  assert.equal(canCompanyTransitionOrder('PLACED', 'DELIVERED'), false);
  assert.equal(canCompanyTransitionOrder('SHIPPED', 'PROCESSING'), false);
  assert.equal(canCustomerConfirmDelivery('SHIPPED'), true);
  assert.equal(canCustomerConfirmDelivery('PLACED'), false);
  assert.equal(isOrderEligibleForVerification('SHIPPED'), false);
  assert.equal(isOrderEligibleForVerification('DELIVERED'), true);
});
