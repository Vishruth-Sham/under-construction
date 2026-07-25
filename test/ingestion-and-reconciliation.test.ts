import assert from "node:assert/strict";
import test from "node:test";

import {
  BbmpWorksBillAdapter,
  EprocurementAdapter,
  MospiInfrastructureAdapter,
  matchPackage,
  matchProject,
  prepareIngestion,
  reconcileCandidates,
} from "../src/index.ts";
import {
  data,
  observation,
  packageOne,
  project,
  source,
  sourceTierThree,
} from "./helpers.ts";

test("matches projects and packages by stable external identifiers", () => {
  assert.equal(
    matchProject(
      {
        name: "A differently formatted title",
        agency: "BMRCL",
        externalIds: [{ system: "mospi_project_code", value: "702635" }],
      },
      [project],
    ).kind,
    "EXACT_EXTERNAL_ID",
  );
  assert.equal(
    matchPackage(
      {
        name: "Different package title",
        externalIds: [{ system: "etender_id", value: "tender-1" }],
      },
      project.id,
      [packageOne],
    ).kind,
    "EXACT_EXTERNAL_ID",
  );
});

test("does not silently auto-merge a merely similar project name", () => {
  const result = matchProject(
    {
      name: "Bangalore Metro Rail Phase 2 Project",
      agency: "BMRCL",
    },
    [project],
  );
  assert.equal(result.kind, "POSSIBLE_NAME");
  assert.equal(result.project?.id, project.id);
});

test("extracts MoSPI fields and stages them for human review", () => {
  const adapter = new MospiInfrastructureAdapter();
  const result = prepareIngestion(
    adapter,
    [
      {
        projectCode: "702635",
        projectName: "Bangalore Metro Rail Project Phase 2",
        agency: "BMRCL",
        asOf: "2026-03-31T00:00:00.000Z",
        originalCostCrore: "26405.14",
        revisedCostCrore: 30695.1,
        expenditureCrore: 29782.97,
        physicalProgressPercent: 95.4,
        originalCompletion: "2021-03-31",
        revisedCompletion: "2026-09-30",
        locator: "project code 702635, page 82",
      },
    ],
    source,
    data(),
  );

  assert.equal(result.extracted.length, 6);
  assert.equal(result.candidates.length, 6);
  assert.equal(result.unmatchedProjects.length, 0);
  assert.equal(result.reconciliation.review.length, 6);
  assert.equal(
    result.candidates.find((item) => item.field === "PHYSICAL_PROGRESS")
      ?.reportingMethod,
    "EXPLICIT_REPORTED",
  );
  assert.equal(
    result.candidates.find((item) => item.field === "ORIGINAL_SANCTIONED_COST")
      ?.value,
    264_051_400_000,
  );
});

test("keeps eProcurement work periods separate from deadlines", () => {
  const adapter = new EprocurementAdapter();
  const extracted = adapter.extract(
    [
      {
        projectName: project.name,
        packageTitle: packageOne.name,
        agency: "BMRCL",
        tenderId: "TENDER-1",
        asOf: "2026-03-01T00:00:00.000Z",
        estimatedTenderValueInr: "₹58,990,000",
        workPeriodDays: 274,
        locator: "tender TENDER-1",
      },
    ],
    { ...source, parserVersion: adapter.parserVersion },
  );

  assert.deepEqual(
    extracted.map((item) => item.field),
    ["TENDER_ESTIMATE", "TENDER_WORK_DURATION_DAYS"],
  );
  assert.equal(
    extracted.some(
      (item) =>
        item.field === "ORIGINAL_DEADLINE" || item.field === "REVISED_DEADLINE",
    ),
    false,
  );
});

test("BBMP bills create payments, not physical-progress observations", () => {
  const extracted = new BbmpWorksBillAdapter().extract(
    [
      {
        wbid: 42,
        jobcode: "BBMP-42",
        nameofwork: "Road improvement work",
        amount: "1,250,000",
        billDate: "2026-03-01T00:00:00.000Z",
        remarks: "Third and final bill",
      },
    ],
    source,
  );
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0].field, "PAYMENT");
  assert.equal(extracted[0].value, 1_250_000);
});

test("reconciliation separates duplicates, unchanged reports, and lower-tier changes", () => {
  const approved = observation({
    id: "approved-progress",
    field: "PHYSICAL_PROGRESS",
    value: 75,
    unit: "PERCENT",
    reportingMethod: "EXPLICIT_REPORTED",
  });
  const duplicate = { ...approved, id: "duplicate", reviewStatus: "PENDING" } as const;
  const unchanged = observation({
    ...approved,
    id: "unchanged",
    sourceId: sourceTierThree.id,
    sourceTier: 3,
    observedAt: sourceTierThree.retrievedAt,
    effectiveAt: "2026-04-01T00:00:00.000Z",
    reviewStatus: "PENDING",
  });
  const lowerTierChange = {
    ...unchanged,
    id: "lower-tier-change",
    value: 80,
  } as const;

  const result = reconcileCandidates(
    [duplicate, unchanged, lowerTierChange],
    [approved],
    data(),
  );
  assert.equal(result.duplicates.length, 1);
  assert.equal(result.unchanged.length, 1);
  assert.equal(result.review[0].reason, "LOWER_TIER_REPORT");
});

