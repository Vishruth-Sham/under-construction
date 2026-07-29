<!-- Hallmark · pre-emit critique: P5 H5 E5 S5 R5 V4 -->
<!-- Hallmark · macrostructure: Long Document · tone: austere editorial · anchor hue: civic purple -->

<div align="center">
  <img src="./site/public/favicon.svg" width="64" height="64" alt="">
  <h1>Under Construction</h1>
  <p><strong>Bengaluru infrastructure tracker</strong></p>
  <p>
    Budgets, deadlines, progress and locations for the public projects<br>
    changing the city—kept close to their original sources.
  </p>
  <p>
    <a href="https://under-construction-nine-omega.vercel.app"><strong>Open the live tracker →</strong></a>
    &nbsp;&nbsp;·&nbsp;&nbsp;
    <a href="docs/index.html">Read the field guide</a>
  </p>
</div>

---

Under Construction is an independent, unofficial view of Bengaluru’s public
works. It turns scattered government records into one map and one
plain-language project view for residents.

> **Public code. Private production data.**
>
> This repository contains the tracking engine, collectors, interface and data
> contracts. Production ledgers, portal responses, review queues, generated
> GeoJSON and hosting identifiers stay outside Git history.

## The model

| Dimension | What remains separate |
| --- | --- |
| Budget | Sanctioned cost, tender estimate, award value, expenditure and payments |
| Schedule | Original deadline, every revision and verified completion |
| Progress | Explicit physical-progress reports and dated milestones |
| Place | Official geometry and clearly labelled approximate placement |
| Evidence | Publisher, source URL, effective date and exact record locator |

**Government portals → candidate observations → identity matching → immutable
ledger → reviewed snapshot → resident interface**

Projects are the public-facing unit. Contracts and work packages live beneath
them, so a corridor split across several tenders is not counted as several city
projects.

## Ground rules

- No fixed project-count limit.
- No physical progress inferred from spending.
- No deadline inferred from tender duration without a real start date.
- No original budget or deadline erased by a later revision.
- No public project without a stable identity.
- No displayed value without a dated source locator.
- No failed source refresh replacing the ledger with an empty result.
- No approximate map placement presented as surveyed geometry.

## Repository

| Path | Responsibility |
| --- | --- |
| [`src/`](src/) | Ledger, reconciliation, validation, calculations and map export |
| [`scripts/`](scripts/) | BBMP, BMRCL and KRDCL collectors plus reviewed imports |
| [`test/`](test/) | Core invariants, parser fixtures and historical-state tests |
| [`site/app/`](site/app/) | Map, project list, dossier and analytics |
| [`docs/`](docs/) | Architecture, data contract and contribution guide |

[Architecture](docs/architecture.md) ·
[Data contract](docs/data-contract.md) ·
[Contributing](docs/contributing.md)

## Run locally

The core is dependency-free TypeScript and requires Node.js 24 or newer.

```sh
npm test
```

Collectors are invoked deliberately, one source at a time:

```sh
npm run collect:bbmp
npm run collect:krdcl
npm run collect:bmrcl
npm run import:live-projects
```

Collection never publishes automatically. Import is a separate reviewed action.

To run the interface, place locally generated files in `site/public/data/` as
described by the [data contract](docs/data-contract.md), then:

```sh
cd site
npm install
npm run dev
```

## Next

The next product layer is time:

- project and work-order start dates
- original and revised deadline history
- dated milestones and physical-progress updates
- verified completion dates
- a resident-friendly timeline in every project dossier

After that: broader agency coverage, stronger ward geometry and clearer change
reports between weekly snapshots.

## Status

This is public-interest software in active development. Figures may be
incomplete or outdated; verify important information with the owning agency.

Built by [Vishruth Shambhat](https://github.com/Vishruth-Sham) with Codex.
