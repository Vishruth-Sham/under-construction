import type {
  GeometryRecord,
  LedgerData,
  Observation,
  Project,
  SourceDocument,
} from "../src/index.ts";
import { contentHash } from "../src/index.ts";

export const project: Project = {
  id: "bmrcl-phase-2",
  name: "Bangalore Metro Rail Project Phase 2",
  agency: "BMRCL",
  aliases: ["Bengaluru Metro Phase II"],
  externalIds: [{ system: "MOSPI_PROJECT_CODE", value: "702635" }],
  recordStatus: "TRACKED",
  createdAt: "2024-01-01T00:00:00.000Z",
};

export const source: SourceDocument = {
  id: "mospi-mar-2026",
  url: "https://example.gov.in/mospi-mar-2026.pdf",
  title: "Infrastructure Projects Report March 2026",
  publisher: "MoSPI",
  tier: 1,
  retrievedAt: "2026-04-15T00:00:00.000Z",
  publishedAt: "2026-03-31T00:00:00.000Z",
  contentHash: contentHash("mospi march 2026"),
  parserVersion: "1.0.0",
  documentType: "PDF",
};

export const sourceTierThree: SourceDocument = {
  ...source,
  id: "news-apr-2026",
  url: "https://example.com/news",
  title: "Reported project update",
  publisher: "Example News",
  tier: 3,
  retrievedAt: "2026-04-20T00:00:00.000Z",
  contentHash: contentHash("news april 2026"),
  documentType: "NEWS_REPORT",
};

export const packageOne = {
  id: "phase-2-package-1",
  projectId: project.id,
  name: "Phase 2 Package 1",
  aliases: ["P1"],
  externalIds: [{ system: "ETENDER_ID", value: "TENDER-1" }],
  createdAt: "2024-01-01T00:00:00.000Z",
} as const;

export const packageTwo = {
  ...packageOne,
  id: "phase-2-package-2",
  name: "Phase 2 Package 2",
  aliases: ["P2"],
  externalIds: [{ system: "ETENDER_ID", value: "TENDER-2" }],
} as const;

export function observation(
  partial: Partial<Observation> & Pick<Observation, "id" | "field" | "value" | "unit">,
): Observation {
  return {
    projectId: project.id,
    scope: partial.packageId ? "PACKAGE" : "PROJECT",
    effectiveAt: "2026-03-31T00:00:00.000Z",
    observedAt: source.retrievedAt,
    sourceId: source.id,
    sourceTier: 1,
    locator: "page 10, row 2",
    reviewStatus: "APPROVED",
    ...partial,
  };
}

export const geometry: GeometryRecord = {
  id: "geom-phase-2",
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
};

export function data(
  overrides: Partial<LedgerData> = {},
): LedgerData {
  return {
    projects: [project],
    packages: [packageOne, packageTwo],
    observations: [],
    sources: [source, sourceTierThree],
    geometries: [geometry],
    snapshots: [],
    sourceMonitors: [],
    ...overrides,
  };
}

