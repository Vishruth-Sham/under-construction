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
