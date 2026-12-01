# Travel Document Validity Assumptions

## Overview

To keep the initial travel profile fast and accessible—requiring only **Citizenship / Passport**, optional **Legal Residence**, and optional **Other Valid Visas**—the eligibility engine applies transparent, conservative baseline validity assumptions rather than blocking users with upfront expiry-date forms.

---

## Baseline Profile Assumptions

1. **Citizenship Passport**: Initially assumed to have **at least 6 months (180 days)** of remaining validity anchored to the **date of arrival**.
2. **Selected Additional Visas**: Each selected additional visa (US, UK, Schengen, Canadian, Australian, National) is initially assumed to have **at least 6 months (180 days)** of remaining validity from **arrival**.
3. **Selected Legal Residence Permits**: Initially treated as **currently valid** for baseline evaluation, subject to any destination-specific minimum remaining validity, permit type, or status category rules.

---

## User Notification Requirement

Displayed directly beneath the Travel Profile configuration panel (`src/components/TravelProfilePanel.tsx` / `VALIDITY_REMINDER_NOTIFICATION` in `src/engine/validity.ts`):

> *"Travel document reminder: This map initially assumes your passport and selected visas have at least 6 months of validity remaining. Always verify the specific validity requirements of your destination before travelling."*

This banner explicitly communicates that the 6-month baseline is a **user-profile convenience assumption**, **not** an official immigration guarantee, and **never** overrides destination-specific validity requirements.

---

## Anchors & Non-Interchangeability

The engine (`src/engine/validity.ts` & `src/engine/documents.ts`) distinguishes between distinct official validity anchors and does **not** treat them as interchangeable:

| Anchor Type (`ValidityAnchor`) | Covered by 6-Month Arrival Assumption? | Examples | Behavior When Unconfirmed |
| :--- | :---: | :--- | :--- |
| `from_arrival` ($\le 180$ days) | **Yes** | `AE` (180d US/UK/EU visa), `FM` (120d passport) | Satisfied as `Assumed (6-mo baseline)` with disclosure |
| `from_arrival` ($> 180$ days) | **No** | Golden visas / long-stay permits ($\ge 365$d) | Triggers `more_information_required` (Orange) |
| `beyond_departure` | **No** | `PH`, `WS`, `CK`, `KI` (6m beyond departure) | Triggers `more_information_required` (Orange) |
| `beyond_stay` / `beyond_visa_expiration` | **No** | `NU` (3m beyond stay), `UZ` (3m beyond visa expiry) | Triggers `more_information_required` (Orange) |
| `throughout_stay` | **Yes** (if $\le 180$d / current) | `MX`, `CR` (valid throughout stay) | Covered for valid documents once entry/use rules are met |

---

## Strict Disclosure & Anti-False-Eligibility Safeguards

- **No Official Verification Claim**: Assumed baseline rules are labeled `Assumed (6-mo baseline)` in `CountryDetailPanel.tsx` (`applicableValidityRequirements`), never `Confirmed by user` or officially verified document checks.
- **No Unanswered Over-Promotion**: If a destination requires validity beyond arrival (e.g., 6 months beyond planned departure, 3 months beyond intended stay, or $>180$ days) or requires extra permit/visa metadata (such as multiple-entry or prior US entry), the destination evaluates to `more_information_required` (Orange) until confirmed.
- **Safe Rejection**: If a user answers "No" or supplies an expiry date shorter than required, the requirement transitions to `Not met` and the destination resolves safely to its citizenship/fallback category (`visa_required` or `unknown`).
