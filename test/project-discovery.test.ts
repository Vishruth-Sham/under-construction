import assert from "node:assert/strict";
import test from "node:test";

import {
  BbmpWorksBillAdapter,
  EprocurementAdapter,
  Ledger,
  MospiInfrastructureAdapter,
  approveProjectDiscovery,
  discoverProjects,
  prepareIngestion,
} from "../src/index.ts";
import { data, packageOne, project, source } from "./helpers.ts";

const mospiPayload = [
  {
    projectCode: "702635",
    projectName: "Bangalore Metro Rail Project Phase 2",
    agency: "BMRCL",
    asOf: "2026-03-31T00:00:00.000Z",
    originalCostCrore: 26_405.14,
    revisedCostCrore: 30_695.1,
    expenditureCrore: 29_782.97,
    physicalProgressPercent: 95.4,
    originalCompletion: "2021-03-31",
    revisedCompletion: "2026-09-30",
    locator: "project code 702635",
  },
] as const;

test("project-level sources deduplicate many observations into one project candidate", () => {
  const result = discoverProjects(
    new MospiInfrastructureAdapter(),
    mospiPayload,
    source,
    [],
  );

  assert.equal(result.extracted.length, 6);
  assert.equal(result.newCandidates.length, 1);
  assert.equal(result.newCandidates[0].name, project.name);
  assert.deepEqual(result.newCandidates[0].externalIds, [
    { system: "MOSPI_PROJECT_CODE", value: "702635" },
  ]);
});

test("approved project candidates enter the ledger before their evidence is ingested", () => {
  const discovery = discoverProjects(
    new MospiInfrastructureAdapter(),
    mospiPayload,
    source,
    [],
  );
  const approvedProject = approveProjectDiscovery(discovery.newCandidates[0], {
    id: project.id,
  });
  const ledger = new Ledger().addSource(source).addProject(approvedProject);
  const prepared = prepareIngestion(
    new MospiInfrastructureAdapter(),
    mospiPayload,
    source,
    ledger.data,
  );

  assert.equal(approvedProject.recordStatus, "WATCHLIST");
  assert.equal(prepared.unmatchedProjects.length, 0);
  assert.equal(prepared.candidates.length, 6);
});

test("an already known project is matched instead of proposed again", () => {
  const result = discoverProjects(
    new MospiInfrastructureAdapter(),
    mospiPayload,
    source,
    [project],
  );
  assert.equal(result.newCandidates.length, 0);
  assert.equal(result.matched.length, 1);
  assert.equal(result.matched[0].project.id, project.id);
});

test("eProcurement tenders cannot create top-level projects", () => {
  const adapter = new EprocurementAdapter();
  const contractSource = { ...source, parserVersion: adapter.parserVersion };
  const result = discoverProjects(
    adapter,
    [
      {
        projectName: "Unseen Metro Expansion",
        packageTitle: "Civil Contract P1",
        agency: "BMRCL",
        tenderId: "TENDER-NEW",
        asOf: "2026-03-01T00:00:00.000Z",
        estimatedTenderValueInr: 100_000_000,
        workPeriodDays: 900,
        locator: "tender TENDER-NEW",
      },
    ],
    contractSource,
    [],
  );

  assert.equal(result.newCandidates.length, 0);
  assert.equal(result.ignoredContractRows, 2);
});

test("BBMP bill rows cannot create projects from payment records", () => {
  const adapter = new BbmpWorksBillAdapter();
  const result = discoverProjects(
    adapter,
    [
      {
        wbid: "42",
        jobcode: "BBMP-42",
        nameofwork: "Final bill for road resurfacing",
        amount: 1_250_000,
        billDate: "2026-03-01T00:00:00.000Z",
      },
    ],
    { ...source, parserVersion: adapter.parserVersion },
    [],
  );

  assert.equal(result.newCandidates.length, 0);
  assert.equal(result.ignoredContractRows, 1);
});

test("contract evidence enriches known projects and contracts only", () => {
  const adapter = new EprocurementAdapter();
  const contractSource = { ...source, parserVersion: adapter.parserVersion };
  const prepared = prepareIngestion(
    adapter,
    [
      {
        projectName: project.name,
        packageTitle: packageOne.name,
        agency: project.agency,
        tenderId: "TENDER-1",
        asOf: "2026-03-01T00:00:00.000Z",
        estimatedTenderValueInr: 100_000_000,
        workPeriodDays: 900,
        locator: "tender TENDER-1",
      },
    ],
    contractSource,
    data({ sources: [contractSource] }),
  );

  assert.equal(prepared.unmatchedProjects.length, 0);
  assert.equal(prepared.unmatchedPackages.length, 0);
  assert.equal(prepared.candidates.every((item) => item.scope === "PACKAGE"), true);
});

