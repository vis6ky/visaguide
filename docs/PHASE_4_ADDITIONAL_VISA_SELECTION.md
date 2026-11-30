# Phase 4 — Additional Visa Selection & Eligibility

**Status:** Complete (Pending User Review)  
**Scope:** Compact searchable multi-select **"Other Valid Visas (Optional)"** dropdown (`TravelProfilePanel.tsx`, `src/lib/visas/selectableVisas.ts`), pure 3-layer eligibility engine (`src/engine/documents.ts`, `engine.ts`), live map/legend updates (`CategoryLegend.tsx` `+N via visas`), and 3-layer destination breakdown (`CountryDetailPanel.tsx`). Phase 5 remains unstarted.

---

## 1. User Experience (`Other Valid Visas (Optional)`)

- Located inside `TravelProfilePanel.tsx` directly below **Legal Residence**, matching the exact combobox dropdown styling of Citizenship and Legal Residence.
- **Single Compact Searchable Multi-Select Dropdown:**
  - Label: **Other Valid Visas (Optional)**
  - Placeholder: `"Select visas you currently hold..."`
  - No permanent list of checkboxes; options appear only when opened.
  - Clicking an unselected visa adds it; clicking an already-selected visa removes it.
  - Selected visa names display compactly inside the field (e.g., `United States visa`, `United States, Schengen`).
  - Includes **Clear all** button when one or more visas are selected, click-outside closing, and full keyboard navigation (`ArrowDown`, `ArrowUp`, `Enter`, `Escape`, `Tab`).
- **Extensible Supported Options (`src/lib/visas/selectableVisas.ts`):**
  - United States visa (`US`), United Kingdom visa (`GB`), Schengen visa (`EU`), Canadian visa (`CA`), Australian visa (`AU`), Japan visa (`JP`), Singapore visa (`SG`), South Korea visa (`KR`), New Zealand visa (`NZ`), Ireland visa (`IE`).
- **Zero-PII Policy:** No document uploads, no passport scans, no photographs, and no visa number inputs.

---

## 2. Deterministic 3-Layer Evaluation & Live Map Behavior

1. **Citizenship Passport Layer:** `evaluateDestination()` evaluates passport rules.
2. **Legal Residence Layer:** `evaluateResidenceEligibility()` evaluates verified residence permits.
3. **Other Valid Visas Layer:** `evaluateAdditionalDocuments()` evaluates each selected visa independently against `public/data/rules/documents/index.json`.
4. **Combined Resolution:** `combineCitizenshipResidenceAndDocuments()` resolves final eligibility deterministically without inventing exemptions and preserves Citizenship, Residence, Additional Visa Benefits (`Qualifying visa`), Final Eligibility, Required combination, conditions, stay limits, official source URLs, verification date, and verification confidence.
5. **Instant Recalculation:** Adding, removing, or clearing selected visas updates map polygons/microstates, `CategoryLegend` counts (`+{N} via visas`), and `CountryDetailPanel` immediately with no page reload.
