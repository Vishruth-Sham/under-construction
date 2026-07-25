import assert from "node:assert/strict";
import test from "node:test";

import {
  CollectedProjectAdapter,
  Ledger,
  approveGeometry,
  approveObservation,
  approveProjectDiscovery,
  buildMapExport,
  discoverProjects,
  materializeCollectedGeometry,
  prepareIngestion,
  validateCollectedDataset,
  validateCollectedGeometryDataset,
  type CollectedGeometryDataset,
  type CollectedProjectDataset,
} from "../src/index.ts";
import { source } from "./helpers.ts";

const dataset: CollectedProjectDataset = {
  schemaVersion: "project-discovery/v1",
  source: { ...source, parserVersion: "collector-v1" },
  projects: [
    {
      name: "Bengaluru Suburban Railway Project",
      agency: "K-RIDE",
      aliases: ["BSRP"],
      externalIds: [{ system: "MOSPI_PROJECT_CODE", value: "705941" }],
      locator: "PDF page 83; project code 705941",
      asOf: "2026-03-31T00:00:00.000Z",
      originalCostInr: 157_670_000_000,
      currentCostInr: 157_670_000_000,
      cumulativeExpenditureInr: 11_928_700_000,
      physicalProgressPercent: 44,
      originalDeadline: "2026-10-31T00:00:00.000Z",
      revisedDeadline: "2027-12-31T00:00:00.000Z",
    },
    {
      name: "BSRP Corridor 2 - Mallige",
      agency: "K-RIDE",
      externalIds: [{ system: "KRIDE_BSRP_CORRIDOR", value: "2" }],
      locator: "K-RIDE corridor table row 2",
      asOf: "2026-03-31T00:00:00.000Z",
    },
  ],
  collection: {
    collector: "test",
    collectedAt: "2026-04-15T00:00:00.000Z",
  },
};

test("collected datasets discover projects even when a row has no observations", () => {
  validateCollectedDataset(dataset);
  const adapter = new CollectedProjectAdapter("fixture", "collector-v1");
  const result = discoverProjects(adapter, dataset, dataset.source, []);

  assert.equal(result.newCandidates.length, 2);
  assert.equal(result.extracted.length, 6);
  assert.equal(
    result.newCandidates.some((candidate) =>
      candidate.externalIds.some((id) => id.value === "2"),
    ),
    true,
  );
});

test("collected official values become approved evidence after project approval", () => {
  const adapter = new CollectedProjectAdapter("fixture", "collector-v1");
  const discovery = discoverProjects(adapter, dataset, dataset.source, []);
  let ledger = new Ledger().addSource(dataset.source);
  for (const candidate of discovery.newCandidates) {
    ledger = ledger.addProject(approveProjectDiscovery(candidate));
  }

  const prepared = prepareIngestion(adapter, dataset, dataset.source, ledger.data);
  assert.equal(prepared.unmatchedProjects.length, 0);
  assert.equal(prepared.reconciliation.review.length, 6);
  for (const item of prepared.reconciliation.review) {
    ledger = ledger.addObservation(approveObservation(item.candidate));
  }

  assert.equal(ledger.data.projects.length, 2);
  assert.equal(ledger.data.observations.length, 6);
  assert.equal(
    ledger.data.observations.find(
      (observation) => observation.field === "PHYSICAL_PROGRESS",
    )?.reportingMethod,
    "EXPLICIT_REPORTED",
  );
});

test("collected dataset validation rejects malformed projects", () => {
  const invalid = {
    ...dataset,
    projects: [{ ...dataset.projects[0], asOf: "not-a-date" }],
  };
  assert.throws(() => validateCollectedDataset(invalid), /Invalid collected project/);
});

test("official collected geometry resolves by stable project id and exports to GeoJSON", () => {
  const geometryDataset: CollectedGeometryDataset = {
    schemaVersion: "geometry-discovery/v1",
    source: {
      ...dataset.source,
      id: "kride-alignment-fixture",
      documentType: "OTHER",
    },
    geometries: [
      {
        projectExternalId: {
          system: "KRIDE_BSRP_CORRIDOR",
          value: "2",
        },
        spatialExtent: "GEOMETRY",
        geometry: {
          type: "LineString",
          coordinates: [
            [77.59, 13.0],
            [77.56, 13.08],
          ],
        },
        accuracy: "OFFICIAL",
        effectiveAt: "2026-03-31T00:00:00.000Z",
        boundaryVersion: "No ward assignment; official K-RIDE alignment",
        corporations: [],
        wards: [],
        localities: ["Baiyyapanahalli", "Chikkabanavara"],
        locator: "official KMZ alignment layer",
      },
    ],
    collection: {
      collector: "test",
      collectedAt: "2026-04-15T00:00:00.000Z",
    },
  };
  validateCollectedGeometryDataset(geometryDataset);
  const projectDiscovery = discoverProjects(
    new CollectedProjectAdapter("fixture", "collector-v1"),
    dataset,
    dataset.source,
    [],
  );
  const corridor = approveProjectDiscovery(
    projectDiscovery.newCandidates.find((item) =>
      item.externalIds.some((id) => id.value === "2"),
    )!,
  );
  const candidate = materializeCollectedGeometry(
    geometryDataset.geometries[0],
    geometryDataset.source,
    [corridor],
  );
  assert.ok(candidate);

  const ledger = new Ledger()
    .addSource(geometryDataset.source)
    .addProject(corridor)
    .addGeometry(approveGeometry(candidate));
  const map = buildMapExport(ledger.data, "2026-04-30T00:00:00.000Z");

  assert.equal(map.featureCollection.features.length, 1);
  assert.equal(map.featureCollection.features[0].properties.geometryAccuracy, "OFFICIAL");
  assert.deepEqual(map.featureCollection.features[0].properties.flags, [
    "MISSING_BASELINE",
  ]);
});
