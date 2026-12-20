import { db } from '../../db/index.ts';
import { accessAuditEvents } from '../../db/schema.ts';
import type { V4Role } from '../../shared/authRoles.ts';
import { isSchemaMissingError } from './schemaError.ts';

export interface AuditEventInput {
  actorUserId?: string | null;
  companyId?: string | null;
  targetUserId?: string | null;
  action: string;
  outcome: 'ALLOWED' | 'DENIED' | 'ERROR';
  role?: V4Role | null;
  facilityId?: string | null;
  metadata?: Record<string, unknown>;
}

const REDACTED_KEYS = new Set([
  'token',
  'idtoken',
  'invitetoken',
  'sessiontoken',
  'password',
  'secret',
  'authorization',
  'cookie',
  'privatekey',
]);

function sanitizeMetadata(input?: Record<string, unknown>): string {
  if (!input) return '{}';
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      safe[key] = '[REDACTED]';
    } else if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
      safe[key] = value;
    } else {
      safe[key] = String(value);
    }
  }
  return JSON.stringify(safe);
}

export async function recordAccessAuditEvent(input: AuditEventInput): Promise<void> {
  try {
    await db.insert(accessAuditEvents).values({
      actorUserId: input.actorUserId ?? null,
      companyId: input.companyId ?? null,
      targetUserId: input.targetUserId ?? null,
      action: input.action.slice(0, 96),
      outcome: input.outcome,
      role: input.role ?? null,
      facilityId: input.facilityId ?? null,
      metadataJson: sanitizeMetadata(input.metadata),
    });
  } catch (err) {
    if (isSchemaMissingError(err)) {
      return;
    }
    // Audit write failures must never leak secrets
    console.error('[TrustMart Audit] Failed to persist event:', err instanceof Error ? err.message : 'unknown');
  }
}
