# Contributing

Changes should make the tracker easier to verify, not merely easier to fill.

## Before changing a collector

1. Identify the owning agency and stable record identifier.
2. Confirm the portal exposes a physical public work rather than a service,
   supply, consultancy or manpower contract.
3. Preserve the record URL, retrieval time and exact locator.
4. Add a fixture for missing, malformed and changed schema values.
5. Verify an empty response cannot erase prior state.

## Before changing calculations

- Keep sanctioned cost, tender estimate, award value, expenditure and payments
  separate.
- Keep original and revised deadlines separate.
- Do not infer physical progress from a financial field.
- Make new attention states explicit and testable.
- Include an historical `asOf` test when resolution changes.

## Before changing map placement

Use this order:

1. portal coordinates;
2. exact ward polygon;
3. exact locality lookup;
4. no geometry.

Ward and locality placements are approximate. Never fabricate an exact pin.

## Local checks

```sh
npm test
cd site
npm run build
npm run lint
```

The public repository does not include production site data, so website
data-dependent checks require locally generated fixtures.

## Commit boundary

Run `git status --short` before every commit. If a generated ledger, map export,
raw response or review report appears, stop and update the ignore rules before
continuing.

