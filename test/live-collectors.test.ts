import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyPhysicalWork,
  parseBbmpPortalResponse,
  parseBbmpRows,
  parseBmrclPhases,
  parseBmrclUpcomingHtml,
  parseKrdclProjectTable,
  partitionDateRange,
} from "../src/index.ts";

const details =
  "<b>101-25-000001</b><br>ರಿಂದ : 01-Apr-2024 ವರೆಗು : 10-Jul-2026" +
  "<br>ವಾರ್ಡ್ : 101 <br>ವಿಭಾಗ : Executive Engineer East Division<br>ಬಜೆಟ್ : Roads";

test("BBMP groups repeated bills under one stable job-number project", () => {
  const result = parseBbmpRows([
    {
      wcname: "101-25-000001",
      wbid: "7001",
      nameofwork: "Improvements to roads and drains in Ward 101",
      amount: "1000.00",
      jobcode: details,
      brdetails: "Bill / 01-Jul-2026",
    },
    {
      wcname: "101-25-000001",
      wbid: "7002",
      nameofwork: "Improvements to roads and drains in Ward 101",
      amount: "2000.00",
      jobcode: details,
      brdetails: "Bill / 10-Jul-2026",
    },
  ]);

  assert.equal(result.projects.length, 1);
  assert.equal(result.projects[0].externalIds[0].value, "101-25-000001");
  assert.equal(result.projects[0].bills?.length, 2);
  assert.equal(result.projects[0].kind, "LOCAL_CIVIC_WORK");
  assert.equal(result.projects[0].category, "DRAINAGE");
});

test("physical work is included while services and supplies are excluded", () => {
  assert.equal(classifyPhysicalWork("Construction of a footpath").decision, "INCLUDE");
  assert.equal(
    classifyPhysicalWork("Consultancy services for DPR for a road").decision,
    "EXCLUDE",
  );
  assert.equal(
    classifyPhysicalWork("Supply of office stationery").decision,
    "EXCLUDE",
  );
});

test("cutoff excludes old unknown-status works but unfinished works remain", () => {
  const oldDetails = details.replaceAll("2026", "2023");
  const rows = [
    {
      wcname: "101-23-000001",
      wbid: "1",
      nameofwork: "Construction of road",
      amount: "1",
      jobcode: oldDetails.replace("101-25-000001", "101-23-000001"),
      brdetails: "Bill / 10-Jul-2023",
    },
    {
      wcname: "102-23-000001",
      wbid: "2",
      nameofwork: "Construction of bridge",
      amount: "1",
      remarks: "Ongoing",
      jobcode: oldDetails.replace("101-25-000001", "102-23-000001"),
      brdetails: "Bill / 10-Jul-2023",
    },
  ];
  const result = parseBbmpRows(rows);
  assert.deepEqual(
    result.projects.map((project) => project.externalIds[0].value),
    ["102-23-000001"],
  );
});

test("BBMP HTML fallback parses rows and detects pagination", () => {
  const html = `<table><tr><td>1</td><td>101-25-000001</td><td>Road construction</td><td>2,000</td><td>7001</td></tr></table>
    <a data-page="2">Next</a>`;
  const parsed = parseBbmpPortalResponse(html);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].wbid, "7001");
  assert.equal(parsed.nextPage, 2);
});

test("BBMP query dates are partitioned by financial year", () => {
  assert.deepEqual(partitionDateRange("2024-04-01", "2026-07-26"), [
    ["2024-04-01", "2025-03-31"],
    ["2025-04-01", "2026-03-31"],
    ["2026-04-01", "2026-07-26"],
  ]);
});

test("BMRCL current and upcoming tables retain phase, length and stations", () => {
  const current = parseBmrclPhases(
    [
      {
        eng_phase_name: "Phase 2A",
        complete_detail: "Central Silk Board to K R Puram",
        lengthTotal: 19.75,
        noTotal: 13,
      },
    ],
    "CURRENT",
    "2026-07-26T00:00:00.000Z",
  );
  assert.equal(current.projects[0].category, "METRO");
  assert.match(current.projects[0].milestones?.join(" ") ?? "", /19.75 km/);

  const upcoming = parseBmrclUpcomingHtml(
    `<table><tr><th>No</th><th>Phase</th><th>From</th><th>To</th><th>UG</th><th>Elevated</th><th>Total</th><th>UG stations</th><th>Elevated stations</th><th>Total stations</th></tr>
    <tr><th></th><th></th><th></th><th></th><th></th><th></th><th></th><th></th><th></th><th></th></tr>
    <tr><td>1</td><td>Phase 3A</td><td>Sarjapur</td><td>Hebbal</td><td>14.45</td><td>22.14</td><td>36.59</td><td>11</td><td>17</td><td>28</td></tr></table>`,
    "2026-07-26T00:00:00.000Z",
  );
  assert.equal(upcoming.projects.length, 1);
  assert.equal(upcoming.projects[0].externalIds[0].value, "PHASE-3A");
});

test("KRDCL structured tables retain package, length, cost and remarks", () => {
  const result = parseKrdclProjectTable(
    `<table><tr><th>Package</th><th>Work name</th><th>Length</th><th>Cost (Cr)</th><th>Remarks</th></tr>
    <tr><td>PKG-1</td><td>Widening of Bengaluru road</td><td>12.5 km</td><td>450</td><td>In progress</td></tr></table>`,
    "2026-07-26T00:00:00.000Z",
  );
  assert.equal(result.projects.length, 1);
  assert.equal(result.projects[0].currentCostInr, 4_500_000_000);
  assert.equal(result.projects[0].externalIds[0].value, "PKG-1");
});
