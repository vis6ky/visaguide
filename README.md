# VisaGuide 🌍

### Explore global travel eligibility through an interactive visa map.

VisaGuide is an interactive global visa-eligibility platform designed to help travellers understand the entry requirements that may apply to their journey. Select a passport nationality, add a country of legal residence where relevant, and explore destination requirements through a colour-coded world map.

> **Important:** VisaGuide is an informational research tool, not an immigration authority or a substitute for official travel advice. Entry rules can change without notice. Always confirm requirements with the destination country's government or official immigration authority before booking or travelling.

---

## Contents

- [Overview](#overview)
- [Key features](#key-features)
- [Eligibility categories](#eligibility-categories)
- [How eligibility is evaluated](#how-eligibility-is-evaluated)
- [Technology](#technology)
- [Getting started](#getting-started)
- [Project configuration](#project-configuration)
- [Data quality and verification](#data-quality-and-verification)
- [Responsible use](#responsible-use)
- [Development](#development)
- [Contributing](#contributing)
- [License](#license)

## Overview

Visa requirements are often spread across government websites, embassy pages, and immigration portals. VisaGuide aims to make this information easier to explore by presenting destination eligibility visually and making important conditions more understandable.

The platform is designed around three important inputs:

1. **Passport nationality** — the nationality of the ordinary passport being used.
2. **Country of residence** — the traveller's legal country of residence, where residence-based exemptions or conditions apply.
3. **Other valid visa** — an optional third-country visa that may provide additional entry benefits in certain destinations, subject to the destination's rules.

The map communicates the current eligibility assessment for each destination. Where a rule is not sufficiently verified, the platform should communicate that uncertainty rather than present an unsupported result as confirmed.

## Key features

- **Interactive world map:** Explore destination eligibility on a full-screen map.
- **Passport-based eligibility:** Evaluate travel rules using the selected passport nationality.
- **Residence-based rules:** Account for qualifying residence permits and exemptions where applicable.
- **Third-country visa benefits:** Check whether holding another valid visa may affect entry eligibility.
- **Progressive condition checks:** Request additional information only when a destination's rules require it.
- **Visual status legend:** Distinguish visa-free, visa-on-arrival, eVisa, eTA, visa-held, additional-information, visa-required, and unknown results.
- **Official-source verification:** Separate verified rules from incomplete or uncertain information.
- **Data monitoring:** Support ongoing review and maintenance of visa information.

## Eligibility categories

The map uses distinct categories to communicate the eligibility assessment.

| Category | Meaning |
|---|---|
| 🟢 Visa-free | No visa is generally required for the assessed trip, subject to applicable conditions. |
| 🟡 Visa on arrival | A visa may be obtained at an eligible arrival point, subject to the destination's rules. |
| 🔵 eVisa | An electronic visa must be obtained before travel. |
| 🟣 eTA | Electronic travel authorization is required before departure. |
| 🟠 Visa held | A qualifying third-country visa or document may provide an entry benefit. |
| 🟤 More information | Additional traveller details are needed before eligibility can be determined. |
| 🔴 Visa required | A visa is generally required before travel. |
| ⚪ Unknown | Available information is insufficient to provide a reliable assessment. |

The colour legend is a visual guide, not a guarantee of admission. Individual conditions, permitted stay, purpose of travel, entry points, and document validity may affect the result.

## How eligibility is evaluated

VisaGuide is designed to evaluate eligibility in layers:

1. **Passport layer:** Assess the destination's rules for the selected passport nationality.
2. **Residence layer:** Apply relevant residence-based exemptions or conditions when the traveller selects a country of legal residence.
3. **Other-visa layer:** Where supported, assess benefits associated with a qualifying third-country visa.
4. **Condition checks:** Identify missing information that materially affects the rule, such as permit type, validity, or other destination-specific requirements.
5. **Final status:** Display a category only when the available rule and supplied conditions support that assessment. Otherwise, show that more information or verification is required.

A benefit available to holders of a particular visa is not automatically available to every traveller holding that visa. Validity, number of entries, previous use, residence status, passport validity, and other restrictions may apply.

## Technology

The project uses a modern web mapping and TypeScript-based architecture.

| Area | Technology |
|---|---|
| Interactive mapping | MapLibre GL JS |
| Application language | TypeScript |
| Build tooling | Vite |
| Data validation | Zod |
| Testing | Vitest |
| Geographic data | Natural Earth country boundaries and map features |

The application is designed to keep eligibility evaluation separate from map presentation, making the rules easier to validate and test independently of the user interface.

## Getting started

### Prerequisites

- Node.js (use a currently supported LTS release)
- npm
- Git

### Installation

Clone the repository:

```bash
git clone https://github.com/vis6ky/visaguide.git
cd visaguide
```

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Vite will print the local development URL in the terminal.

### Production build

```bash
npm run build
```

### Preview the production build

```bash
npm run preview
```

### Run tests

If the repository's package scripts include the test command:

```bash
npm run test
```

> The commands above assume the standard Vite/npm workflow. Check `package.json` for the exact scripts configured in the current repository.

## Project configuration

Some deployments may require environment variables for data services, monitoring, or administrative operations.

- Keep private credentials and secrets out of source control.
- Use the environment variable names documented by the project and its deployment environment.
- Do not place privileged secrets in client-side variables exposed to the browser.
- Keep local environment files out of Git; commit a sanitized example file when the project provides one.

No secret values should be added to this README.

## Data quality and verification

Visa information is dynamic and jurisdiction-specific. A responsible eligibility platform must distinguish between verified information and information that still needs review.

VisaGuide is intended to:

- Prefer primary government and official immigration sources.
- Record the source and verification status of eligibility rules.
- Distinguish verified rules from partially verified or unknown records.
- Avoid treating missing data as visa-required or visa-free.
- Reassess rules when official requirements change.
- Make additional conditions visible instead of silently assuming they are satisfied.

**A grey or unknown destination does not necessarily mean that a visa is required.** It means the platform does not currently have enough verified information to make a reliable classification.

Automated monitoring can help identify changes, but automated detection alone does not establish that a rule is authoritative or correctly interpreted. Important changes should be checked against the relevant official source.

## Responsible use

Before travelling, users should independently confirm:

- Passport validity and remaining validity requirements.
- Visa or electronic authorization requirements.
- Residence permit validity and eligibility conditions.
- Whether a third-country visa must be valid, unused, multiple-entry, or previously used.
- Permitted duration of stay and purpose of visit.
- Transit requirements and permitted ports of entry.
- Airline document checks and any additional arrival requirements.

VisaGuide does not issue visas, provide immigration decisions, or guarantee boarding or admission into any country. Final decisions rest with the relevant government authorities and carriers.

## Development

Contributions, bug reports, and suggestions are welcome.

When reporting an eligibility-data issue, please include:

- Passport nationality.
- Destination country.
- Residence country, if relevant.
- Third-country visa details, if relevant (do not share passport numbers or other sensitive personal data).
- The official government or immigration source supporting the correction.
- The date the source was checked.

For code contributions:

1. Fork the repository.
2. Create a focused feature or fix branch.
3. Make the change and add or update tests where appropriate.
4. Run the project's checks.
5. Open a pull request describing the change and its impact.

Please do not submit private traveller documents, passport numbers, visa numbers, or other sensitive personal information in issues or pull requests.

## License

Copyright © 2026 VisaGuide. All rights reserved.

VisaGuide is proprietary software. No permission is granted to copy, modify, distribute, sublicense, or commercially exploit this software without prior written permission from the copyright holder.

Viewing this repository does not grant any rights to reuse its source code or assets.

For licensing, commercial use, partnerships, or other permissions, please contact the repository owner.

Third-party libraries, dependencies, datasets, and map resources remain subject to their respective licenses and terms.
