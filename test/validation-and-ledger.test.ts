import assert from "node:assert/strict";
import test from "node:test";

import {
  Ledger,
  approveObservation,
  validateGeometry,
  validateObservation,
} from "../src/index.ts";
import {
  data,
  geometry,
  observation,
  packageOne,
  project,
  source,
} from "./helpers.ts";

test("rejects inferred physical progress", () => {
  const result = validateObservation(
    observation({
      id: "inferred-progress",
      field: "PHYSICAL_PROGRESS",
      value: 50,
      unit: "PERCENT",
      reportingMethod: undefined,
    }),
  );
  assert.equal(result.valid, false);
  assert.ok(
    result.issues.some((item) => item.code === "INFERRED_PROGRESS_FORBIDDEN"),
  );
});

test("validates Bengaluru geometry and explicit legacy ward labels", () => {
  assert.equal(validateGeometry(geometry).valid, true);
  const badBoundary = validateGeometry({
    ...geometry,
    id: "bad-boundary",
    wards: ["Ward 1"],
    boundaryVersion: "current wards",
  });
  const badCoordinate = validateGeometry({
    ...geometry,
    id: "bad-coordinate",
    geometry: { type: "Point", coordinates: [80, 15] },
  });

  assert.ok(badBoundary.issues.some((item) => item.code === "WARD_VERSION_UNVERIFIED"));
  assert.ok(badCoordinate.issues.some((item) => item.code === "OUTSIDE_BENGALURU"));
});

test("keeps the ledger immutable and append-only", () => {
  const pending = observation({
    id: "pending-cost",
    field: "ORIGINAL_SANCTIONED_COST",
    value: 100,
    unit: "INR",
    reviewStatus: "PENDING",
  });
  const ledger = new Ledger()
    .addProject(project)
    .addPackage(packageOne)
    .addSource(source)
    .addObservation(approveObservation(pending))
    .addGeometry(geometry);

  assert.equal(ledger.data.observations.length, 1);
  assert.equal(Object.isFrozen(ledger.data), true);
  assert.equal(Object.isFrozen(ledger.data.observations[0]), true);
  assert.throws(
    () => ledger.addObservation(approveObservation(pending)),
    /Duplicate observation id/,
  );
});

test("supports thousands of projects and packages without a coverage cap", () => {
  const projects = Array.from({ length: 5_000 }, (_, index) => ({
    ...project,
    id: `project-${index}`,
    name: `Project ${index}`,
  }));
  const packages = projects.map((item, index) => ({
    ...packageOne,
    id: `package-${index}`,
    projectId: item.id,
  }));
  const ledger = new Ledger(data({ projects, packages, geometries: [] }));

  assert.equal(ledger.data.projects.length, 5_000);
  assert.equal(ledger.data.packages.length, 5_000);
});

