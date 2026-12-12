import { DatabaseSync } from 'node:sqlite';
import { AppError } from './errors.ts';
import { newId, sha256Hex } from './crypto.ts';

export function executeIdempotent<T>(
  db: DatabaseSync,
  params: {
    scope: string;
    organisationId: string;
    idempotencyKey?: string;
    payload: unknown;
    statusCode?: number;
  },
  fn: () => T
): { result: T; statusCode: number; replayed: boolean } {
  const key = params.idempotencyKey?.trim();
  if (!key) {
    return {
      result: fn(),
      statusCode: params.statusCode ?? 200,
      replayed: false,
    };
  }

  const requestHash = sha256Hex(JSON.stringify(params.payload ?? {}));
  const existing = db
    .prepare(
      'SELECT request_hash, response_status, response_body_json FROM idempotency_receipts WHERE scope = ? AND organisation_id = ? AND idempotency_key = ?'
    )
    .get(params.scope, params.organisationId, key) as
    | { request_hash: string; response_status: number; response_body_json: string }
    | undefined;

  if (existing) {
    if (existing.request_hash !== requestHash) {
      throw new AppError(
        'IDEMPOTENCY_CONFLICT',
        409,
        'Idempotency key was already used with a different request payload.'
      );
    }
    return {
      result: JSON.parse(existing.response_body_json) as T,
      statusCode: existing.response_status,
      replayed: true,
    };
  }

  const result = fn();
  const statusCode = params.statusCode ?? 200;
  db.prepare(
    `INSERT INTO idempotency_receipts (id, scope, organisation_id, idempotency_key, request_hash, response_status, response_body_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    newId('idem'),
    params.scope,
    params.organisationId,
    key,
    requestHash,
    statusCode,
    JSON.stringify(result),
    new Date().toISOString()
  );

  return { result, statusCode, replayed: false };
}
