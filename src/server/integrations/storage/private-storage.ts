import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AppError } from '../../common/errors.ts';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB

export function getPrivateStorageRoot(): string {
  const root = path.resolve(process.cwd(), 'data', 'uploads');
  if (!fs.existsSync(root)) {
    fs.mkdirSync(root, { recursive: true });
  }
  return root;
}

export function savePrivateDocument(params: {
  organisationId: string;
  originalName: string;
  mimeType: string;
  base64Content: string;
}): { storageKey: string; sizeBytes: number } {
  if (!ALLOWED_MIME_TYPES.has(params.mimeType)) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      'Unsupported file type. Allowed types: PDF, PNG, JPEG, WEBP.'
    );
  }

  const cleanBase64 = params.base64Content.replace(/^data:[^;]+;base64,/, '').trim();
  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_BYTES) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      'File size must be between 1 byte and 2 MB.'
    );
  }

  const extMap: Record<string, string> = {
    'application/pdf': '.pdf',
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
  };
  const ext = extMap[params.mimeType] ?? '.bin';
  const safeOrg = params.organisationId.replace(/[^a-zA-Z0-9_-]/g, '');
  const fileKey = `${safeOrg}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;

  const root = getPrivateStorageRoot();
  const resolved = path.resolve(root, fileKey);
  if (!resolved.startsWith(root + path.sep)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid storage path.');
  }

  const dir = path.dirname(resolved);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(resolved, buffer);

  return {
    storageKey: fileKey,
    sizeBytes: buffer.length,
  };
}

export function readPrivateDocument(storageKey: string): Buffer {
  const root = getPrivateStorageRoot();
  const resolved = path.resolve(root, storageKey);
  if (!resolved.startsWith(root + path.sep) || !fs.existsSync(resolved)) {
    throw new AppError('NOT_FOUND', 404, 'Stored document not found.');
  }
  return fs.readFileSync(resolved);
}
