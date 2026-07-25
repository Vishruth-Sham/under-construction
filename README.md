# Under Construction

_Bengaluru infrastructure tracker_

Under Construction is an evidence-led ledger and map interface for Bengaluru’s
public works. It keeps budgets, deadlines, reported physical progress and map
placement separate—then preserves the dated source behind every value.

[Open the live Bengaluru tracker](https://under-construction-nine-omega.vercel.app)

> **Data boundary**
>
> This repository contains the tracking engine, collectors, website source and
> synthetic contracts only. Production ledgers, portal responses, review
> queues, generated GeoJSON and hosting identifiers are intentionally excluded
> from Git history.

[Read the field guide](docs/index.html) ·
[Architecture](docs/architecture.md) ·
[Data contract](docs/data-contract.md) ·
[Contributing](docs/contributing.md)

## The rule beneath the interface

The tracker does not guess physical progress from spending. It does not turn a
tender duration into a deadline without a start date. It does not overwrite an
original sanction or deadline when an agency publishes a revision. When a
source disappears, the last known value remains visible and becomes stale.

That makes the code less dramatic and the history more useful.

## System shape

```mermaid
flowchart LR
  A[Government portals] --> B[One-off collectors]
  B --> C[Candidate observations]
  C --> D{Stable identity?}
  D -- No --> E[Human review]
  D -- Yes --> F[Immutable ledger]
  E --> F
  F --> G[Historical project state]
  F --> H[Map-ready GeoJSON]
  G --> I[Resident interface]
  H --> I
```

Projects are the public-facing unit. Contracts and work packages live beneath
them, preventing a corridor split across several tenders from being counted as
several city projects.

## Repository map

| Path | Responsibility |
| --- | --- |
| `src/` | Ledger, reconciliation, validation, calculations and map export |
| `scripts/` | BBMP, BMRCL and KRDCL collectors plus reviewed import commands |
| `test/` | Core invariants, source fixtures and historical-state tests |
| `site/app/` | Map, project list, dossier panel and analytics view |
| `site/scripts/` | Map worker preparation and approximate marker generation |
| `docs/` | Public architecture, evidence and contribution guide |

## Run the core

The core is dependency-free TypeScript and requires Node.js 24 or newer.

```sh
npm test
```

Collector dependencies are separate:

```sh
python3 -m pip install -r requirements-collectors.txt
```

Run only the collector you intend to review:

```sh
npm run collect:bbmp
npm run collect:krdcl
npm run collect:bmrcl
```

Collection does not publish. Import remains an explicit review action:

```sh
npm run import:live-projects
```

## Run the interface

The production dataset is not included. Place locally generated files at:

```text
site/public/data/
├── ledger.json
├── projects.geojson
├── estimated-projects.geojson
└── portal-projects.geojson
```

Then:

```sh
cd site
npm install
npm run dev
```

The expected file shapes are documented in
[`docs/data-contract.md`](docs/data-contract.md). Do not commit locally generated
data; the repository ignore rules block the directory by default.

## Core invariants

- No fixed project-count limit.
- Stable project identity before public import.
- One project may contain many packages or contracts.
- Original and revised costs remain separate observations.
- Original and revised deadlines remain separate observations.
- Physical progress requires explicit reported evidence.
- Every public value retains a source locator and effective date.
- Failed sources never replace the ledger with an empty result.
- Approximate map placement is labelled as approximate.

## Publication boundary

This is the public source repository. It contains no production dataset and no
licence grant yet. The public Vercel deployment receives a reviewed data export
separately; generated ledger and geometry files remain outside Git history.
