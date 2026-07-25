import type {
  LedgerData,
  Observation,
  ReconciliationResult,
} from "./types.ts";
import {
  equalJson,
  observationFingerprint,
  parseDate,
} from "./util.ts";
import { validateObservation } from "./validation.ts";

export function reconcileCandidates(
  candidates: readonly Observation[],
  approvedObservations: readonly Observation[],
  data?: Pick<LedgerData, "projects" | "packages" | "sources">,
): ReconciliationResult {
  const review: ReconciliationResult["review"][number][] = [];
  const duplicates: Observation[] = [];
  const unchanged: ReconciliationResult["unchanged"][number][] = [];
  const rejected: ReconciliationResult["rejected"][number][] = [];
  const fingerprints = new Set(approvedObservations.map(observationFingerprint));

  for (const candidate of candidates) {
    const validation = validateObservation(candidate, data);
    if (!validation.valid) {
      rejected.push({ candidate, issues: validation.issues });
      continue;
    }
    if (fingerprints.has(observationFingerprint(candidate))) {
      duplicates.push(candidate);
      continue;
    }

    const previous = latestComparable(candidate, approvedObservations);
    if (!previous) {
      review.push({ candidate, reason: "NEW_FIELD" });
      continue;
    }
    if (equalJson(previous.value, candidate.value) && previous.unit === candidate.unit) {
      unchanged.push({ candidate, previous });
      continue;
    }
    if (candidate.sourceTier > previous.sourceTier) {
      review.push({ candidate, previous, reason: "LOWER_TIER_REPORT" });
      continue;
    }
    if (
      candidate.sourceTier === previous.sourceTier &&
      candidate.effectiveAt === previous.effectiveAt
    ) {
      review.push({ candidate, previous, reason: "SOURCE_CONFLICT" });
      continue;
    }
    review.push({ candidate, previous, reason: "CHANGED_VALUE" });
  }

  return { review, duplicates, unchanged, rejected };
}

function latestComparable(
  candidate: Observation,
  approved: readonly Observation[],
): Observation | undefined {
  return approved
    .filter(
      (item) =>
        item.reviewStatus === "APPROVED" &&
        item.projectId === candidate.projectId &&
        item.packageId === candidate.packageId &&
        item.field === candidate.field,
    )
    .sort(
      (left, right) =>
        left.sourceTier - right.sourceTier ||
        parseDate(right.effectiveAt) - parseDate(left.effectiveAt) ||
        parseDate(right.observedAt) - parseDate(left.observedAt),
    )[0];
}

