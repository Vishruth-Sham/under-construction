# Architecture

Under Construction separates evidence collection from public presentation.
Collectors may fail, portals may change and records may conflict without
destroying the last approved state.

## Core entities

- **Project** — the public outcome residents recognise.
- **Package** — a contract or work package beneath a project.
- **Observation** — one sourced field value with an effective date.
- **Source document** — retrieval metadata, hash, parser version and locator.
- **Geometry record** — versioned GeoJSON plus accuracy and boundary metadata.
- **Snapshot** — an immutable curated publication state.
- **Source monitor state** — last successful check, last hash and staleness.

## Read path

1. Group approved observations by project and package.
2. Resolve each field using source precedence and effective date.
3. Reconstruct the project state for the requested `asOf` time.
4. Aggregate packages only when no authoritative project total exists.
5. Calculate transparent budget, schedule and attention flags.
6. Export the same state to ledger, analytics and map consumers.

## Write path

1. A collector stores retrieval time, source locator and content hash.
2. A parser emits field-level candidate observations.
3. Stable government identifiers are matched before names or aliases.
4. Validation checks date, unit, scope and provenance.
5. Material changes and ambiguous matches enter review.
6. Approved observations append to the ledger; predecessors remain.

## Status derivation

The interface does not consume an opaque score. It derives explainable states:

- `OVERDUE`
- `DEADLINE_REVISED`
- `COST_INCREASED`
- `PROGRESS_STALE_90D`
- `SOURCE_CONFLICT`
- `MISSING_BASELINE`
- `MISSING_LOCATION`

## Failure behaviour

A source failure records the failed check and retains the last known approved
value. Empty responses cannot replace a populated ledger. Physical progress is
never reset merely because a portal failed to respond.

