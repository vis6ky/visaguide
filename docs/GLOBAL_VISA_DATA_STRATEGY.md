# Global Visa Data Strategy (Phase 0)

## 1. Executive Summary
This document establishes the data foundation and architectural strategy for the Global Visa Eligibility Map V2.5. The platform provides transparent, verifiable, and multi-layered visa eligibility for ordinary passport holders across 199 passport jurisdictions and 241 map destinations.

## 2. Core Architectural Principles
- **Separation of Concerns:** Eligibility calculation is strictly modularized into three independent layers (`PassportEligibilityEngine`, `ResidenceEligibilityEngine`, `ThirdCountryVisaEligibilityEngine`), combined via a deterministic final resolver.
- **Evidence-First Verification:** Every rule must be backed by traceable source provenance, classified into official government sources, intergovernmental bodies, or verified research datasets.
- **Zero-Cost Zero-Risk MVP:** Utilizing open-source datasets (such as `honru09/visa-requirements-dataset`) combined with curated Tier 1 government immigration authority checks without commercial or paid APIs.
- **Immutability of Baseline:** Residence or third-country visa benefits enhance or exempt rules but never overwrite or distort the underlying passport baseline.
