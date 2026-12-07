# Three-Layer Eligibility Architecture (Phase 0)

## 1. Architecture Overview
The eligibility engine evaluates travel permissions across three distinct, modular layers:
1. **PassportEligibilityEngine:** Evaluates direct bilateral or unilateral passport rules (Visa Free, VoA, eVisa, eTA, Visa Required).
2. **ResidenceEligibilityEngine:** Evaluates legal residence exemptions (e.g., GCC residency, Schengen/US permanent residence).
3. **ThirdCountryVisaEligibilityEngine:** Evaluates qualifying third-country visas (e.g., US, UK, Schengen, Canada visas granting conditional exemptions).

## 2. Final Combiner Logic
A deterministic resolver combines the three layers:
- Passport baseline establishes the foundational requirement.
- Residence and third-country visa layers can grant exemptions (upgrading status to visa-free/eVisa/eTA/VoA) but never downgrade a passport-free entry or override conflicting/unknown statuses without explicit verification.
