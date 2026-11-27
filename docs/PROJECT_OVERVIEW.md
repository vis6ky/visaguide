# Global Visa Eligibility Map — Project Overview

## 1. Executive Summary

**Global Visa Eligibility Map** is a standalone, map-first geospatial intelligence application that enables travelers, researchers, and immigration analysts to determine which countries and territories they can enter—and under what exact legal conditions—based on their complete travel document profile:

1. **Citizenship / Passport Country** (required)
2. **Country of Legal Residence** (optional)
3. **Additional Valid Visas & Residence Permits** (optional, attribute-aware)

Unlike generic "passport index" maps that reduce global mobility to a single bilateral passport-to-destination lookup, Global Visa Eligibility Map models **compound, conditional, and document-derived entry exemptions** (such as third-country visa exemptions, residence-permit exemptions, entry-count constraints, and prior-use conditions) through a deterministic, source-traceable eligibility engine.

---

## 2. Product Boundaries (What This System Is and Is Not)

### What It Is
- **Map-First Visualization Tool:** An interactive world map occupying ~90–100% of the viewport, dynamically coloring country polygons according to deterministic visa eligibility categories.
- **Deterministic Rules & Evidence Explorer:** Every displayed eligibility outcome traces back to explicit rules, conditions, official government immigration sources, verification timestamps, and confidence levels.
- **Profile-Driven Instant Recalculation:** Updating citizenship, legal residence, or held visas immediately recalculates eligibility across all destinations and re-colors the map without page reloads.

### What It Is Not
- **Not a Travel Booking Platform:** No flight/hotel search, pricing, checkout, or OTA booking widgets.
- **Not a Travel Blog or Itinerary Planner:** No destination guides, photo galleries, or trip builders.
- **Not a Legal Advice Engine:** Provides informational guidance only; final admission is always determined by destination border and immigration authorities.
- **Not a Guesswork Aggregator:** Missing, outdated, or conflicting data is explicitly surfaced as **Unknown / Unverified** or flagged with warnings—never silently coerced into "Visa-free".

---

## 3. Core Problem Statement

Most online visa checkers suffer from four critical flaws:

1. **Passport-Only Blindness:** They ignore that millions of travelers live abroad or hold major multi-entry visas (e.g., US, UK, Schengen, Canadian, Australian) or residence permits (e.g., EU, GCC) that unlock conditional exemptions or alternative eVisa/VoA pathways in third countries—while *never* assuming such exemptions apply universally.
2. **Optimistic Ambiguity:** Aggregators frequently pick the "most favorable" rule when sources conflict or default missing entries to unverified labels, exposing travelers to denied boarding or deportation.
3. **Lack of Attribute Evaluation:** A third-country visa exemption often depends on whether the visa is **multiple-entry**, **currently valid** (sometimes with minimum remaining validity), or **previously used** to enter the issuing jurisdiction. Static matrices cannot evaluate these conditions.
4. **Opaque Provenance:** Travelers cannot tell whether a rule came from an official Ministry of Foreign Affairs / Immigration portal or a stale crowdsourced wiki.

---

## 4. Target Audience

- **Global Travelers & Expatriates:** Individuals holding passports with complex visa requirements alongside legal residence permits or multi-entry visas who want an immediate, accurate map of accessible destinations.
- **Relocation & Mobility Analysts:** Researchers examining how dual documents or residency permits alter mobility footprints.
- **Compliance-Conscious Users:** Travelers who need direct links to official government immigration portals and clear visibility into verification dates and rule conditions.

---

## 5. High-Level Success Criteria

| Dimension | Target |
|---|---|
| **Viewport Dominance** | World map occupies the full viewport with compact floating controls and a slide-over country detail drawer. |
| **Color Determinism** | Strict 6-state color encoding: Visa-free (Green), Visa on arrival (Yellow), eVisa (Blue), eTA (Purple), Visa required (Red), Unknown/Unverified (Grey). |
| **Rule Provenance** | 100% of non-unknown rules linked to traceable source metadata, last-checked date, and confidence tier. |
| **Interactive Speed** | Sub-50ms eligibility re-evaluation and GPU-accelerated map recoloring on profile changes; smooth 60fps pan/zoom on desktop and mobile. |
| **Safety & Honesty** | Zero fabricated rules; expired/unmet document conditions automatically excluded; explicit informational disclaimer always visible. |

---

## 6. Phased Delivery Strategy

The project is architected for strict incremental delivery across 7 phases (Phase 0 through Phase 6), ensuring the geospatial layer, deterministic rules engine, data provenance pipeline, and UI remain decoupled and independently verifiable. See `IMPLEMENTATION_ROADMAP.md` for phase gates and exit criteria.
