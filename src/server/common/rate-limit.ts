import type { NextFunction, Request, Response } from 'express';
import { AppError } from './errors.ts';

interface BucketEntry {
  timestamps: number[];
}

export function createRateLimiter(options: {
  bucket: string;
  windowMs: number;
  maxRequests: number;
}) {
  const store = new Map<string, BucketEntry>();

  return (req: Request, _res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.bucket}:${ip}`;
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const existing = store.get(key) ?? { timestamps: [] };
    existing.timestamps = existing.timestamps.filter((t) => t > cutoff);

    if (existing.timestamps.length >= options.maxRequests) {
      next(new AppError('RATE_LIMITED', 429, `Too many requests on ${options.bucket}. Please retry shortly.`));
      return;
    }

    existing.timestamps.push(now);
    store.set(key, existing);
    next();
  };
}
