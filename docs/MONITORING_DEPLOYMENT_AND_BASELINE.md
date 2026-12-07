# Monitoring Deployment & Baseline Report (`F-01`)
**Date:** December 7, 2026  
**Status:** Fixed and Verified

## Overview
Automated operational source monitoring and baseline collection have been deployed to ensure sustainable governance without fabricated data or unverified claims.

## Implemented Controls
1. **Exclusive Concurrency Lock (`monitor.lock`):**
   - Background runs and CLI baseline batches acquire an exclusive file lock (`data/db/monitor.lock`) with dead-PID and stale-lock recovery (10-minute TTL) to prevent overlapping cron runs.
2. **Baseline Collection CLI (`scripts/verify-sources.ts`):**
   - Run via `npx tsx scripts/verify-sources.ts --baseline --limit=50 --robots`.
   - Crawls Tier 1 and Tier 2 official government sources, parses `robots.txt` policies, respects polite crawl delays, and computes honest SHA-256 content hashes only upon successful HTTP 200 retrieval.
3. **Operator Telemetry:**
   - `/api/health` and the Admin Governance Overview report real-time telemetry including `schedulerRuntimeStatus`, `lastSuccessfulRefreshAt`, `nextScheduledCheckAt`, and `sourcesBaselined`.
