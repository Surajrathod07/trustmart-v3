import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Pool } from 'pg';

function fingerprintTarget(rawUrl: string): string {
  const u = new URL(rawUrl);
  return crypto
    .createHash('sha256')
    .update(`${u.hostname.toLowerCase()}:${u.port || '5432'}${u.pathname}`)
    .digest('hex')
    .slice(0, 16);
}

function fingerprintCloudSql(env: NodeJS.ProcessEnv): string | null {
  if (!env.SQL_HOST?.trim() || !env.SQL_DB_NAME?.trim()) {
    return null;
  }
  return crypto
    .createHash('sha256')
    .update(`${env.SQL_HOST.trim().toLowerCase()}:${env.SQL_PORT || '5432'}/${env.SQL_DB_NAME.trim()}`)
    .digest('hex')
    .slice(0, 16);
}

async function runSqlFile(pool: Pool, filename: string): Promise<void> {
  const fullPath = path.resolve(process.cwd(), 'drizzle', filename);
  const content = fs.readFileSync(fullPath, 'utf8');
  // Execute migration file inside a transaction when safe
  const statements = content
    .split(/--> statement-breakpoint/g)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const stmt of statements) {
    await pool.query(stmt);
  }
}

async function main(): Promise<void> {
  const testUrl = process.env.TEST_DATABASE_URL?.trim();
  if (!testUrl) {
    console.error(
      'Refusing to run: TEST_DATABASE_URL is not configured in this environment. Set TEST_DATABASE_URL to an isolated Neon testing branch before migrating.'
    );
    process.exitCode = 1;
    return;
  }

  const testFp = fingerprintTarget(testUrl);
  const prodUrl = process.env.DATABASE_URL?.trim();
  if (prodUrl && fingerprintTarget(prodUrl) === testFp) {
    console.error(
      'SAFETY STOP: TEST_DATABASE_URL points to the exact same host/database as DATABASE_URL. Refusing to migrate.'
    );
    process.exitCode = 1;
    return;
  }

  const cloudSqlFp = fingerprintCloudSql(process.env);
  if (cloudSqlFp && cloudSqlFp === testFp) {
    console.error(
      'SAFETY STOP: TEST_DATABASE_URL points to the same target as SQL_HOST/SQL_DB_NAME. Refusing to migrate.'
    );
    process.exitCode = 1;
    return;
  }

  const isLocal = testUrl.includes('localhost') || testUrl.includes('127.0.0.1');
  const pool = new Pool({
    connectionString: testUrl,
    ssl: !isLocal && !testUrl.includes('sslmode=disable') ? { rejectUnauthorized: false } : undefined,
    max: 3,
    connectionTimeoutMillis: 15000,
  });

  try {
    const check = await pool.query<{
      has_users: boolean;
      has_puf: boolean;
      has_v4: boolean;
    }>(`
      SELECT
        to_regclass('public.users') IS NOT NULL AS has_users,
        to_regclass('public.puf_seals') IS NOT NULL AS has_puf,
        to_regclass('public.company_memberships') IS NOT NULL AS has_v4
    `);

    const state = check.rows[0];
    console.log(
      `Isolated test DB pre-check (fingerprint=${testFp}): users=${state.has_users}, puf_seals=${state.has_puf}, v4_memberships=${state.has_v4}`
    );

    if (!state.has_users) {
      console.log('Applying base migration 0000_eager_thanos.sql...');
      await runSqlFile(pool, '0000_eager_thanos.sql');
    }

    if (!state.has_puf) {
      console.log('Applying V3 PUF migration 0001_trustmart_v3_puf.sql...');
      await runSqlFile(pool, '0001_trustmart_v3_puf.sql');
    }

    console.log('Applying V4 Task 1 migration 0002_trustmart_v4_auth_rbac.sql (idempotent)...');
    await runSqlFile(pool, '0002_trustmart_v4_auth_rbac.sql');

    console.log('Applying V4 Task 2 migration 0003_trustmart_v4_custody.sql (idempotent)...');
    await runSqlFile(pool, '0003_trustmart_v4_custody.sql');

    const verify = await pool.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN (
          'user_identities',
          'facilities',
          'company_memberships',
          'company_applications',
          'company_invitations',
          'access_audit_events',
          'legacy_ownership_links',
          'unit_custody_state',
          'custody_handover_events',
          'custody_discrepancies'
        )
      ORDER BY table_name
    `);

    console.log(
      `V4 migrations verified: ${verify.rows.length}/10 new tables present (${verify.rows.map((r) => r.table_name).join(', ')}).`
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Isolated V4 migration failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
