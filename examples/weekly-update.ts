import {
  Ledger,
  MospiInfrastructureAdapter,
  approveObservation,
  buildMapExport,
  calculateAttentionFlags,
  calculateRecordStatus,
  contentHash,
  createSnapshot,
  getProjectState,
  prepareIngestion,
} from "../src/index.ts";

const project = {
  id: "bmrcl-phase-2",
  name: "Bangalore Metro Rail Project Phase 2",
  agency: "BMRCL",
  aliases: ["Bengaluru Metro Phase II"],
  externalIds: [{ system: "MOSPI_PROJECT_CODE", value: "702635" }],
  recordStatus: "PARTIAL",
  createdAt: "2026-01-01T00:00:00.000Z",
} as const;

const source = {
  id: "mospi-2026-03",
  url: "https://ipm.mospi.gov.in/",
  title: "Infrastructure Projects Report, March 2026",
  publisher: "MoSPI",
  tier: 1,
  retrievedAt: "2026-04-15T00:00:00.000Z",
  publishedAt: "2026-03-31T00:00:00.000Z",
  contentHash: contentHash("example report payload"),
  parserVersion: "1.0.0",
  documentType: "PDF",
} as const;

let ledger = new Ledger().addProject(project).addSource(source);
const prepared = prepareIngestion(
  new MospiInfrastructureAdapter(),
  [
    {
      projectCode: "702635",
      projectName: project.name,
      agency: project.agency,
      asOf: "2026-03-31T00:00:00.000Z",
      originalCostCrore: 26_405.14,
      revisedCostCrore: 30_695.1,
      expenditureCrore: 29_782.97,
      physicalProgressPercent: 95.4,
      originalCompletion: "2021-03-31",
      revisedCompletion: "2026-09-30",
      locator: "project code 702635",
    },
  ],
  source,
  ledger.data,
);

for (const item of prepared.reconciliation.review) {
  ledger = ledger.addObservation(approveObservation(item.candidate));
}

ledger = ledger.addGeometry({
  id: "bmrcl-phase-2-alignment",
  projectId: project.id,
  spatialExtent: "GEOMETRY",
  geometry: {
    type: "LineString",
    coordinates: [
      [77.57, 12.97],
      [77.61, 12.94],
    ],
  },
  accuracy: "TRACED_FROM_OFFICIAL_MAP",
  sourceId: source.id,
  effectiveAt: "2026-03-31T00:00:00.000Z",
  observedAt: source.retrievedAt,
  boundaryVersion: "GBA corporations 2026; no ward assignment",
  corporations: ["Central City Corporation"],
  wards: [],
  localities: ["Majestic", "Shivajinagar"],
  reviewStatus: "APPROVED",
});

const asOf = "2026-05-01T00:00:00.000Z";
const state = getProjectState(project.id, asOf, ledger.data);
const snapshot = createSnapshot(
  "weekly-2026-05-01",
  "2026-05-02T00:00:00.000Z",
  asOf,
  ledger.data,
);
ledger = ledger.addSnapshot(snapshot);

console.log(
  JSON.stringify(
    {
      status: calculateRecordStatus(state),
      flags: calculateAttentionFlags(state),
      reviewedChanges: prepared.reconciliation.review.length,
      snapshot,
      map: buildMapExport(ledger.data, asOf),
    },
    null,
    2,
  ),
);

