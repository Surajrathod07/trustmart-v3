import crypto from 'node:crypto';

const QR_PAYLOAD_PREFIX = 'TM1:';
const TOKEN_HEX_REGEX = /^[a-f0-9]{64}$/i;

function getEncryptionKey(): Buffer {
  const configured = process.env.QR_ENCRYPTION_KEY?.trim();
  if (configured) {
    if (/^[a-f0-9]{64}$/i.test(configured)) {
      return Buffer.from(configured, 'hex');
    }
    return crypto.createHash('sha256').update(configured, 'utf8').digest();
  }

  const sqlPassword = process.env.SQL_PASSWORD || '';
  if (process.env.NODE_ENV === 'production' && !sqlPassword) {
    throw new Error('QR_ENCRYPTION_KEY environment variable is required in production.');
  }

  // Deterministic derivation from stable database identity (never ephemeral container hostname)
  const devMaterial = `${sqlPassword}:${process.env.SQL_DB_NAME || 'trustmart'}:${process.env.SQL_USER || 'trustmart-dev'}`;
  return crypto.scryptSync(devMaterial, 'trustmart-qr-dev-salt', 32);
}

function getLegacyFallbackKeys(): Buffer[] {
  if (process.env.NODE_ENV === 'production') {
    return [];
  }
  const sqlPassword = process.env.SQL_PASSWORD || '';
  const candidates = new Set<string>([
    `${sqlPassword}:${process.env.SQL_DB_NAME || 'trustmart'}:${process.env.SQL_USER || 'trustmart-dev'}`,
    `${sqlPassword}:localhost`,
    `${sqlPassword}:`,
    `${sqlPassword}:${process.env.APPLET_ID || 'localhost'}`,
    `:localhost`,
  ]);
  return Array.from(candidates).map((material) =>
    crypto.scryptSync(material, 'trustmart-qr-dev-salt', 32)
  );
}

function decryptWithKey(
  key: Buffer,
  encryptedToken: string,
  encryptionIV: string,
  encryptionAuthTag: string
): string {
  const iv = Buffer.from(encryptionIV, 'hex');
  const authTag = Buffer.from(encryptionAuthTag, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedToken, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function generateProductToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashProductToken(tokenHex: string): string {
  return crypto.createHash('sha256').update(tokenHex.toLowerCase(), 'utf8').digest('hex');
}

export function timingSafeEqualHex(hexA: string, hexB: string): boolean {
  if (typeof hexA !== 'string' || typeof hexB !== 'string') {
    return false;
  }
  const normalizedA = hexA.trim().toLowerCase();
  const normalizedB = hexB.trim().toLowerCase();
  if (!TOKEN_HEX_REGEX.test(normalizedA) || !TOKEN_HEX_REGEX.test(normalizedB)) {
    return false;
  }
  const bufA = Buffer.from(normalizedA, 'hex');
  const bufB = Buffer.from(normalizedB, 'hex');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function encryptProductToken(tokenHex: string): {
  encryptedToken: string;
  encryptionIV: string;
  encryptionAuthTag: string;
} {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(tokenHex, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encryptedToken: encrypted.toString('hex'),
    encryptionIV: iv.toString('hex'),
    encryptionAuthTag: authTag.toString('hex'),
  };
}

export function decryptProductToken(
  encryptedToken: string,
  encryptionIV: string,
  encryptionAuthTag: string
): string {
  return decryptWithKey(getEncryptionKey(), encryptedToken, encryptionIV, encryptionAuthTag);
}

export function decryptProductTokenWithFallback(
  encryptedToken: string,
  encryptionIV: string,
  encryptionAuthTag: string,
  expectedHash?: string
): { token: string; usedLegacyKey: boolean } {
  const primaryKey = getEncryptionKey();
  try {
    const token = decryptWithKey(primaryKey, encryptedToken, encryptionIV, encryptionAuthTag);
    return { token, usedLegacyKey: false };
  } catch (primaryErr) {
    for (const legacyKey of getLegacyFallbackKeys()) {
      try {
        const token = decryptWithKey(legacyKey, encryptedToken, encryptionIV, encryptionAuthTag);
        if (!expectedHash || hashProductToken(token) === expectedHash) {
          return { token, usedLegacyKey: true };
        }
      } catch {
        // Continue trying legacy candidates
      }
    }
    throw primaryErr;
  }
}

export function buildQrPayload(tokenHex: string): string {
  return `${QR_PAYLOAD_PREFIX}${tokenHex.toLowerCase()}`;
}

export function parseQrPayload(rawPayload: string): { valid: boolean; token?: string; reason?: string } {
  if (typeof rawPayload !== 'string') {
    return { valid: false, reason: 'Invalid QR code payload.' };
  }
  const trimmed = rawPayload.trim();
  if (!trimmed.startsWith(QR_PAYLOAD_PREFIX)) {
    return { valid: false, reason: 'Invalid QR code format. Expected a TrustMart cryptographic identity tag.' };
  }
  const token = trimmed.slice(QR_PAYLOAD_PREFIX.length).trim().toLowerCase();
  if (!TOKEN_HEX_REGEX.test(token)) {
    return { valid: false, reason: 'Malformed product cryptographic token.' };
  }
  return { valid: true, token };
}

export function maskVerificationHash(hashHex: string): string {
  if (!hashHex || hashHex.length < 16) return '••••';
  return `${hashHex.slice(0, 8)}••••••••${hashHex.slice(-8)}`;
}

export function generateVerificationReference(): string {
  return `TMV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

export function generateUnitCode(): string {
  return `TMU-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function generateOrderNumber(): string {
  return `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}
