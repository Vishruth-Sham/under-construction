import { createProjectMatcher, matchPackage } from "./matching.ts";
import { reconcileCandidates } from "./reconciliation.ts";
import type {
  ExtractedObservation,
  IngestionPreparationResult,
  IngestionStagingResult,
  LedgerData,
  Observation,
  SourceAdapter,
  SourceDocument,
} from "./types.ts";
import { sha256, stableStringify } from "./util.ts";

export function stageExtractedObservations(
  extractions: readonly ExtractedObservation[],
  source: SourceDocument,
  data: Pick<LedgerData, "projects" | "packages">,
): IngestionStagingResult {
  const candidates: Observation[] = [];
  const unmatchedProjects: ExtractedObservation[] = [];
  const unmatchedPackages: ExtractedObservation[] = [];
  const matchProject = createProjectMatcher(data.projects);

  for (const extraction of extractions) {
    const projectMatch = matchProject(extraction.project);
    if (
      !projectMatch.project ||
      !["EXACT_EXTERNAL_ID", "EXACT_NAME_OR_ALIAS"].includes(projectMatch.kind)
    ) {
      unmatchedProjects.push(extraction);
      continue;
    }

    let packageId: string | undefined;
    if (extraction.package) {
      const packageMatch = matchPackage(
        extraction.package,
        projectMatch.project.id,
        data.packages,
      );
      if (
        !packageMatch.package ||
        !["EXACT_EXTERNAL_ID", "EXACT_NAME_OR_ALIAS"].includes(packageMatch.kind)
      ) {
        unmatchedPackages.push(extraction);
        continue;
      }
      packageId = packageMatch.package.id;
    }

    const identity = {
      projectId: projectMatch.project.id,
      packageId,
      field: extraction.field,
      value: extraction.value,
      unit: extraction.unit,
      effectiveAt: extraction.effectiveAt,
      sourceId: source.id,
      locator: extraction.locator,
    };
    candidates.push({
      id: `obs_${sha256(stableStringify(identity)).slice(0, 24)}`,
      projectId: projectMatch.project.id,
      packageId,
      field: extraction.field,
      value: extraction.value,
      unit: extraction.unit,
      scope: packageId ? "PACKAGE" : "PROJECT",
      effectiveAt: extraction.effectiveAt,
      observedAt: source.retrievedAt,
      sourceId: source.id,
      sourceTier: source.tier,
      locator: extraction.locator,
      reviewStatus: "PENDING",
      reportingMethod: extraction.reportingMethod,
      notes: extraction.notes,
    });
  }

  return { candidates, unmatchedProjects, unmatchedPackages };
}

export function prepareIngestion<TPayload>(
  adapter: SourceAdapter<TPayload>,
  payload: TPayload,
  source: SourceDocument,
  data: Pick<
    LedgerData,
    "projects" | "packages" | "observations" | "sources"
  >,
): IngestionPreparationResult {
  if (source.parserVersion !== adapter.parserVersion) {
    throw new Error(
      `Parser version mismatch: source records ${source.parserVersion}, adapter is ${adapter.parserVersion}`,
    );
  }
  if (!data.sources.some((item) => item.id === source.id)) {
    throw new Error(`Source must be registered before ingestion: ${source.id}`);
  }

  const extracted = adapter.extract(payload, source);
  const staged = stageExtractedObservations(extracted, source, data);
  const reconciliation = reconcileCandidates(
    staged.candidates,
    data.observations.filter((item) => item.reviewStatus === "APPROVED"),
    data,
  );
  return { extracted, ...staged, reconciliation };
}
