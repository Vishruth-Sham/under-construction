import type {
  ExtractedObservation,
  ExternalIdentifier,
  ProjectCategory,
  ProjectDiscoverySeed,
  ProjectKind,
  SourceAdapter,
  SourceDocument,
} from "./types.ts";

export interface CollectedProject {
  readonly name: string;
  readonly agency: string;
  readonly aliases?: readonly string[];
  readonly externalIds: readonly ExternalIdentifier[];
  readonly kind?: ProjectKind;
  readonly category?: ProjectCategory;
  readonly locator: string;
  readonly asOf: string;
  readonly originalCostInr?: number;
  readonly currentCostInr?: number;
  readonly tenderEstimateInr?: number;
  readonly awardValueInr?: number;
  readonly cumulativeExpenditureInr?: number;
  readonly bills?: readonly {
    readonly id: string;
    readonly valueInr: number;
    readonly effectiveAt: string;
    readonly locator: string;
    readonly notes?: string;
  }[];
  readonly payments?: readonly {
    readonly id: string;
    readonly valueInr: number;
    readonly effectiveAt: string;
    readonly locator: string;
    readonly notes?: string;
  }[];
  readonly physicalProgressPercent?: number;
  readonly originalDeadline?: string;
  readonly revisedDeadline?: string;
  readonly milestones?: readonly string[];
}

export interface CollectedProjectDataset {
  readonly schemaVersion: "project-discovery/v1";
  readonly source: SourceDocument;
  readonly projects: readonly CollectedProject[];
  readonly collection: {
    readonly collector: string;
    readonly collectedAt: string;
    readonly rawPath?: string;
    readonly transportWarnings?: readonly string[];
    readonly fetched?: number;
    readonly included?: number;
    readonly excluded?: number;
    readonly reviewed?: number;
    readonly matched?: number;
    readonly newlyCreated?: number;
    readonly review?: readonly {
      readonly locator: string;
      readonly title: string;
      readonly reason: string;
    }[];
  };
}

export class CollectedProjectAdapter
  implements SourceAdapter<CollectedProjectDataset>
{
  readonly key: string;
  readonly parserVersion: string;
  readonly discoveryLevel = "PROJECT" as const;

  constructor(key: string, parserVersion: string) {
    this.key = key;
    this.parserVersion = parserVersion;
  }

  discover(
    payload: CollectedProjectDataset,
    _source: SourceDocument,
  ): readonly ProjectDiscoverySeed[] {
    return payload.projects.map((project) => ({
      project: {
        name: project.name,
        agency: project.agency,
        aliases: project.aliases,
        externalIds: project.externalIds,
        kind: project.kind,
        category: project.category,
      },
      locator: project.locator,
    }));
  }

  extract(
    payload: CollectedProjectDataset,
    _source: SourceDocument,
  ): readonly ExtractedObservation[] {
    return payload.projects.flatMap((project) => {
      const candidate = {
        name: project.name,
        agency: project.agency,
        aliases: project.aliases,
        externalIds: project.externalIds,
        kind: project.kind,
        category: project.category,
      };
      const shared = {
        project: candidate,
        effectiveAt: project.asOf,
        locator: project.locator,
      };
      const output: ExtractedObservation[] = [];
      addNumber(
        output,
        shared,
        "ORIGINAL_SANCTIONED_COST",
        "INR",
        project.originalCostInr,
      );
      addNumber(
        output,
        shared,
        "CURRENT_SANCTIONED_COST",
        "INR",
        project.currentCostInr,
      );
      addNumber(output, shared, "TENDER_ESTIMATE", "INR", project.tenderEstimateInr);
      addNumber(output, shared, "AWARD_VALUE", "INR", project.awardValueInr);
      addNumber(
        output,
        shared,
        "CUMULATIVE_EXPENDITURE",
        "INR",
        project.cumulativeExpenditureInr,
      );
      if (project.physicalProgressPercent !== undefined) {
        output.push({
          ...shared,
          field: "PHYSICAL_PROGRESS",
          value: project.physicalProgressPercent,
          unit: "PERCENT",
          reportingMethod: "EXPLICIT_REPORTED",
        });
      }
      addDate(
        output,
        shared,
        "ORIGINAL_DEADLINE",
        project.originalDeadline,
      );
      addDate(output, shared, "REVISED_DEADLINE", project.revisedDeadline);
      for (const bill of project.bills ?? []) {
        output.push({
          ...shared,
          effectiveAt: bill.effectiveAt,
          locator: bill.locator,
          field: "BILL_VALUE",
          value: bill.valueInr,
          unit: "INR",
          notes: bill.notes ?? `Portal bill ${bill.id}`,
        });
      }
      for (const payment of project.payments ?? []) {
        output.push({
          ...shared,
          effectiveAt: payment.effectiveAt,
          locator: payment.locator,
          field: "PAYMENT",
          value: payment.valueInr,
          unit: "INR",
          notes: payment.notes ?? `Portal payment/bill ${payment.id}`,
        });
      }
      for (const milestone of project.milestones ?? []) {
        output.push({
          ...shared,
          field: "MILESTONE",
          value: milestone,
          unit: "TEXT",
        });
      }
      return output;
    });
  }
}

export function validateCollectedDataset(
  value: unknown,
): asserts value is CollectedProjectDataset {
  if (!value || typeof value !== "object") {
    throw new Error("Collected dataset must be an object");
  }
  const dataset = value as Partial<CollectedProjectDataset>;
  if (dataset.schemaVersion !== "project-discovery/v1") {
    throw new Error("Unsupported collected dataset schema");
  }
  if (!dataset.source || !Array.isArray(dataset.projects)) {
    throw new Error("Collected dataset requires source and projects");
  }
  for (const [index, project] of dataset.projects.entries()) {
    if (
      !project ||
      typeof project.name !== "string" ||
      !project.name.trim() ||
      typeof project.agency !== "string" ||
      !project.agency.trim() ||
      !Array.isArray(project.externalIds) ||
      typeof project.locator !== "string" ||
      !Number.isFinite(Date.parse(project.asOf))
    ) {
      throw new Error(`Invalid collected project at index ${index}`);
    }
  }
}

function addNumber(
  output: ExtractedObservation[],
  shared: Pick<ExtractedObservation, "project" | "effectiveAt" | "locator">,
  field:
    | "ORIGINAL_SANCTIONED_COST"
    | "CURRENT_SANCTIONED_COST"
    | "TENDER_ESTIMATE"
    | "AWARD_VALUE"
    | "CUMULATIVE_EXPENDITURE",
  unit: "INR",
  value: number | undefined,
): void {
  if (value === undefined) return;
  output.push({ ...shared, field, value, unit });
}

function addDate(
  output: ExtractedObservation[],
  shared: Pick<ExtractedObservation, "project" | "effectiveAt" | "locator">,
  field: "ORIGINAL_DEADLINE" | "REVISED_DEADLINE",
  value: string | undefined,
): void {
  if (!value) return;
  output.push({ ...shared, field, value, unit: "DATE" });
}
