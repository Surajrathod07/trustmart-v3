import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';
import custodyRoutes from '../src/server/routes/custodyRoutes.ts';
import { errorHandler } from '../src/server/middleware/errorHandler.ts';

function createCustodyTestServer() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/custody', custodyRoutes);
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

test('custody routes reject unauthenticated access across all endpoints', async () => {
  await withServer(createCustodyTestServer(), async (baseUrl) => {
    for (const [method, path] of [
      ['GET', '/api/custody/units'],
      ['GET', '/api/custody/units/00000000-0000-0000-0000-000000000001/ledger'],
      ['GET', '/api/custody/couriers'],
      ['POST', '/api/custody/handover'],
      ['GET', '/api/custody/discrepancies'],
      ['POST', '/api/custody/discrepancies/00000000-0000-0000-0000-000000000001/resolve'],
    ] as const) {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(method === 'POST' ? { body: JSON.stringify({}) } : {}),
      });
      assert.equal(res.status, 401, `Expected 401 for ${method} ${path}`);
      const data = (await res.json()) as { code?: string };
      assert.equal(data.code, 'UNAUTHENTICATED');
    }
  });
});

test('stale session cookie fails closed without 500 on custody endpoints', async () => {
  await withServer(createCustodyTestServer(), async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/custody/units`, {
      headers: { Cookie: 'tm_session=invalid-stale-token-987654' },
    });
    assert.equal(res.status, 401);
  });
});
