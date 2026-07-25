import {
  calculateAttentionFlags,
  calculateRecordStatus,
} from "./calculations.ts";
import { getProjectState } from "./state.ts";
import type {
  GeometryRecord,
  LedgerData,
  MapExport,
  NonGeometricMapRecord,
  SourceTier,
} from "./types.ts";
import { parseDate } from "./util.ts";

export function buildMapExport(
  data: Pick<
    LedgerData,
    "projects" | "packages" | "observations" | "geometries" | "sources"
  >,
  asOf: string,
): MapExport {
  if (!Number.isFinite(Date.parse(asOf))) throw new Error("Invalid asOf date");

  const sourceTiers = new Map(
    data.sources.map((source) => [source.id, source.tier] as const),
  );
  const packageById = new Map(data.packages.map((item) => [item.id, item] as const));
  const selected = selectCurrentGeometries(data.geometries, asOf, sourceTiers);
  const states = new Map(
    data.projects.map((project) => [
      project.id,
      getProjectState(project.id, asOf, data),
    ]),
  );
  const features: MapExport["featureCollection"]["features"][number][] = [];
  const nonGeometric: NonGeometricMapRecord[] = [];

  for (const record of selected) {
    const state = states.get(record.projectId);
    if (!state) continue;
    const packageRecord = record.packageId
      ? packageById.get(record.packageId)
      : undefined;
    const flags = calculateAttentionFlags(state);
    const name = packageRecord?.name ?? state.project.name;

    if (record.geometry) {
      features.push({
        type: "Feature",
        id: record.id,
        geometry: record.geometry,
        properties: {
          projectId: record.projectId,
          packageId: record.packageId,
          name,
          agency: state.project.agency,
          recordStatus: calculateRecordStatus(state),
          flags,
          sourceId: record.sourceId,
          geometryAccuracy: record.accuracy,
          geometryAsOf: record.effectiveAt,
          boundaryVersion: record.boundaryVersion,
          corporations: record.corporations,
          wards: record.wards,
          localities: record.localities,
        },
      });
    } else {
      nonGeometric.push({
        id: record.id,
        projectId: record.projectId,
        packageId: record.packageId,
        name,
        agency: state.project.agency,
        spatialExtent: record.spatialExtent as "AFFECTED_AREAS" | "CITYWIDE",
        accuracy: record.accuracy,
        flags,
        sourceId: record.sourceId,
        geometryAsOf: record.effectiveAt,
        boundaryVersion: record.boundaryVersion,
        corporations: record.corporations,
        wards: record.wards,
        localities: record.localities,
      });
    }
  }

  return {
    featureCollection: {
      type: "FeatureCollection",
      generatedAt: asOf,
      features: features.sort((left, right) => left.id.localeCompare(right.id)),
    },
    nonGeometric: nonGeometric.sort((left, right) =>
      left.id.localeCompare(right.id),
    ),
  };
}

function selectCurrentGeometries(
  geometries: readonly GeometryRecord[],
  asOf: string,
  sourceTiers: ReadonlyMap<string, SourceTier>,
): GeometryRecord[] {
  const eligible = geometries
    .filter(
      (item) =>
        item.reviewStatus === "APPROVED" &&
        parseDate(item.effectiveAt) <= parseDate(asOf) &&
        parseDate(item.observedAt) <= parseDate(asOf),
    )
    .sort(
      (left, right) =>
        (sourceTiers.get(left.sourceId) ?? 3) -
          (sourceTiers.get(right.sourceId) ?? 3) ||
        parseDate(right.effectiveAt) - parseDate(left.effectiveAt) ||
        parseDate(right.observedAt) - parseDate(left.observedAt) ||
        right.id.localeCompare(left.id),
    );

  const selected = new Map<string, GeometryRecord>();
  for (const record of eligible) {
    const key = `${record.projectId}:${record.packageId ?? ""}`;
    if (!selected.has(key)) selected.set(key, record);
  }
  return [...selected.values()];
}
