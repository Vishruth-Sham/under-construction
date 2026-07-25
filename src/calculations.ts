import type {
  AttentionFlag,
  ObservationField,
  ProjectState,
  RecordStatus,
} from "./types.ts";
import { aggregatePackages } from "./state.ts";
import { daysBetween } from "./util.ts";

export interface BudgetStatus {
  readonly status: "MISSING" | "ON_BASELINE" | "INCREASED" | "DECREASED";
  readonly originalSanctionedCost?: number;
  readonly currentSanctionedCost?: number;
  readonly awardValue?: number;
  readonly cumulativeExpenditure?: number;
  readonly increaseAmount?: number;
  readonly increasePercent?: number;
}

export interface ScheduleStatus {
  readonly status: "MISSING" | "ON_SCHEDULE" | "OVERDUE" | "COMPLETED";
  readonly originalDeadline?: string;
  readonly currentDeadline?: string;
  readonly actualCompletion?: string;
  readonly deadlineRevised: boolean;
  readonly daysOverdue: number;
}

export interface AttentionOptions {
  readonly progressStaleAfterDays?: number;
}

export function calculateBudgetStatus(state: ProjectState): BudgetStatus {
  const aggregates = aggregatePackages(state);
  const originalSanctionedCost = numericField(state, "ORIGINAL_SANCTIONED_COST");
  const currentSanctionedCost =
    numericField(state, "CURRENT_SANCTIONED_COST") ?? originalSanctionedCost;
  const awardValue = numericField(state, "AWARD_VALUE") ?? aggregates.awardValue;
  const cumulativeExpenditure =
    numericField(state, "CUMULATIVE_EXPENDITURE") ??
    aggregates.cumulativeExpenditure;

  if (originalSanctionedCost === undefined || currentSanctionedCost === undefined) {
    return {
      status: "MISSING",
      originalSanctionedCost,
      currentSanctionedCost,
      awardValue,
      cumulativeExpenditure,
    };
  }

  const increaseAmount = currentSanctionedCost - originalSanctionedCost;
  const increasePercent =
    originalSanctionedCost === 0
      ? undefined
      : (increaseAmount / originalSanctionedCost) * 100;

  return {
    status:
      increaseAmount > 0
        ? "INCREASED"
        : increaseAmount < 0
          ? "DECREASED"
          : "ON_BASELINE",
    originalSanctionedCost,
    currentSanctionedCost,
    awardValue,
    cumulativeExpenditure,
    increaseAmount,
    increasePercent,
  };
}

export function calculateScheduleStatus(state: ProjectState): ScheduleStatus {
  const originalDeadline = stringField(state, "ORIGINAL_DEADLINE");
  const revisedDeadline = stringField(state, "REVISED_DEADLINE");
  const actualCompletion = stringField(state, "ACTUAL_COMPLETION");
  const currentDeadline = revisedDeadline ?? originalDeadline;
  const deadlineRevised =
    revisedDeadline !== undefined && revisedDeadline !== originalDeadline;

  if (actualCompletion) {
    return {
      status: "COMPLETED",
      originalDeadline,
      currentDeadline,
      actualCompletion,
      deadlineRevised,
      daysOverdue:
        currentDeadline && Date.parse(actualCompletion) > Date.parse(currentDeadline)
          ? daysBetween(currentDeadline, actualCompletion)
          : 0,
    };
  }
  if (!currentDeadline) {
    return {
      status: "MISSING",
      originalDeadline,
      currentDeadline,
      deadlineRevised,
      daysOverdue: 0,
    };
  }

  const overdue = Date.parse(currentDeadline) < Date.parse(state.asOf);
  return {
    status: overdue ? "OVERDUE" : "ON_SCHEDULE",
    originalDeadline,
    currentDeadline,
    deadlineRevised,
    daysOverdue: overdue ? daysBetween(currentDeadline, state.asOf) : 0,
  };
}

export function calculateAttentionFlags(
  state: ProjectState,
  options: AttentionOptions = {},
): readonly AttentionFlag[] {
  const staleDays = options.progressStaleAfterDays ?? 90;
  const budget = calculateBudgetStatus(state);
  const schedule = calculateScheduleStatus(state);
  const flags: AttentionFlag[] = [];

  if (schedule.status === "OVERDUE") flags.push("OVERDUE");
  if (schedule.deadlineRevised) flags.push("DEADLINE_REVISED");
  if (budget.status === "INCREASED") flags.push("COST_INCREASED");

  const progress = state.fields.PHYSICAL_PROGRESS?.observation;
  if (
    state.project.recordStatus !== "COMPLETED" &&
    progress &&
    daysBetween(progress.effectiveAt, state.asOf) > staleDays
  ) {
    flags.push("PROGRESS_STALE_90D");
  }
  if (state.hasSourceConflict) flags.push("SOURCE_CONFLICT");
  if (
    !state.fields.ORIGINAL_SANCTIONED_COST ||
    !state.fields.ORIGINAL_DEADLINE
  ) {
    flags.push("MISSING_BASELINE");
  }
  if (!state.hasAnyLocation) flags.push("MISSING_LOCATION");

  return flags;
}

export function calculateRecordStatus(state: ProjectState): RecordStatus {
  if (state.project.recordStatus === "ARCHIVED") return "ARCHIVED";
  if (
    state.project.recordStatus === "COMPLETED" ||
    state.fields.ACTUAL_COMPLETION
  ) {
    return "COMPLETED";
  }

  const evidenceDimensions = [
    Boolean(
      state.fields.ORIGINAL_SANCTIONED_COST ||
        state.fields.CURRENT_SANCTIONED_COST,
    ),
    Boolean(
      state.fields.ORIGINAL_DEADLINE || state.fields.REVISED_DEADLINE,
    ),
    Boolean(state.fields.PHYSICAL_PROGRESS || state.fields.MILESTONE),
    state.hasAnyLocation,
  ];
  const evidenceCount = evidenceDimensions.filter(Boolean).length;
  if (evidenceCount === evidenceDimensions.length) return "TRACKED";
  if (evidenceCount > 0) return "PARTIAL";
  return "WATCHLIST";
}

function numericField(
  state: ProjectState,
  field: ObservationField,
): number | undefined {
  const value = state.fields[field]?.observation.value;
  return typeof value === "number" ? value : undefined;
}

function stringField(
  state: ProjectState,
  field: ObservationField,
): string | undefined {
  const value = state.fields[field]?.observation.value;
  return typeof value === "string" ? value : undefined;
}
