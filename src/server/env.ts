const HEX_64_REGEX = /^[a-f0-9]{64}$/i;

export interface EnvValidationResult {
  valid: boolean;
  warnings: string[];
  errors: string[];
  databaseMode: 'DATABASE_URL' | 'CLOUD_SQL' | 'UNCONFIGURED';
}

export function validateEnvironment(): EnvValidationResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  const isProd = process.env.NODE_ENV === 'production';

  const hasDatabaseUrl = Boolean(process.env.DATABASE_URL?.trim());
  const hasCloudSql = Boolean(
    process.env.SQL_HOST?.trim() &&
      process.env.SQL_DB_NAME?.trim() &&
      process.env.SQL_USER?.trim()
  );

  const databaseMode: EnvValidationResult['databaseMode'] = hasDatabaseUrl
    ? 'DATABASE_URL'
    : hasCloudSql
    ? 'CLOUD_SQL'
    : 'UNCONFIGURED';

  if (databaseMode === 'UNCONFIGURED') {
    errors.push(
      'Database configuration missing: set DATABASE_URL or SQL_HOST, SQL_DB_NAME, and SQL_USER.'
    );
  }

  const sessionSecret = process.env.SESSION_SECRET?.trim() || '';
  if (!sessionSecret) {
    if (isProd) {
      errors.push('SESSION_SECRET is required in production.');
    } else {
      warnings.push('SESSION_SECRET is not set; using database-backed random session tokens only.');
    }
  } else if (sessionSecret.length < 32) {
    warnings.push('SESSION_SECRET should be at least 32 characters (64-char hex recommended).');
  }

  const qrKey = process.env.QR_ENCRYPTION_KEY?.trim() || '';
  if (!qrKey) {
    if (isProd && !process.env.SQL_PASSWORD) {
      errors.push('QR_ENCRYPTION_KEY (64-character hex) is required in production.');
    } else {
      warnings.push(
        'QR_ENCRYPTION_KEY is not explicitly set; falling back to deterministic development key.'
      );
    }
  } else if (!HEX_64_REGEX.test(qrKey)) {
    warnings.push(
      'QR_ENCRYPTION_KEY is not a 64-character hex string; deriving 32-byte key via SHA-256.'
    );
  }

  return {
    valid: errors.length === 0,
    warnings,
    errors,
    databaseMode,
  };
}
