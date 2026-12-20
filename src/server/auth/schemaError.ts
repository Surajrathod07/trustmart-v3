/**
 * Safely walks Drizzle/pg error wrappers to extract the underlying PostgreSQL error code.
 */
export function getPgErrorCode(err: unknown): string | undefined {
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) {
      return code;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/**
 * Returns true when PostgreSQL reports a missing table, column, or enum type
 * (e.g., when V4 migration 0002_trustmart_v4_auth_rbac.sql has not been applied yet).
 */
export function isSchemaMissingError(err: unknown): boolean {
  const code = getPgErrorCode(err);
  return code === '42703' || code === '42P01' || code === '42704';
}
