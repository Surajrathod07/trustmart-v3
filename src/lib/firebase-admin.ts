import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

function resolveFirebaseProjectId(): string | undefined {
  const envProjectId = process.env.FIREBASE_PROJECT_ID?.trim();
  if (envProjectId) {
    return envProjectId;
  }

  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    try {
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw) as { projectId?: string };
      if (parsed.projectId) {
        return parsed.projectId;
      }
    } catch {
      return undefined;
    }
  }

  return undefined;
}

let resolvedAdminAuth: Auth | null = null;
const projectId = resolveFirebaseProjectId();

if (projectId) {
  try {
    if (!getApps().length) {
      initializeApp({ projectId });
    }
    resolvedAdminAuth = getAuth();
  } catch {
    resolvedAdminAuth = null;
  }
}

export const isFirebaseAdminConfigured = resolvedAdminAuth !== null;
export const adminAuth = resolvedAdminAuth;
