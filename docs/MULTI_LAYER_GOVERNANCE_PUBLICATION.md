# Multi-Layer Governance Publication Report (`F-04`)
**Date:** December 7, 2026  
**Status:** Fixed and Verified

## Overview
The governance data maintenance pipeline has been upgraded to support full multi-layer publication across Layer 1 (Ordinary Passports), Layer 2 (Legal Residence Exemption), and Layer 3 (Third-Country Visa Recognition) without cross-layer pollution or logic blending.

## Implemented Controls
1. **Layer-Dispatched Updates:**
   - `submitCandidateUpdate()` and `approvePendingUpdate()` correctly dispatch overrides to `state.ruleOverrides` (Layer 1), `state.residenceOverrides` (Layer 2), and `state.documentOverrides` (Layer 3) based on the `layer` parameter.
   - Zod validation schemas validate layer-specific record fields (e.g. `acceptedPermitTypes` for Layer 2; `acceptedDocumentCategories` and `acceptedIssuingJurisdictions` for Layer 3).
2. **Live API Endpoints & Client Repository Integration:**
   - New server endpoints `GET /api/visa/residence` and `GET /api/visa/documents` expose active override-merged rule bundles.
   - `StaticResidenceRuleRepository` and `StaticDocumentRuleRepository` attempt fetching live overrides from `/api/visa/residence` and `/api/visa/documents` before falling back to static bundles.
3. **Isolated Cache Invalidation:**
   - `CombinedEligibilityResolver` implements `invalidatePassport()`, `invalidateResidence()`, and `invalidateDocuments()` to clear specific engine caches and resolver state independently upon rule publication or rollback.
