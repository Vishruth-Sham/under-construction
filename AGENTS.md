# Agent guide

Read this file before changing or running Under Construction.

## Mission

Under Construction is an independent Bengaluru public-project tracker. It keeps
budgets, schedules, explicit physical progress, geography and source evidence
separate. Prefer an incomplete but traceable record over a confident guess.

## Repository boundary

This public repository contains code, tests, synthetic fixtures and data
contracts. It must not contain production ledgers or generated map exports.

Never commit:

- portal response bodies;
- populated ledgers or GeoJSON exports;
- review queues, unmatched candidates or reviewer notes;
- personal information found in bills or payment records;
- credentials, cookies, sessions, environment files or hosting identifiers.

Before every commit, run `git status --short`. If any generated data appears,
stop and correct the ignore boundary before continuing.

## Requirements

- Node.js 24 or newer for the root tracking engine.
- Node.js 22.13 or newer for the website.
- Python collector dependencies only when running Python-based collectors:

```sh
python3 -m pip install -r requirements-collectors.txt
```

## Validate the current state

Run the core suite from the repository root:

```sh
npm test
```

Run the complete website checks separately:

```sh
cd site
npm install
npm run lint
npm test
```

`site/public/data/` is intentionally absent from the public repository.
Data-dependent website checks require a locally generated, reviewed snapshot.

## Collect live projects

Collectors are manually invoked and must be reviewed one source at a time:

```sh
npm run collect:bbmp
npm run collect:krdcl
npm run collect:bmrcl
```

Collector output goes under `data/collected/live/`. A successful HTTP response
is not sufficient approval. Before importing, confirm:

1. the source returned a non-empty, plausible result;
2. the schema still matches the parser;
3. every project has a stable government identity;
4. records describe physical public works, not services or supplies;
5. ambiguous matches remain in review;
6. existing project counts do not collapse unexpectedly.

If a source fails, changes schema or unexpectedly returns no records, preserve
the last approved ledger and report the failure. Never replace existing state
with an empty result.

## Import reviewed observations

Only after collector review:

```sh
npm run import:live-projects
```

The import reads successful collector outputs, updates `data/ledger.json` and
writes its review report under `data/review/`. Inspect that report before any
publication step.

Repeat the import against the same inputs to verify idempotency: it must not
create duplicate projects, packages, observations or geometries.

## Geometry and map export

Map placement priority is:

1. portal coordinates;
2. exact ward polygon;
3. exact locality lookup;
4. no geometry.

Ward and locality placements are approximate. Never fabricate an exact pin,
route or boundary.

Import a reviewed geometry dataset explicitly:

```sh
npm run import:geometry -- \
  --ledger data/ledger.json \
  --input path/to/reviewed-geometry.json \
  --output data/ledger.json \
  --approve-tier-1
```

Export map-ready state:

```sh
npm run export:map
```

The default output is `data/map/projects.geojson` plus
`data/map/non-geometric.json`. These are generated artifacts and stay outside
Git history.

## Data invariants

- A project is the resident-facing outcome; packages are contracts beneath it.
- Match by stable government identifiers before aliases or normalized names.
- Keep sanctioned cost, tender estimate, award value, expenditure and payments
  as separate observations.
- Keep original and revised deadlines as separate immutable observations.
- Do not derive physical progress from expenditure, bills or tender state.
- Do not convert tender duration into a deadline without an award or work-order
  start date.
- Every accepted value needs a source, effective date and exact locator.
- Lower-tier reports may remain provisional but cannot silently override a
  stronger official source.
- Conflicting evidence remains preserved and produces an explicit conflict.
- Historical `asOf` reconstruction must remain deterministic.

## Collector changes

When modifying a collector:

1. retain URL, retrieval time, content hash and parser version;
2. preserve the agency record locator;
3. partition or paginate queries so portal limits cannot truncate coverage;
4. add fixtures for valid, missing, malformed and changed-schema responses;
5. test duplicate discovery and repeat-run idempotency;
6. test that failed or empty responses retain previous state.

Physical works may include construction, improvement, resurfacing, restoration,
widening, roads, drains, bridges, lakes, parks, hospitals, footpaths and
junctions. Exclude manpower, insurance, office supplies, vehicle hire,
software, consultancy-only and other non-physical procurement. Ambiguous
classification belongs in review.

## Interface changes

The website is under `site/app/`. Preserve:

- resident-first language;
- the project-type filter shared by map and analytics;
- category-coloured map dots that expand only when selected;
- explicit “Not reported” states;
- conditional revised-deadline styling;
- progress derived from the selected project’s live observation;
- the independent, unofficial disclaimer;
- a usable project list when WebGL or map tiles fail.

Do not add project-count caps, opaque health scores or fabricated precision.

## Publication

Collection, import and publication are separate actions. Do not publish merely
because collection succeeded.

Publish only when explicitly requested and only after:

1. core tests pass;
2. website lint and tests pass;
3. duplicate and idempotency checks pass;
4. source failures and review items are understood;
5. the public export contains no private data;
6. the production map and project list are verified after deployment.

Never commit the production dataset as part of a deployment.
