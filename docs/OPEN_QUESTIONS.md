# Open Questions — Resolved (Phase 0 Approved)

All Phase 0 architectural questions have been reviewed and resolved by the project owner:

| ID | Topic | Approved Resolution | Reference |
|---|---|---|---|
| **OQ-1** | Initial Passport Baseline Data Policy | Use MIT-licensed open passport dataset strictly as a `partially_verified` research baseline; require official government sources before marking eligibility confirmed. Unknown/insufficiently verified destinations remain Grey. | `ADR-008` |
| **OQ-2** | Commercial API Budget vs. Zero-Cost Data | Zero-cost data strategy for MVP prioritizing official immigration/MFA sources; keep `RuleRepository` ready for future commercial providers without paid dependencies. | `ADR-009` |
| **OQ-3** | Disputed Territories & Territory Granularity | Represent separate immigration jurisdictions independently (`HK`, `MO`, `TW`, `XK`, and distinct overseas territories), plus explicit handling for microstates and disputed/indeterminate regions. | `ADR-010` |
| **OQ-4** | Default Initial Map State | Neutral Grey world map with no preselected passport, prompting the user to select citizenship. | `ADR-011` |
| **OQ-5** | Default Map Projection | Mercator as the default projection with an optional 3D Globe toggle; projection changes must never alter eligibility results. | `ADR-011` |
| **OQ-6** | Release Intent | Free public utility initially (no login, subscriptions, or payments in MVP), preserving future commercial flexibility. | `ADR-012` |

## Additional Approved Architectural Guardrails
1. Unknown eligibility must never be interpreted as visa-free.
2. Partially verified data must never be presented as officially verified.
3. Every confirmed eligibility result must have traceable source provenance.
4. The eligibility engine must remain completely independent of MapLibre and the frontend.
5. Map recoloring performance must be benchmarked rather than assumed.
6. Microstates, disputed territories, and special immigration jurisdictions must be handled explicitly.
7. Changing projections must never change eligibility results.
8. Visa rules must remain updatable without rebuilding the frontend bundle.
