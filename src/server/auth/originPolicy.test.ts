import test from 'node:test';
import assert from 'node:assert/strict';
import { isOriginAllowed, resolveAllowedOrigins } from './originPolicy.ts';

test('production origin policy enforces strict FRONTEND_ORIGIN and never permits wildcard or unknown origins', () => {
  const prodEnv = {
    NODE_ENV: 'production',
    FRONTEND_ORIGIN: 'https://trustmart-v3.vercel.app',
    APP_URL: 'https://trustmart-v3.vercel.app',
  };

  assert.equal(isOriginAllowed('https://trustmart-v3.vercel.app', 'trustmart-v3.vercel.app', prodEnv), true);
  assert.equal(isOriginAllowed('https://evil.example.com', 'trustmart-v3.vercel.app', prodEnv), false);
  assert.equal(isOriginAllowed('https://ais-dev-xyz.run.app', 'trustmart-v3.vercel.app', prodEnv), false);
  assert.equal(isOriginAllowed('*', 'trustmart-v3.vercel.app', prodEnv), false);

  const wildcardEnv = {
    NODE_ENV: 'production',
    FRONTEND_ORIGIN: '*',
  };
  assert.deepEqual(resolveAllowedOrigins(wildcardEnv).allowedOrigins, []);
  assert.equal(isOriginAllowed('https://evil.example.com', 'trustmart-v3.vercel.app', wildcardEnv), false);
});

test('development AI Studio preview allows same-origin preview hosts even if FRONTEND_ORIGIN retains production Vercel URL', () => {
  const previewEnv = {
    NODE_ENV: 'development',
    FRONTEND_ORIGIN: 'https://trustmart-v3.vercel.app',
    APP_URL: 'https://ais-dev-pzxgptetkxlcnhbm7kz7nx-383333567161.asia-east1.run.app',
  };

  assert.equal(
    isOriginAllowed(
      'https://ais-dev-pzxgptetkxlcnhbm7kz7nx-383333567161.asia-east1.run.app',
      'ais-dev-pzxgptetkxlcnhbm7kz7nx-383333567161.asia-east1.run.app',
      previewEnv
    ),
    true
  );
  assert.equal(
    isOriginAllowed(
      'https://ais-pre-pzxgptetkxlcnhbm7kz7nx-383333567161.asia-east1.run.app',
      'ais-dev-pzxgptetkxlcnhbm7kz7nx-383333567161.asia-east1.run.app',
      previewEnv
    ),
    true
  );
  assert.equal(
    isOriginAllowed(
      'https://evil.example.com',
      'ais-dev-pzxgptetkxlcnhbm7kz7nx-383333567161.asia-east1.run.app',
      previewEnv
    ),
    false
  );
});
