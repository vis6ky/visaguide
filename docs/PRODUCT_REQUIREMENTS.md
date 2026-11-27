# Product Requirements Document (PRD)

## 1. Functional Requirements

### FR-1: Travel Profile Configuration
The user must be able to configure a travel profile via a compact floating selector without leaving the map:

- **FR-1.1 Citizenship / Passport Country (Required):**
  - Searchable single-select dropdown covering ISO 3166-1 alpha-2 sovereign states and recognized passport-issuing territories.
  - Default initial state or prompt to select passport before/upon viewing eligibility (must not silently pretend a passport is selected if none is chosen; or clearly indicate the active sample/selected passport).
- **FR-1.2 Country of Legal Residence (Optional):**
  - Searchable single-select dropdown with a clear "None / Same as citizenship" option.
  - Allows distinguishing citizenship from legal residency (e.g., Indian citizen legally residing in the UAE or Germany).
  - Optional metadata when relevant: residence permit type / permanent vs. temporary status.
- **FR-1.3 Additional Valid Travel Documents (Optional, Expandable Section):**
  - Users can add, edit, toggle active/inactive, and remove one or more qualifying visas or residence permits:
    - Valid US visa (e.g., B1/B2, F1, H1B, etc.)
    - Valid UK visa
    - Valid Schengen visa (Type C / Type D)
    - Valid Canadian visa
    - Valid Australian visa
    - EU residence permit (specifying issuing EU/EEA member state)
    - GCC residence permit (specifying issuing GCC state: AE, SA, QA, KW, BH, OM)
    - Other qualifying residence permits (e.g., US Permanent Resident Card / Green Card, UK ILR/BRP/eVisa, Canadian PR, Japanese/Korean long-term visa or PR, etc.)
  - **FR-1.4 Document-Specific Attributes:**
    - Issuing country or authority (e.g., `US`, `GB`, `SCHENGEN`, `DE`, `AE`)
    - Document type (`visa`, `residence_permit`, `permanent_resident_card`)
    - Sub-category / class where relevant (e.g., `tourist_business_c`, `long_stay_d`, `b1_b2`)
    - Validity start and expiration dates (used to exclude expired documents and check remaining-validity conditions, e.g., ≥ 6 months validity)
    - Entry allowance (`single`, `double`, `multiple`)
    - Usage state (`used` vs. `unused`—critical for rules like certain Schengen/US visa exemptions requiring prior entry into the issuing state)
    - Minimum validity / physical sticker vs. eVisa distinction where required by destination regulations

---

### FR-2: Interactive World Map
- **FR-2.1 Full-Screen Map Canvas:** Occupies ~100% of viewport width and height (`100vw × 100dvh`).
- **FR-2.2 Country Polygons & Dynamic Coloring:** Every country/territory polygon is colored strictly according to its evaluated `EligibilityCategory`:

| Eligibility Category | Visual Color | Semantic Meaning |
|---|---|---|
| `visa_free` | **Green** (`#16A34A` / accessible ramp) | Entry permitted without prior visa, eTA, or arrival fee-visa |
| `visa_on_arrival` | **Yellow / Amber** (`#EAB308`) | Visa issued at port of entry upon arrival |
| `evisa` | **Blue** (`#2563EB`) | Electronic visa must be obtained online prior to travel |
| `eta` | **Purple** (`#9333EA`) | Electronic Travel Authorization / pre-travel registration required |
| `visa_required` | **Red** (`#DC2626`) | Embassy/consulate visa required prior to departure (or no admission) |
| `unknown` | **Grey** (`#64748B`) | Unverified, conflicting, missing, or expired source data |

