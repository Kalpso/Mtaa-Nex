import { DatabaseSync } from 'node:sqlite';
import { newId } from './crypto.ts';

export function writeAuditLog(
  db: DatabaseSync,
  entry: {
    actorUserId: string | null;
    organisationId: string | null;
    action: string;
    targetType: string;
    targetId: string;
    changeSummary: string;
    reason?: string;
  }
): string {
  const id = newId('aud');
  db.prepare(
    `INSERT INTO audit_logs (id, actor_user_id, organisation_id, action, target_type, target_id, change_summary, reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    entry.actorUserId,
    entry.organisationId,
    entry.action,
    entry.targetType,
    entry.targetId,
    entry.changeSummary,
    entry.reason ?? '',
    new Date().toISOString()
  );
  return id;
}

export function createNotification(
  db: DatabaseSync,
  entry: {
    organisationId: string | null;
    userId?: string | null;
    title: string;
    body: string;
    linkPath?: string;
  }
): string {
  const id = newId('ntf');
  db.prepare(
    `INSERT INTO notifications (id, organisation_id, user_id, title, body, link_path, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    id,
    entry.organisationId,
    entry.userId ?? null,
    entry.title,
    entry.body,
    entry.linkPath ?? '/app',
    new Date().toISOString()
  );
  return id;
}

export function parsePagination(query: Record<string, unknown>): { limit: number; offset: number } {
  const rawLimit = Number(query.limit ?? 25);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.trunc(rawLimit))) : 25;
  const rawCursor = Number(query.cursor ?? 0);
  const offset = Number.isFinite(rawCursor) ? Math.max(0, Math.trunc(rawCursor)) : 0;
  return { limit, offset };
}
