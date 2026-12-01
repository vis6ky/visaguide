# `MORE_INFORMATION_REQUIRED` Map Status & User Resolution Flow

## Visual Palette & Legend Architecture

To distinguish conditional destinations requiring traveler confirmation from confirmed visa categories and unverified/required states, the map uses an **8-category color system** (`src/lib/map/colorScale.ts` & `src/lib/map/mapStyle.ts`):

| Status Key | Legend Label | Map Fill Color | Hover Color | Symbol | Meaning |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `visa_free` | Visa-free | `#16A34A` (Green) | `#22C55E` | `✓` | Entry permitted without prior visa or authorization |
| `visa_held` | Visa held | `#0D9488` (Teal) | `#14B8A6` | `★` | Valid visa already held for destination or covered territory |
| `visa_on_arrival` | Visa on arrival | `#EAB308` (Yellow) | `#FACC15` | `◐` | Visa issued at border checkpoint upon arrival |
| `evisa` | eVisa | `#2563EB` (Blue) | `#3B82F6` | `◈` | Electronic visa required online before departure |
| `eta` | eTA | `#9333EA` (Purple) | `#A855F7` | `✦` | Electronic Travel Authorization required prior to boarding |
| `more_information_required` | More information required | **`#F97316` (Orange)** | `#FB923C` | `◇` | Additional condition or document validity details required before travel |
| `visa_required` | Visa required | `#DC2626` (Red) | `#EF4444` | `✕` | Embassy or consulate visa required in advance |
| `unknown` | Unknown / unverified | `#64748B` (Slate Grey) | `#94A3B8` | `?` | Eligibility unavailable, unverified, or no citizenship selected |

---

## Legend Counters & Separation

- Legend counters (`MapLegend.tsx`) iterate strictly over unique evaluated `destinationCode` entries in `summary.results` (`summary.counts`), excluding `AQ` (Antarctica).
- Conditional destinations (`more_information_required`) are counted **separately** in their own Orange bucket and are **never** merged into confirmed `visa_free`, `visa_on_arrival`, `evisa`, or `eta` totals until all required conditions are confirmed.

---

## Interactive Resolution Flow (`CountryDetailPanel.tsx`)

When a user clicks an Orange destination on the map or selects it via search:

1. **Conditional Banner**: Clearly displays the **potential category** (e.g., `Visa-free`) and the **safe fallback category** (e.g., `Visa required`) if conditions are not met.
2. **Contextual Question Card**:
   - Explains **why** additional information is needed and **which document** (`Passport`, `Legal Residence`, or specific `Additional Visa`) is being checked.
   - Displays the exact official requirement and source provenance (`Sources & Verification`).
   - Offers simple direct buttons (e.g., `"Yes, at least 6 months beyond departure"`, `"Multiple-entry visa"`, `"Yes, previously used"`) plus an optional date picker (`Expiry date`) when validity is requested.
   - Provides a **"Skip for now"** button that dismisses the prompt for that destination while safely preserving `more_information_required` status without granting false eligibility.
3. **Document Validity Requirements Card**:
   - Lists applicable validity rules with clear status badges:
     - `Assumed (6-mo baseline)` (Sky Blue)
     - `Confirmed by user` (Emerald Green)
     - `Verification required` (Amber/Orange)
     - `Not met` (Rose Red)
4. **Immediate Recalculation & Editing**:
   - Submitting an answer updates the Travel Profile immediately, recalculates the entire map, updates polygon/microstate colors, updates legend counts, and persists the answer for reuse across all other matching corridors.
   - Saved answers can be edited or reset at any time via **"Edit saved details"** inside the Evaluation Breakdown card.
