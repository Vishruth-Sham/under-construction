import type {
  SourceCheck,
  SourceDefinition,
  SourceMonitorState,
} from "./types.ts";
import { addDays, sha256 } from "./util.ts";

export function contentHash(content: string | Uint8Array): string {
  return sha256(content);
}

export function createSourceMonitor(
  sourceKey: string,
  cadenceDays: number,
): SourceMonitorState {
  if (!sourceKey.trim()) throw new Error("sourceKey is required");
  if (!Number.isInteger(cadenceDays) || cadenceDays <= 0) {
    throw new Error("cadenceDays must be a positive integer");
  }
  return {
    sourceKey,
    cadenceDays,
    failureCount: 0,
    health: "NEVER_CHECKED",
  };
}

export function updateSourceMonitor(
  previous: SourceMonitorState,
  check: SourceCheck,
): SourceMonitorState {
  if (!Number.isFinite(Date.parse(check.checkedAt))) {
    throw new Error("checkedAt must be a valid date");
  }
  if (!check.success) {
    const failureCount = previous.failureCount + 1;
    return {
      ...previous,
      lastCheckedAt: check.checkedAt,
      failureCount,
      nextDueAt: addDays(check.checkedAt, Math.min(previous.cadenceDays, 1)),
      health: failureCount >= 3 ? "FAILING" : "STALE",
      lastError: check.error ?? "Unknown source check failure",
    };
  }
  if (!check.contentHash) {
    throw new Error("Successful source checks require contentHash");
  }

  const changed = check.contentHash !== previous.lastContentHash;
  return {
    ...previous,
    lastCheckedAt: check.checkedAt,
    lastSuccessAt: check.checkedAt,
    lastChangedAt: changed ? check.checkedAt : previous.lastChangedAt,
    lastContentHash: check.contentHash,
    failureCount: 0,
    nextDueAt: addDays(check.checkedAt, previous.cadenceDays),
    health: "HEALTHY",
    lastError: undefined,
  };
}

export function getDueSources(
  definitions: readonly SourceDefinition[],
  monitors: readonly SourceMonitorState[],
  asOf: string,
): readonly SourceDefinition[] {
  if (!Number.isFinite(Date.parse(asOf))) throw new Error("Invalid asOf date");
  const byKey = new Map(monitors.map((monitor) => [monitor.sourceKey, monitor]));
  return definitions.filter((definition) => {
    const monitor = byKey.get(definition.key);
    return !monitor?.nextDueAt || Date.parse(monitor.nextDueAt) <= Date.parse(asOf);
  });
}

export function initializeSourceMonitors(
  definitions: readonly SourceDefinition[],
): readonly SourceMonitorState[] {
  return definitions.map((definition) =>
    createSourceMonitor(definition.key, definition.cadenceDays),
  );
}
