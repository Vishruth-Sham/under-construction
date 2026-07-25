import type {
  ExternalIdentifier,
  GeoJsonGeometry,
  GeometryAccuracy,
  GeometryRecord,
  Project,
  SourceDocument,
  SpatialExtent,
} from "./types.ts";
import { sha256, stableStringify } from "./util.ts";

export interface CollectedGeometry {
  readonly projectExternalId: ExternalIdentifier;
  readonly spatialExtent: SpatialExtent;
  readonly geometry?: GeoJsonGeometry;
  readonly accuracy: GeometryAccuracy;
  readonly effectiveAt: string;
  readonly boundaryVersion: string;
  readonly corporations: readonly string[];
  readonly wards: readonly string[];
  readonly localities: readonly string[];
  readonly locator: string;
}

export interface CollectedGeometryDataset {
  readonly schemaVersion: "geometry-discovery/v1";
  readonly source: SourceDocument;
  readonly geometries: readonly CollectedGeometry[];
  readonly collection: {
    readonly collector: string;
    readonly collectedAt: string;
    readonly rawPaths?: readonly string[];
    readonly rawSources?: readonly {
      readonly path: string;
      readonly url: string;
      readonly contentHash: string;
    }[];
  };
}

export function materializeCollectedGeometry(
  item: CollectedGeometry,
  source: SourceDocument,
  projects: readonly Project[],
): GeometryRecord | undefined {
  const project = projects.find((candidate) =>
    candidate.externalIds.some(
      (id) =>
        id.system === item.projectExternalId.system &&
        id.value === item.projectExternalId.value,
    ),
  );
  if (!project) return undefined;
  const identity = {
    projectId: project.id,
    sourceId: source.id,
    externalId: item.projectExternalId,
    effectiveAt: item.effectiveAt,
    locator: item.locator,
  };
  return {
    id: `geom_${sha256(stableStringify(identity)).slice(0, 24)}`,
    projectId: project.id,
    spatialExtent: item.spatialExtent,
    geometry: item.geometry,
    accuracy: item.accuracy,
    sourceId: source.id,
    effectiveAt: item.effectiveAt,
    observedAt: source.retrievedAt,
    boundaryVersion: item.boundaryVersion,
    corporations: item.corporations,
    wards: item.wards,
    localities: item.localities,
    reviewStatus: "PENDING",
  };
}

export function validateCollectedGeometryDataset(
  value: unknown,
): asserts value is CollectedGeometryDataset {
  if (!value || typeof value !== "object") {
    throw new Error("Collected geometry dataset must be an object");
  }
  const dataset = value as Partial<CollectedGeometryDataset>;
  if (dataset.schemaVersion !== "geometry-discovery/v1") {
    throw new Error("Unsupported collected geometry schema");
  }
  if (!dataset.source || !Array.isArray(dataset.geometries)) {
    throw new Error("Collected geometry dataset requires source and geometries");
  }
  for (const [index, item] of dataset.geometries.entries()) {
    if (
      !item.projectExternalId?.system ||
      !item.projectExternalId.value ||
      !item.locator ||
      !Number.isFinite(Date.parse(item.effectiveAt))
    ) {
      throw new Error(`Invalid collected geometry at index ${index}`);
    }
    if (item.spatialExtent === "GEOMETRY" && !item.geometry) {
      throw new Error(`Collected geometry ${index} requires GeoJSON`);
    }
  }
}
