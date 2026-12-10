# Checkpoint & Restoration Guide

## Current Checkpoint
- **Tag:** `checkpoint-stable` (also tagged `checkpoint-v1.0`)
- **Status:** Verified production-ready state with all 5 phases, blocker remediations F-01 through F-04, 6-month ordinary passport validity fix, frontend/backend separation, and live deployment configuration.
- **Test Pass Rate:** 18/18 test suites (132/132 unit & integration tests passing).

## How to Reset Future Changes
To revert the workspace back to this exact checkpoint at any time, run:

```bash
npm run reset:checkpoint
```

Or execute directly via git:

```bash
git reset --hard checkpoint-stable
git clean -fd
npm run build
```
