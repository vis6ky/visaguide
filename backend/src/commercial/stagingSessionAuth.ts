import crypto from 'node:crypto';
import type { CommercialActorRole } from '@visaguide/shared-types';

export interface StagingSessionClaims {
  sub: string;
  email: string;
  role: CommercialActorRole;
  iat: number;
  iatMs: number;
  exp: number;
  scope: 'commercial_user';
}

export class StagingSessionTokenService {
  private readonly secret: string;

  constructor(secret?: string) {
    this.secret =
      secret ??
      process.env['SESSION_TOKEN_SECRET'] ??
      crypto.randomBytes(32).toString('hex');
  }

  issueToken(
    user: { userId: string; email: string; role: CommercialActorRole },
    ttlSeconds = 3600
  ): string {
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const claims: StagingSessionClaims = {
      sub: user.userId,
      email: user.email,
      role: user.role,
      iat: nowSec,
      iatMs: nowMs,
      exp: nowSec + ttlSeconds,
      scope: 'commercial_user',
    };
    const body = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.secret)
      .update(body, 'utf8')
      .digest('base64url');
    return `vg_usr_${body}.${sig}`;
  }

  verifyToken(token: string): StagingSessionClaims | null {
    if (!token.startsWith('vg_usr_')) return null;
    const raw = token.slice('vg_usr_'.length);
    const [body, sig] = raw.split('.');
    if (!body || !sig) return null;

    const expectedSig = crypto
      .createHmac('sha256', this.secret)
      .update(body, 'utf8')
      .digest('base64url');

    const providedBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

    try {
      const parsed = JSON.parse(
        Buffer.from(body, 'base64url').toString('utf8')
      ) as StagingSessionClaims;
      if (parsed.scope !== 'commercial_user' || !parsed.sub) return null;
      if (typeof parsed.exp !== 'number' || parsed.exp <= Math.floor(Date.now() / 1000)) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }
}
