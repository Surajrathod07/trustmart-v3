import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, getApps, cert, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

function resolveFirebaseProjectId(): string | undefined {
  const envProjectId = process.env.FIREBASE_PROJECT_ID?.trim();
  if (envProjectId) {
    return envProjectId;
  }

  const viteProjectId = process.env.VITE_FIREBASE_PROJECT_ID?.trim();
  if (viteProjectId) {
    return viteProjectId;
  }

  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    try {
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw) as { projectId?: string };
      if (parsed.projectId) {
        return parsed.projectId.trim();
      }
    } catch {
      return undefined;
    }
  }

  return undefined;
}

function resolveServiceAccount(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as ServiceAccount & {
      private_key?: string;
      client_email?: string;
      project_id?: string;
    };
    if (parsed.private_key && parsed.client_email && parsed.project_id) {
      return {
        projectId: parsed.project_id,
        clientEmail: parsed.client_email,
        privateKey: parsed.private_key.replace(/\\n/g, '\n'),
      };
    }
    if (parsed.privateKey && parsed.clientEmail && parsed.projectId) {
      return {
        projectId: parsed.projectId,
        clientEmail: parsed.clientEmail,
        privateKey: parsed.privateKey.replace(/\\n/g, '\n'),
      };
    }
    return null;
  } catch {
    return null;
  }
}

let resolvedAdminAuth: Auth | null = null;
const serviceAccount = resolveServiceAccount();
const hasAdcPath = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim());
const projectId = resolveFirebaseProjectId() || serviceAccount?.projectId;

/**
 * True only when IAM-backed Firebase Admin credentials are explicitly configured
 * (service account JSON or GOOGLE_APPLICATION_CREDENTIALS).
 * When false, TrustMart uses public-key RS256 ID token verification via Google's
 * Secure Token certificates — compatible with Firebase Starter (Spark) Tier.
 */
export const hasFirebaseAdminCredentials = Boolean(serviceAccount || hasAdcPath);

if (projectId) {
  try {
    if (!getApps().length) {
      if (serviceAccount) {
        initializeApp({
          projectId,
          credential: cert(serviceAccount),
        });
      } else {
        initializeApp({ projectId });
      }
    }
    resolvedAdminAuth = getAuth();
  } catch {
    resolvedAdminAuth = null;
  }
}

export const firebaseProjectId: string | null = projectId || null;
export const isFirebaseAdminConfigured = resolvedAdminAuth !== null;
export const adminAuth = resolvedAdminAuth;
