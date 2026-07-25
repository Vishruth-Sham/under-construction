import assert from "node:assert/strict";
import test from "node:test";

import {
  aggregatePackages,
  calculateAttentionFlags,
  calculateBudgetStatus,
  calculateRecordStatus,
  calculateScheduleStatus,
  getProjectState,
} from "../src/index.ts";
import {
  data,
  observation,
  packageOne,
  packageTwo,
  project,
  source,
} from "./helpers.ts";

test("reconstructs the state known at a historical asOf date", () => {
  const original = observation({
    id: "deadline-original",
    field: "ORIGINAL_DEADLINE",
    value: "2025-06-30",
    unit: "DATE",
    effectiveAt: "2024-01-01T00:00:00.000Z",
    observedAt: "2024-01-02T00:00:00.000Z",
  });
  const revision = observation({
    id: "deadline-revision",
    field: "REVISED_DEADLINE",
    value: "2026-09-30",
    unit: "DATE",
    effectiveAt: "2025-05-01T00:00:00.000Z",
    observedAt: "2025-05-02T00:00:00.000Z",
  });
  const ledger = data({ observations: [original, revision] });

  const beforeRevision = getProjectState(
    project.id,
    "2025-01-01T00:00:00.000Z",
    ledger,
  );
  const afterRevision = getProjectState(
    project.id,
    "2026-01-01T00:00:00.000Z",
    ledger,
  );

  assert.equal(beforeRevision.fields.REVISED_DEADLINE, undefined);
  assert.equal(
    calculateScheduleStatus(beforeRevision).currentDeadline,
    "2025-06-30",
  );
  assert.equal(
    calculateScheduleStatus(afterRevision).currentDeadline,
    "2026-09-30",
  );
  assert.equal(calculateScheduleStatus(afterRevision).deadlineRevised, true);
});

test("derives coverage from evidence completeness instead of a project cap", () => {
  const watchlist = getProjectState(
    project.id,
    "2026-05-01T00:00:00.000Z",
    data({ observations: [], geometries: [] }),
  );
  const partial = getProjectState(
    project.id,
    "2026-05-01T00:00:00.000Z",
    data({
      observations: [
        observation({
          id: "partial-budget",
          field: "ORIGINAL_SANCTIONED_COST",
          value: 100,
          unit: "INR",
        }),
      ],
      geometries: [],
    }),
  );
  const tracked = getProjectState(
    project.id,
    "2026-05-01T00:00:00.000Z",
    data({
      observations: [
        observation({
          id: "tracked-budget",
          field: "ORIGINAL_SANCTIONED_COST",
          value: 100,
          unit: "INR",
        }),
        observation({
          id: "tracked-deadline",
          field: "ORIGINAL_DEADLINE",
          value: "2027-01-01",
          unit: "DATE",
        }),
        observation({
          id: "tracked-progress",
          field: "PHYSICAL_PROGRESS",
          value: 10,
          unit: "PERCENT",
          reportingMethod: "EXPLICIT_REPORTED",
        }),
      ],
    }),
  );

  assert.equal(calculateRecordStatus(watchlist), "WATCHLIST");
  assert.equal(calculateRecordStatus(partial), "PARTIAL");
  assert.equal(calculateRecordStatus(tracked), "TRACKED");
});

test("uses project totals ahead of package totals to avoid double counting", () => {
  const observations = [
    observation({
      id: "original-cost",
      field: "ORIGINAL_SANCTIONED_COST",
      value: 100,
      unit: "INR",
    }),
    observation({
      id: "current-cost",
      field: "CURRENT_SANCTIONED_COST",
      value: 120,
      unit: "INR",
    }),
    observation({
      id: "project-award",
      field: "AWARD_VALUE",
      value: 100,
      unit: "INR",
    }),
    observation({
      id: "package-award-1",
      packageId: packageOne.id,
      scope: "PACKAGE",
      field: "AWARD_VALUE",
      value: 60,
      unit: "INR",
    }),
    observation({
      id: "package-award-2",
      packageId: packageTwo.id,
      scope: "PACKAGE",
      field: "AWARD_VALUE",
      value: 40,
      unit: "INR",
    }),
    observation({
      id: "package-spend-1",
      packageId: packageOne.id,
      scope: "PACKAGE",
      field: "CUMULATIVE_EXPENDITURE",
      value: 20,
      unit: "INR",
    }),
    observation({
      id: "package-spend-2",
      packageId: packageTwo.id,
      scope: "PACKAGE",
      field: "CUMULATIVE_EXPENDITURE",
      value: 10,
      unit: "INR",
    }),
  ];
  const state = getProjectState(
    project.id,
    "2026-05-01T00:00:00.000Z",
    data({ observations }),
  );

  assert.deepEqual(aggregatePackages(state), {
    awardValue: 100,
    cumulativeExpenditure: 30,
    tenderEstimate: undefined,
  });
  assert.equal(calculateBudgetStatus(state).awardValue, 100);
  assert.equal(calculateBudgetStatus(state).cumulativeExpenditure, 30);
  assert.equal(calculateBudgetStatus(state).increasePercent, 20);
});

test("surfaces overdue, revised, increased, stale, and source-conflict flags", () => {
  const observations = [
    observation({
      id: "original-cost",
      field: "ORIGINAL_SANCTIONED_COST",
      value: 100,
      unit: "INR",
    }),
    observation({
      id: "current-cost-a",
      field: "CURRENT_SANCTIONED_COST",
      value: 120,
      unit: "INR",
    }),
    observation({
      id: "current-cost-conflict",
      field: "CURRENT_SANCTIONED_COST",
      value: 125,
      unit: "INR",
      sourceId: "official-second",
    }),
    observation({
      id: "deadline-original",
      field: "ORIGINAL_DEADLINE",
      value: "2024-12-31",
      unit: "DATE",
    }),
    observation({
      id: "deadline-revised",
      field: "REVISED_DEADLINE",
      value: "2025-12-31",
      unit: "DATE",
    }),
    observation({
      id: "progress",
      field: "PHYSICAL_PROGRESS",
      value: 75,
      unit: "PERCENT",
      reportingMethod: "EXPLICIT_REPORTED",
      observedAt: "2025-01-01T00:00:00.000Z",
      effectiveAt: "2025-01-01T00:00:00.000Z",
    }),
  ];
  const secondSource = {
    ...source,
    id: "official-second",
    contentHash: "b".repeat(64),
  };
  const state = getProjectState(
    project.id,
    "2026-05-01T00:00:00.000Z",
    data({ observations, sources: [source, secondSource] }),
  );

  assert.deepEqual(calculateAttentionFlags(state), [
    "OVERDUE",
    "DEADLINE_REVISED",
    "COST_INCREASED",
    "PROGRESS_STALE_90D",
    "SOURCE_CONFLICT",
  ]);
});

test("progress freshness uses the report date, not a later download date", () => {
  const progress = observation({
    id: "old-report-downloaded-today",
    field: "PHYSICAL_PROGRESS",
    value: 42,
    unit: "PERCENT",
    reportingMethod: "EXPLICIT_REPORTED",
    effectiveAt: "2026-01-30T00:00:00.000Z",
    observedAt: "2026-05-01T00:00:00.000Z",
  });
  const state = getProjectState(
    project.id,
    "2026-05-01T00:00:00.000Z",
    data({ observations: [progress] }),
  );

  assert.equal(
    calculateAttentionFlags(state).includes("PROGRESS_STALE_90D"),
    true,
  );
});
