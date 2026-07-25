import { createHash } from "node:crypto";

import type { JsonValue, Observation } from "./types.ts";

export const DAY_MS = 86_400_000;

export function parseDate(value: string): number {
  return Date.parse(value);
}

export function isIsoDateLike(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

export function normalizeText(value: string): string {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(",")}}`;
}

export function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

export function equalJson(left: JsonValue, right: JsonValue): boolean {
  return stableStringify(left) === stableStringify(right);
}

export function observationFingerprint(observation: Observation): string {
  return sha256(
    stableStringify({
      projectId: observation.projectId,
      packageId: observation.packageId,
      field: observation.field,
      value: observation.value,
      unit: observation.unit,
      effectiveAt: observation.effectiveAt,
      sourceId: observation.sourceId,
      locator: observation.locator,
    }),
  );
}

export function addDays(isoDate: string, days: number): string {
  return new Date(parseDate(isoDate) + days * DAY_MS).toISOString();
}

export function daysBetween(earlier: string, later: string): number {
  return Math.floor((parseDate(later) - parseDate(earlier)) / DAY_MS);
}

export function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort();
}

export function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value as Record<string, unknown>)) {
      deepFreeze(item);
    }
  }
  return value;
}
