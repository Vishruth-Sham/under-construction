import type { LedgerData, Snapshot, SnapshotDiff } from "./types.ts";
import { parseDate, sha256, stableStringify, uniqueSorted } from "./util.ts";

export function createSnapshot(
  id: string,
  publishedAt: string,
  asOf: string,
  data: Omit<LedgerData, "snapshots" | "sourceMonitors">,
): Snapshot {
  if (!id.trim()) throw new Error("Snapshot id is required");
  assertDate(publishedAt, "publishedAt");
  assertDate(asOf, "asOf");
  if (parseDate(publishedAt) < parseDate(asOf)) {
    throw new Error("publishedAt cannot be earlier than asOf");
  }
  const projectIds = uniqueSorted(
    data.projects
      .filter((item) => parseDate(item.createdAt) <= parseDate(asOf))
      .map((item) => item.id),
  );
  const projectSet = new Set(projectIds);
  const packageIds = uniqueSorted(
    data.packages
      .filter(
        (item) =>
          projectSet.has(item.projectId) &&
          parseDate(item.createdAt) <= parseDate(asOf),
      )
      .map((item) => item.id),
  );
  const observationIds = uniqueSorted(
    data.observations
      .filter(
        (item) =>
          projectSet.has(item.projectId) &&
          item.reviewStatus === "APPROVED" &&
          parseDate(item.observedAt) <= parseDate(asOf) &&
          parseDate(item.effectiveAt) <= parseDate(asOf),
      )
      .map((item) => item.id),
  );
  const geometryIds = uniqueSorted(
    data.geometries
      .filter(
        (item) =>
          projectSet.has(item.projectId) &&
          item.reviewStatus === "APPROVED" &&
          parseDate(item.observedAt) <= parseDate(asOf) &&
          parseDate(item.effectiveAt) <= parseDate(asOf),
      )
      .map((item) => item.id),
  );
  const sourceDocumentIds = uniqueSorted(
    data.sources
      .filter((item) => parseDate(item.retrievedAt) <= parseDate(asOf))
      .map((item) => item.id),
  );
  const contents = {
    projectIds,
    packageIds,
    observationIds,
    geometryIds,
    sourceDocumentIds,
  };

  return {
    id,
    publishedAt,
    asOf,
    ...contents,
    checksum: sha256(stableStringify(contents)),
  };
}

export function verifySnapshotChecksum(snapshot: Snapshot): boolean {
  return (
    snapshot.checksum ===
    sha256(
      stableStringify({
        projectIds: [...snapshot.projectIds],
        packageIds: [...snapshot.packageIds],
        observationIds: [...snapshot.observationIds],
        geometryIds: [...snapshot.geometryIds],
        sourceDocumentIds: [...snapshot.sourceDocumentIds],
      }),
    )
  );
}

export function diffSnapshots(
  previous: Snapshot,
  current: Snapshot,
): SnapshotDiff {
  return {
    addedProjectIds: added(previous.projectIds, current.projectIds),
    removedProjectIds: added(current.projectIds, previous.projectIds),
    addedPackageIds: added(previous.packageIds, current.packageIds),
    removedPackageIds: added(current.packageIds, previous.packageIds),
    addedObservationIds: added(previous.observationIds, current.observationIds),
    removedObservationIds: added(current.observationIds, previous.observationIds),
    addedGeometryIds: added(previous.geometryIds, current.geometryIds),
    removedGeometryIds: added(current.geometryIds, previous.geometryIds),
    addedSourceDocumentIds: added(
      previous.sourceDocumentIds,
      current.sourceDocumentIds,
    ),
    removedSourceDocumentIds: added(
      current.sourceDocumentIds,
      previous.sourceDocumentIds,
    ),
  };
}

function added(before: readonly string[], after: readonly string[]): string[] {
  const beforeSet = new Set(before);
  return after.filter((value) => !beforeSet.has(value)).sort();
}

function assertDate(value: string, label: string): void {
  if (!Number.isFinite(Date.parse(value))) {
    throw new Error(`${label} must be a valid date`);
  }
}
