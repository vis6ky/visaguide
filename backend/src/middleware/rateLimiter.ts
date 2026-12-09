import type { Request, Response } from 'express';

export interface IpRateLimiterOptions {
  windowMs?: number;
  maxRequests?: number;
  nowMs?: () => number;
}

export class IpRateLimiter {
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly nowMs: () => number;
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  constructor(options: IpRateLimiterOptions = {}) {
    this.windowMs = options.windowMs ?? 60_000;
    this.maxRequests = options.maxRequests ?? 20;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  public check(ip: string): boolean {
    const now = this.nowMs();
    const bucket = this.buckets.get(ip);
    if (!bucket || bucket.resetAt < now) {
      this.buckets.set(ip, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    if (bucket.count >= this.maxRequests) {
      return false;
    }
    bucket.count += 1;
    return true;
  }

  public middleware(req: Request, res: Response, next: () => void): void {
    const clientIp = req.ip || 'unknown';
    if (!this.check(clientIp)) {
      res.status(429).json({
        status: 'rate_limited',
        error: 'Too many refresh checks from this client. Please retry shortly.',
        message: 'Too many refresh checks from this client. Please retry shortly.',
      });
      return;
    }
    next();
  }
}
