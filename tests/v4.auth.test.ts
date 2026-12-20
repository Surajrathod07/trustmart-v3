import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createAuthRouter } from '../src/server/routes/authRoutes.ts';
import adminRoutes from '../src/server/routes/adminRoutes.ts';
import { errorHandler } from '../src/server/middleware/errorHandler.ts';
import { IdentityVerificationError } from '../src/server/auth/tokenService.ts';

function createTestServer() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(
    '/api/auth',
    createAuthRouter({
      verifyGoogleIdToken: async (idToken) => {
        if (idToken.startsWith('bad-')) {
          throw new IdentityVerificationError(
            'Only Google Sign-In accounts are permitted on TrustMart.',
            'INVALID_PROVIDER',
            403
          );
        }
        throw new IdentityVerificationError('Unexpected test token', 'INVALID_ID_TOKEN', 401);
      },
    })
  );
  app.use('/api/admin', adminRoutes);
  app.use(errorHandler);
  return app;
}

async function withServer(app: express.Express, run: (baseUrl: string) => Promise<void>) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('legacy password, public registration, and unhardened firebase auth routes return 410 Gone', async () => {
  await withServer(createTestServer(), async (baseUrl) => {
    for (const path of [
      '/api/auth/login',
      '/api/auth/company/register',
      '/api/auth/customer/register',
      '/api/auth/firebase',
    ]) {
      const res = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'demo@example.com', password: 'secret' }),
      });
      assert.equal(res.status, 410, `Expected 410 Gone for ${path}`);
      const data = (await res.json()) as { code: string };
      assert.equal(data.code, 'LEGACY_AUTH_DISABLED');
    }
  });
});

test('protected admin and scope routes reject unauthenticated direct API access', async () => {
  await withServer(createTestServer(), async (baseUrl) => {
    for (const [method, path] of [
      ['GET', '/api/admin/memberships'],
      ['GET', '/api/admin/invitations'],
      ['POST', '/api/admin/invitations'],
      ['GET', '/api/admin/facilities'],
      ['GET', '/api/admin/audit-events'],
      ['POST', '/api/auth/activate-scope'],
      ['POST', '/api/auth/invitations/accept'],
      ['POST', '/api/auth/company-application'],
    ] as const) {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(method === 'POST' ? { body: JSON.stringify({}) } : {}),
      });
      assert.equal(res.status, 401, `Expected 401 for ${method} ${path}`);
    }
  });
});

test('non-Google / rejected identity tokens are refused on POST /api/auth/google', async () => {
  await withServer(createTestServer(), async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idToken: `bad-${'x'.repeat(50)}`,
        portal: 'COMPANY',
        preferredCheckpoint: 'CP1',
      }),
    });
    assert.equal(res.status, 403);
    const data = (await res.json()) as { code: string };
    assert.equal(data.code, 'INVALID_PROVIDER');
  });
});

test('stale session cookie fails closed without 500 on /api/auth/me and protected routes', async () => {
  await withServer(createTestServer(), async (baseUrl) => {
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: 'tm_session=stale-legacy-token-12345' },
    });
    assert.equal(meRes.status, 200);
    const meData = (await meRes.json()) as { user: unknown };
    assert.equal(meData.user, null);
    assert.ok(meRes.headers.get('set-cookie')?.includes('Max-Age=0'));

    const adminRes = await fetch(`${baseUrl}/api/admin/memberships`, {
      headers: { Cookie: 'tm_session=stale-legacy-token-12345' },
    });
    assert.equal(adminRes.status, 401);
  });
});
