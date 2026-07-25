import assert from "node:assert/strict";
import test from "node:test";

import {
  buildMapExport,
  calculateAttentionFlags,
  contentHash,
  createSnapshot,
  createSourceMonitor,
  diffSnapshots,
  getProjectState,
  getDueSources,
  initializeSourceMonitors,
  SOURCE_CATALOG,
  updateSourceMonitor,
  verifySnapshotChecksum,
} from "../src/index.ts";
import {
  data,
  geometry,
  observation,
  packageOne,
  project,
  source,
} from "./helpers.ts";

test("source monitoring detects changes and preserves last good state on failure", () => {
  const initial = createSourceMonitor("mospi", 31);
  const first = updateSourceMonitor(initial, {
    checkedAt: "2026-04-01T00:00:00.000Z",
    success: true,
    contentHash: contentHash("version one"),
  });
  const unchanged = updateSourceMonitor(first, {
    checkedAt: "2026-05-01T00:00:00.000Z",
    success: true,
    contentHash: contentHash("version one"),
  });
  const failed = updateSourceMonitor(unchanged, {
    checkedAt: "2026-06-01T00:00:00.000Z",
    success: false,
    error: "HTTP 503",
  });

  assert.equal(unchanged.lastChangedAt, first.lastChangedAt);
  assert.equal(failed.lastContentHash, first.lastContentHash);
  assert.equal(failed.lastSuccessAt, unchanged.lastSuccessAt);
  assert.equal(failed.health, "STALE");
});

test("schedules never-checked and overdue sources from the source catalog", () => {
  const monitors = initializeSourceMonitors(SOURCE_CATALOG);
  assert.equal(
    getDueSources(SOURCE_CATALOG, monitors, "2026-05-01T00:00:00.000Z").length,
    SOURCE_CATALOG.length,
  );
  const checked = updateSourceMonitor(monitors[0], {
    checkedAt: "2026-05-01T00:00:00.000Z",
    success: true,
    contentHash: contentHash("fresh"),
  });
  const due = getDueSources(
    SOURCE_CATALOG,
    [checked, ...monitors.slice(1)],
    "2026-05-02T00:00:00.000Z",
  );
  assert.equal(due.some((item) => item.key === checked.sourceKey), false);
});

test("snapshots include only approved evidence known by asOf and produce diffs", () => {
  const approved = observation({
    id: "approved",
    field: "ORIGINAL_SANCTIONED_COST",
    value: 100,
    unit: "INR",
  });
  const pending = observation({
    id: "pending",
    field: "CURRENT_SANCTIONED_COST",
    value: 120,
    unit: "INR",
    reviewStatus: "PENDING",
  });
  const base = data({ observations: [approved, pending] });
  const first = createSnapshot(
    "weekly-1",
    "2026-05-01T00:00:00.000Z",
    "2026-04-30T00:00:00.000Z",
    base,
  );
  const second = createSnapshot(
    "weekly-2",
    "2026-05-08T00:00:00.000Z",
    "2026-05-07T00:00:00.000Z",
    { ...base, observations: [approved, { ...pending, reviewStatus: "APPROVED" }] },
  );

  assert.deepEqual(first.observationIds, ["approved"]);
  assert.equal(verifySnapshotChecksum(first), true);
  assert.deepEqual(diffSnapshots(first, second).addedObservationIds, ["pending"]);
});

test("map export carries the same attention flags and keeps citywide records pinless", () => {
  const baseline = [
    observation({
      id: "cost",
      field: "ORIGINAL_SANCTIONED_COST",
      value: 100,
      unit: "INR",
    }),
    observation({
      id: "deadline",
      field: "ORIGINAL_DEADLINE",
      value: "2027-12-31",
      unit: "DATE",
    }),
  ];
  const citywideProject = {
    ...project,
    id: "citywide-project",
    name: "Citywide drainage programme",
    externalIds: [],
  };
  const citywideGeometry = {
    ...geometry,
    id: "citywide-location",
    projectId: citywideProject.id,
    spatialExtent: "CITYWIDE",
    geometry: undefined,
    accuracy: "AREA_ONLY",
    corporations: ["All GBA corporations"],
    localities: [],
  } as const;
  const citywideObservations = baseline.map((item) => ({
    ...item,
    id: `citywide-${item.id}`,
    projectId: citywideProject.id,
  }));
  const ledger = data({
    projects: [project, citywideProject],
    packages: [packageOne],
    observations: [...baseline, ...citywideObservations],
    geometries: [geometry, citywideGeometry],
  });
  const asOf = "2026-05-01T00:00:00.000Z";
  const exported = buildMapExport(ledger, asOf);
  const expectedFlags = calculateAttentionFlags(
    getProjectState(project.id, asOf, ledger),
  );

  assert.equal(exported.featureCollection.features.length, 1);
  assert.deepEqual(
    exported.featureCollection.features[0].properties.flags,
    expectedFlags,
  );
  assert.equal(exported.nonGeometric.length, 1);
  assert.equal(exported.nonGeometric[0].spatialExtent, "CITYWIDE");
});