- **FR-2.3 Map Navigation:** Smooth zoom (scroll wheel, pinch, `+`/`-` buttons, reset view) and pan across desktop and touch devices.
- **FR-2.4 Hover & Tooltip:** Hovering over any country highlights its boundary/fill and displays a crisp tooltip with country name, flag, and short eligibility badge (e.g., `Japan — Visa-free (90 days)` or `Turkey — eVisa (Conditional: US Visa)`).
- **FR-2.5 Selection:** Clicking/tapping a country highlights it and opens the Country Details panel.
- **FR-2.6 Destination Country Search:** Floating search input allowing users to type a country name or ISO code, filter matches, and click to fly/zoom to the country and open its details.
- **FR-2.7 Legend & Category Counters:** Always-accessible compact legend showing the 6 color categories alongside live counts of destinations falling into each category for the active travel profile (clickable to filter/highlight or inspect).

---

### FR-3: Country Details Panel
When a destination country is clicked or searched:
- **FR-3.1 Header:** Country name, official ISO code, flag icon/emoji, and prominent Eligibility Category badge.
- **FR-3.2 Core Entry Parameters:**
  - Maximum permitted stay (e.g., `30 days`, `90 days within 180 days`, `Unknown`)
  - Permitted travel purpose (e.g., `Tourism / Business`, `Tourism only`, `Transit`)
  - **Eligibility Basis Classification:** Clearly labeled as:
    - `Passport-only`
    - `Residence-based`
    - `Additional-document-based`
    - `Combined` (passport + residence/document requirement)
    - `Conditional` (requires meeting specific document/travel prerequisites)
    - `Unknown / Unverified`
- **FR-3.3 Rule Attribution:** Plain-language explanation of *which* rule produced the result (and why any held document did or did not qualify—e.g., *"US visa exemption requires a multiple-entry visa; your profile lists a single-entry US visa"*).
- **FR-3.4 Conditions & Restrictions:** Bullet list of mandatory conditions (passport validity, return ticket, proof of funds, specific entry ports, prior-use requirement, minimum remaining visa validity).
- **FR-3.5 Required Documents:** Checklist of documents required at border or online application.
- **FR-3.6 Provenance & Verification Metadata:**
  - Official government immigration source name & clickable external URL (`rel="noopener noreferrer"`)
  - Last verified date (`YYYY-MM-DD`)
  - Effective date (if known)
  - Data confidence / verification status (`verified_official`, `verified_cross_checked`, `partially_verified`, `stale`, `conflicting`, `unverified`)
  - Explicit visual warnings when data is unverified, stale, or has conflicting sources.
- **FR-3.7 Legal Disclaimer:** Visible notice stating that information is for guidance only and border authorities make final entry decisions.

---

### FR-4: Edge Cases & Disputed / Special Territories
- Must explicitly differentiate sovereign states vs. special/overseas/autonomous territories (e.g., French Guiana vs. Metropolitan France, Svalbard vs. Mainland Norway, Hong Kong SAR, Macau SAR, Taiwan, Kosovo, Aruba/Curaçao vs. European Netherlands, British Overseas Territories) where visa policies diverge from the parent state.
- Users must be able to see when a territory has separate immigration rules.

---

## 2. Non-Functional Requirements

| Category | Requirement |
|---|---|
| **Performance** | Initial map render < 1.5s on standard broadband; profile recalculation < 50ms for ~200+ destinations; zero full-page reloads. |
| **Responsiveness** | Desktop (`≥ 1024px`): compact floating top-left/left profile panel + right slide-over detail drawer. Mobile (`< 768px`): collapsible bottom/top drawer controls and bottom-sheet country details. |
| **Accessibility** | WCAG 2.1 AA contrast; color-blind-safe semantic labels/icons paired with colors; keyboard navigation for search, dropdowns, and detail drawers. |
| **Privacy** | Zero mandatory user accounts; travel profile state stays client-side (URL/localStorage optional with explicit reset) unless a user explicitly saves preferences in future phases. |
| **Data Integrity** | Deterministic rule evaluation; strict schema validation; zero silent fallback to `visa_free`. |
| **Browser Support** | Modern Evergreen browsers supporting WebGL2 / WebGL1 (Chrome, Firefox, Safari, Edge on desktop & iOS/Android). |
