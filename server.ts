import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { eq } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './src/server/app.ts';
import { db } from './src/db/index.ts';
import { productUnits } from './src/db/schema.ts';
import {
  decryptProductTokenWithFallback,
  encryptProductToken,
} from './src/server/crypto/cryptoService.ts';

async function migrateLegacyUnitTokens(): Promise<void> {
  try {
    const units = await db
      .select({
        id: productUnits.id,
        verificationHash: productUnits.verificationHash,
        encryptedToken: productUnits.encryptedToken,
        encryptionIV: productUnits.encryptionIV,
        encryptionAuthTag: productUnits.encryptionAuthTag,
      })
      .from(productUnits);

    let migratedCount = 0;
    for (const unit of units) {
      try {
        const res = decryptProductTokenWithFallback(
          unit.encryptedToken,
          unit.encryptionIV,
          unit.encryptionAuthTag,
          unit.verificationHash
        );
        if (res.usedLegacyKey) {
          const reEncrypted = encryptProductToken(res.token);
          await db
            .update(productUnits)
            .set({
              encryptedToken: reEncrypted.encryptedToken,
              encryptionIV: reEncrypted.encryptionIV,
              encryptionAuthTag: reEncrypted.encryptionAuthTag,
            })
            .where(eq(productUnits.id, unit.id));
          migratedCount++;
        }
      } catch {
        // Leave units encrypted under unknown keys untouched; route handler returns clean 422
      }
    }

    if (migratedCount > 0) {
      console.log(`Migrated ${migratedCount} legacy QR unit key(s) to current encryption key.`);
    }
  } catch (err) {
    console.warn(
      'Background QR key migration skipped:',
      err instanceof Error ? err.message : 'Unknown error'
    );
  }
}

async function startServer() {
  const app = createApiApp();
  const httpServer = http.createServer(app);
  const isProduction = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT || 3000);

  httpServer.on('error', (err) => {
    console.error('HTTP server error:', err);
  });

  if (!isProduction) {
    const vitePromise = createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });

    vitePromise.catch((err) => {
      console.error('Vite middleware initialization failed:', err);
    });

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`TrustMart server running on http://0.0.0.0:${port}`);
    if (process.env.ALLOW_STARTUP_QR_REENCRYPT === 'true') {
      void migrateLegacyUnitTokens();
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start TrustMart server:', err);
  process.exit(1);
});
