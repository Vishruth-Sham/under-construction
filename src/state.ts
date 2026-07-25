import type {
  ContractPackage,
  LedgerData,
  Observation,
  ObservationField,
  PackageAggregates,
  PackageState,
  ProjectState,
  ResolvedField,
} from "./types.ts";
import { equalJson, parseDate } from "./util.ts";

export function getProjectState(
  projectId: string,
  asOf: string,
  data: Pick<LedgerData, "projects" | "packages" | "observations" | "geometries" | "sources">,
): ProjectState {
  const project = data.projects.find((item) => item.id === projectId);
  if (!project) {
    throw new Error(`Unknown project: ${projectId}`);
  }
  if (!Number.isFinite(Date.parse(asOf))) {
    throw new Error(`Invalid asOf date: ${asOf}`);
  }

  const eligible = data.observations.filter(
    (observation) =>
      observation.projectId === projectId &&
      observation.reviewStatus === "APPROVED" &&
      parseDate(observation.effectiveAt) <= parseDate(asOf) &&
      parseDate(observation.observedAt) <= parseDate(asOf),
  );

  const projectObservations = eligible.filter(
    (observation) => observation.scope === "PROJECT",
  );
  const packages = data.packages
    .filter((item) => item.projectId === projectId)
    .map((packageRecord) => packageState(packageRecord, eligible));

  const sourceTiers = new Map(data.sources.map((source) => [source.id, source.tier]));
  const eligibleGeometries = data.geometries
    .filter(
      (item) =>
        item.projectId === projectId &&
        item.reviewStatus === "APPROVED" &&
        parseDate(item.effectiveAt) <= parseDate(asOf) &&
        parseDate(item.observedAt) <= parseDate(asOf),
    );
  const geometry = eligibleGeometries
    .filter((item) => !item.packageId)
    .sort((left, right) => {
      const tierDifference =
        (sourceTiers.get(left.sourceId) ?? 3) - (sourceTiers.get(right.sourceId) ?? 3);
      if (tierDifference !== 0) return tierDifference;
      return (
        parseDate(right.effectiveAt) - parseDate(left.effectiveAt) ||
        parseDate(right.observedAt) - parseDate(left.observedAt) ||
        right.id.localeCompare(left.id)
      );
    })[0];

  const fields = resolveFields(projectObservations);
  const hasSourceConflict =
    Object.values(fields).some((field) => (field?.competing.length ?? 0) > 0) ||
    packages.some((item) =>
      Object.values(item.fields).some((field) => (field?.competing.length ?? 0) > 0),
    );

  return {
    project,
    asOf,
    fields,
    packages,
    geometry,
    hasAnyLocation: eligibleGeometries.length > 0,
    hasSourceConflict,
  };
}

export function aggregatePackages(state: ProjectState): PackageAggregates {
  return {
    awardValue: sumPackageField(state.packages, "AWARD_VALUE"),
    cumulativeExpenditure: sumPackageField(
      state.packages,
      "CUMULATIVE_EXPENDITURE",
    ),
    tenderEstimate: sumPackageField(state.packages, "TENDER_ESTIMATE"),
  };
}

function packageState(
  packageRecord: ContractPackage,
  observations: readonly Observation[],
): PackageState {
  return {
    package: packageRecord,
    fields: resolveFields(
      observations.filter((observation) => observation.packageId === packageRecord.id),
    ),
  };
}

function resolveFields(
  observations: readonly Observation[],
): Readonly<Partial<Record<ObservationField, ResolvedField>>> {
  const grouped = new Map<ObservationField, Observation[]>();
  for (const observation of observations) {
    const group = grouped.get(observation.field) ?? [];
    group.push(observation);
    grouped.set(observation.field, group);
  }

  const result: Partial<Record<ObservationField, ResolvedField>> = {};
  for (const [field, group] of grouped) {
    const ordered = [...group].sort(comparePrecedence);
    const selected = ordered[0];
    const competing = ordered.filter(
      (candidate, index) =>
        index > 0 &&
        candidate.sourceTier === selected.sourceTier &&
        candidate.effectiveAt === selected.effectiveAt &&
        !equalJson(candidate.value, selected.value),
    );
    result[field] = { field, observation: selected, competing };
  }
  return result;
}

function comparePrecedence(left: Observation, right: Observation): number {
  return (
    left.sourceTier - right.sourceTier ||
    parseDate(right.effectiveAt) - parseDate(left.effectiveAt) ||
    parseDate(right.observedAt) - parseDate(left.observedAt) ||
    right.id.localeCompare(left.id)
  );
}

function sumPackageField(
  packages: readonly PackageState[],
  field: ObservationField,
): number | undefined {
  const values = packages
    .map((item) => item.fields[field]?.observation.value)
    .filter((value): value is number => typeof value === "number");
  if (values.length === 0) return undefined;
  return values.reduce((total, value) => total + value, 0);
}
