export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
  reason?: string;
}

interface FailureBucket {
  failures: number;
  windowStartedAt: number;
  blockedUntil: number;
}

export interface AuthRateLimiterOptions {
  ipWindowMs?: number;
  ipThreshold?: number;
  ipLockoutMs?: number;
  identityWindowMs?: number;
  identityThreshold?: number;
  identityLockoutMs?: number;
  claimWindowMs?: number;
  claimMaxAttempts?: number;
  nowMs?: () => number;
}

export class AdminAuthRateLimiter {
  private readonly ipWindowMs: number;
  private readonly ipThreshold: number;
  private readonly ipLockoutMs: number;
  private readonly identityWindowMs: number;
  private readonly identityThreshold: number;
  private readonly identityLockoutMs: number;
  private readonly claimWindowMs: number;
  private readonly claimMaxAttempts: number;
  private readonly nowMs: () => number;

  private readonly ipLoginBuckets = new Map<string, FailureBucket>();
  private readonly identityBuckets = new Map<string, FailureBucket>();
  private readonly claimBuckets = new Map<string, { count: number; resetAt: number }>();

  constructor(options: AuthRateLimiterOptions = {}) {
    this.ipWindowMs = options.ipWindowMs ?? 15 * 60 * 1000;
    this.ipThreshold = options.ipThreshold ?? 5;
    this.ipLockoutMs = options.ipLockoutMs ?? 15 * 60 * 1000;
    this.identityWindowMs = options.identityWindowMs ?? 15 * 60 * 1000;
    this.identityThreshold = options.identityThreshold ?? 10;
    this.identityLockoutMs = options.identityLockoutMs ?? 15 * 60 * 1000;
    this.claimWindowMs = options.claimWindowMs ?? 15 * 60 * 1000;
    this.claimMaxAttempts = options.claimMaxAttempts ?? 5;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  public checkLoginAllowed(ip: string, identity = 'admin'): RateLimitCheckResult {
    const now = this.nowMs();
    this.pruneBucket(this.ipLoginBuckets, ip, this.ipWindowMs, now);
    this.pruneBucket(this.identityBuckets, identity, this.identityWindowMs, now);

    const ipBucket = this.ipLoginBuckets.get(ip);
    if (ipBucket && ipBucket.blockedUntil > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((ipBucket.blockedUntil - now) / 1000)),
        reason: 'Too many authentication attempts. Please try again later.',
      };
    }

    const idBucket = this.identityBuckets.get(identity);
    if (idBucket && idBucket.blockedUntil > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((idBucket.blockedUntil - now) / 1000)),
        reason: 'Too many authentication attempts. Please try again later.',
      };
    }

    return { allowed: true, retryAfterSeconds: 0 };
  }

  public recordLoginFailure(ip: string, identity = 'admin'): {
    lockedOut: boolean;
    retryAfterSeconds: number;
  } {
    const now = this.nowMs();
    const ipRes = this.incrementFailure(
      this.ipLoginBuckets,
      ip,
      this.ipWindowMs,
      this.ipThreshold,
      this.ipLockoutMs,
      now
    );
    const idRes = this.incrementFailure(
      this.identityBuckets,
      identity,
      this.identityWindowMs,
      this.identityThreshold,
      this.identityLockoutMs,
      now
    );

    const lockedOut = ipRes.lockedOut || idRes.lockedOut;
    const retryAfterSeconds = Math.max(ipRes.retryAfterSeconds, idRes.retryAfterSeconds);
    return { lockedOut, retryAfterSeconds };
  }

  public recordLoginSuccess(ip: string, identity = 'admin'): void {
    this.ipLoginBuckets.delete(ip);
    this.identityBuckets.delete(identity);
  }

  public checkClaimAllowed(ip: string): RateLimitCheckResult {
    const now = this.nowMs();
    const bucket = this.claimBuckets.get(ip);
    if (!bucket || bucket.resetAt <= now) {
      this.claimBuckets.set(ip, { count: 1, resetAt: now + this.claimWindowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (bucket.count >= this.claimMaxAttempts) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
        reason: 'Too many setup attempts. Please try again later.',
      };
    }
    bucket.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  }

  private pruneBucket(
    map: Map<string, FailureBucket>,
    key: string,
    windowMs: number,
    now: number
  ): void {
    const b = map.get(key);
    if (!b) return;
    if (now - b.windowStartedAt > windowMs && b.blockedUntil <= now) {
      map.delete(key);
    }
  }

  private incrementFailure(
    map: Map<string, FailureBucket>,
    key: string,
    windowMs: number,
    threshold: number,
    lockoutMs: number,
    now: number
  ): { lockedOut: boolean; retryAfterSeconds: number } {
    let b = map.get(key);
    if (!b || (now - b.windowStartedAt > windowMs && b.blockedUntil <= now)) {
      b = { failures: 0, windowStartedAt: now, blockedUntil: 0 };
      map.set(key, b);
    }
    b.failures += 1;
    if (b.failures >= threshold) {
      const exponent = Math.min(b.failures - threshold, 6);
      const backoffMs = Math.min(lockoutMs, 2000 * Math.pow(2, exponent));
      const lockDuration = b.failures >= threshold + 2 ? lockoutMs : backoffMs;
      b.blockedUntil = now + lockDuration;
      return {
        lockedOut: true,
        retryAfterSeconds: Math.max(1, Math.ceil(lockDuration / 1000)),
      };
    }
    return { lockedOut: false, retryAfterSeconds: 0 };
  }
}
