# Admin Authentication & Hardening Report (`F-03`)
**Date:** December 7, 2026  
**Status:** Fixed and Verified

## Overview
Administrative access protecting governance mutations, rule approvals, source flagging, and dataset rollbacks has been hardened against brute-force attacks, unauthorized credential claims, and session fixation.

## Implemented Controls
1. **Bruteforce Rate Limiting & Lockouts (`/server/authRateLimiter.ts`):**
   - Tracks failed login attempts per client IP and per identity (`'admin'`).
   - Implements progressive exponential backoff (e.g. 2s, 4s, 8s, up to 15-minute lockout).
   - Returns standard HTTP `429 Too Many Requests` with a `Retry-After` header.
2. **Production Mode Claim Lockdown:**
   - In `NODE_ENV === 'production'`, public endpoint `/api/admin/auth/claim` is disabled unless `VISA_BOOTSTRAP_SECRET` matches an environment variable or `VISA_ADMIN_TOKEN` is explicitly configured.
   - When no admin secret or token is configured in production, the server logs a clear startup warning and locks the admin console (`adminSetupDisabled: true`) while keeping all public map and eligibility endpoints fully operational.
3. **Constant-Time Verification & Session Revocation:**
   - Passcode verification uses `crypto.timingSafeEqual` to prevent timing side-channel attacks.
   - Server-side bearer tokens are stored exclusively in memory with an 8-hour expiration.
   - New endpoint `POST /api/admin/auth/logout` explicitly revokes active session tokens.
