/**
 * Centralized non-sensitive runtime configuration with secure built-in defaults.
 * Keeping ordinary tuning parameters here avoids crowding the Secrets panel.
 * Optional environment variable overrides remain supported when explicitly supplied.
 */

function parseBoundedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  if (!raw || !raw.trim()) {
    return fallback;
  }
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  const rounded = Math.floor(parsed);
  if (rounded < min || rounded > max) {
    return fallback;
  }
  return rounded;
}

export const SERVER_DEFAULTS = {
  PORT: 3000,
  PG_POOL_MAX_LOCAL: 10,
  PG_POOL_MAX_SERVERLESS: 5,
  IDENTITY_SESSION_MINUTES: 15,
  STAFF_SESSION_IDLE_MINUTES: 30,
  STAFF_SESSION_ABSOLUTE_HOURS: 8,
  CUSTOMER_SESSION_DAYS: 7,
  INVITE_DEFAULT_EXPIRY_HOURS: 48,
  INVITE_MAX_EXPIRY_HOURS: 168,
} as const;

export function getServerPort(): number {
  return parseBoundedInt(process.env.PORT, SERVER_DEFAULTS.PORT, 1, 65535);
}

export function getPgPoolMax(): number {
  const fallback = process.env.VERCEL
    ? SERVER_DEFAULTS.PG_POOL_MAX_SERVERLESS
    : SERVER_DEFAULTS.PG_POOL_MAX_LOCAL;
  return parseBoundedInt(process.env.PG_POOL_MAX, fallback, 1, 50);
}

export function getIdentitySessionMinutes(): number {
  return parseBoundedInt(
    process.env.IDENTITY_SESSION_MINUTES,
    SERVER_DEFAULTS.IDENTITY_SESSION_MINUTES,
    5,
    60
  );
}

export function getStaffIdleMinutes(): number {
  return parseBoundedInt(
    process.env.STAFF_SESSION_IDLE_MINUTES,
    SERVER_DEFAULTS.STAFF_SESSION_IDLE_MINUTES,
    5,
    240
  );
}

export function getStaffAbsoluteHours(): number {
  return parseBoundedInt(
    process.env.STAFF_SESSION_ABSOLUTE_HOURS,
    SERVER_DEFAULTS.STAFF_SESSION_ABSOLUTE_HOURS,
    1,
    24
  );
}

export function getCustomerSessionDays(): number {
  return parseBoundedInt(
    process.env.CUSTOMER_SESSION_DAYS,
    SERVER_DEFAULTS.CUSTOMER_SESSION_DAYS,
    1,
    30
  );
}
