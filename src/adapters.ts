import type {
  ExtractedObservation,
  SourceAdapter,
  SourceDocument,
} from "./types.ts";

const CRORE_IN_INR = 10_000_000;

export interface BbmpWorksBillRow {
  readonly wbid: string | number;
  readonly jobcode: string;
  readonly nameofwork: string;
  readonly amount: number | string;
  readonly billDate?: string;
  readonly remarks?: string;
}

export class BbmpWorksBillAdapter
  implements SourceAdapter<readonly BbmpWorksBillRow[]>
{
  readonly key = "bbmp-works-bill";
  readonly parserVersion = "1.0.0";
  readonly discoveryLevel = "CONTRACT" as const;

  extract(
    payload: readonly BbmpWorksBillRow[],
    source: SourceDocument,
  ): readonly ExtractedObservation[] {
    return payload.map((row, index) => ({
      project: {
        name: requiredText(row.nameofwork, `row ${index} nameofwork`),
        agency: "BBMP",
        externalIds: [
          {
            system: "BBMP_JOB_CODE",
            value: requiredText(row.jobcode, `row ${index} jobcode`),
          },
        ],
      },
      field: "PAYMENT",
      value: parseMoney(row.amount, `row ${index} amount`),
      unit: "INR",
      effectiveAt: row.billDate ?? source.publishedAt ?? source.retrievedAt,
      locator: `wbid=${String(row.wbid)}; row=${index + 1}`,
      notes: row.remarks,
    }));
  }
}

export interface MospiInfrastructureRow {
  readonly projectCode: string;
  readonly projectName: string;
  readonly agency: string;
  readonly asOf: string;
  readonly originalCostCrore?: number | string;
  readonly revisedCostCrore?: number | string;
  readonly expenditureCrore?: number | string;
  readonly physicalProgressPercent?: number | string;
  readonly originalCompletion?: string;
  readonly revisedCompletion?: string;
  readonly locator: string;
}

export class MospiInfrastructureAdapter
  implements SourceAdapter<readonly MospiInfrastructureRow[]>
{
  readonly key = "mospi-infrastructure";
  readonly parserVersion = "1.0.0";
  readonly discoveryLevel = "PROJECT" as const;

  extract(
    payload: readonly MospiInfrastructureRow[],
    _source: SourceDocument,
  ): readonly ExtractedObservation[] {
    return payload.flatMap((row) => {
      const project = {
        name: row.projectName,
        agency: row.agency,
        externalIds: [{ system: "MOSPI_PROJECT_CODE", value: row.projectCode }],
      };
      const shared = {
        project,
        effectiveAt: row.asOf,
        locator: row.locator,
      };
      const output: ExtractedObservation[] = [];
      addMoney(output, shared, "ORIGINAL_SANCTIONED_COST", row.originalCostCrore);
      addMoney(output, shared, "CURRENT_SANCTIONED_COST", row.revisedCostCrore);
      addMoney(output, shared, "CUMULATIVE_EXPENDITURE", row.expenditureCrore);
      if (row.physicalProgressPercent !== undefined) {
        output.push({
          ...shared,
          field: "PHYSICAL_PROGRESS",
          value: parseNumber(row.physicalProgressPercent, "physical progress"),
          unit: "PERCENT",
          reportingMethod: "EXPLICIT_REPORTED",
        });
      }
      if (row.originalCompletion) {
        output.push({
          ...shared,
          field: "ORIGINAL_DEADLINE",
          value: row.originalCompletion,
          unit: "DATE",
        });
      }
      if (row.revisedCompletion) {
        output.push({
          ...shared,
          field: "REVISED_DEADLINE",
          value: row.revisedCompletion,
          unit: "DATE",
        });
      }
      return output;
    });
  }
}

export interface EprocurementRow {
  readonly projectName: string;
  readonly packageTitle: string;
  readonly agency: string;
  readonly tenderId: string;
  readonly tenderReference?: string;
  readonly asOf: string;
  readonly estimatedTenderValueInr?: number | string;
  readonly workPeriodDays?: number | string;
  readonly locator: string;
}

export class EprocurementAdapter
  implements SourceAdapter<readonly EprocurementRow[]>
{
  readonly key = "government-eprocurement";
  readonly parserVersion = "1.0.0";
  readonly discoveryLevel = "CONTRACT" as const;

  extract(
    payload: readonly EprocurementRow[],
    _source: SourceDocument,
  ): readonly ExtractedObservation[] {
    return payload.flatMap((row) => {
      const project = { name: row.projectName, agency: row.agency };
      const packageRecord = {
        name: row.packageTitle,
        externalIds: [
          { system: "ETENDER_ID", value: row.tenderId },
          ...(row.tenderReference
            ? [{ system: "TENDER_REFERENCE", value: row.tenderReference }]
            : []),
        ],
      };
      const shared = {
        project,
        package: packageRecord,
        effectiveAt: row.asOf,
        locator: row.locator,
      };
      const output: ExtractedObservation[] = [];
      if (row.estimatedTenderValueInr !== undefined) {
        output.push({
          ...shared,
          field: "TENDER_ESTIMATE",
          value: parseMoney(row.estimatedTenderValueInr, "estimated tender value"),
          unit: "INR",
        });
      }
      if (row.workPeriodDays !== undefined) {
        output.push({
          ...shared,
          field: "TENDER_WORK_DURATION_DAYS",
          value: parseNumber(row.workPeriodDays, "work period"),
          unit: "DAYS",
          notes:
            "Tender duration only; do not derive a deadline until a work-order start is known.",
        });
      }
      return output;
    });
  }
}

export interface MonitoringReportRow {
  readonly projectName: string;
  readonly packageName?: string;
  readonly agency: string;
  readonly projectExternalId?: string;
  readonly packageExternalId?: string;
  readonly externalIdSystem?: string;
  readonly asOf: string;
  readonly physicalProgressPercent?: number | string;
  readonly expenditureInr?: number | string;
  readonly revisedDeadline?: string;
  readonly milestone?: string;
  readonly locator: string;
}

export class MonitoringReportAdapter
  implements SourceAdapter<readonly MonitoringReportRow[]>
{
  readonly key: string;
  readonly parserVersion: string;
  readonly discoveryLevel: "PROJECT" | "CONTRACT";

  constructor(
    key: string,
    parserVersion = "1.0.0",
    discoveryLevel: "PROJECT" | "CONTRACT" = "PROJECT",
  ) {
    this.key = key;
    this.parserVersion = parserVersion;
    this.discoveryLevel = discoveryLevel;
  }

  extract(
    payload: readonly MonitoringReportRow[],
    _source: SourceDocument,
  ): readonly ExtractedObservation[] {
    return payload.flatMap((row) => {
      const system = row.externalIdSystem ?? this.key.toUpperCase();
      const project = {
        name: row.projectName,
        agency: row.agency,
        externalIds: row.projectExternalId
          ? [{ system, value: row.projectExternalId }]
          : undefined,
      };
      const packageRecord = row.packageName
        ? {
            name: row.packageName,
            externalIds: row.packageExternalId
              ? [{ system, value: row.packageExternalId }]
              : undefined,
          }
        : undefined;
      const shared = {
        project,
        package: packageRecord,
        effectiveAt: row.asOf,
        locator: row.locator,
      };
      const output: ExtractedObservation[] = [];
      if (row.physicalProgressPercent !== undefined) {
        output.push({
          ...shared,
          field: "PHYSICAL_PROGRESS",
          value: parseNumber(row.physicalProgressPercent, "physical progress"),
          unit: "PERCENT",
          reportingMethod: "EXPLICIT_REPORTED",
        });
      }
      if (row.expenditureInr !== undefined) {
        output.push({
          ...shared,
          field: "CUMULATIVE_EXPENDITURE",
          value: parseMoney(row.expenditureInr, "expenditure"),
          unit: "INR",
        });
      }
      if (row.revisedDeadline) {
        output.push({
          ...shared,
          field: "REVISED_DEADLINE",
          value: row.revisedDeadline,
          unit: "DATE",
        });
      }
      if (row.milestone) {
        output.push({
          ...shared,
          field: "MILESTONE",
          value: row.milestone,
          unit: "TEXT",
        });
      }
      return output;
    });
  }
}

function addMoney(
  output: ExtractedObservation[],
  shared: Pick<ExtractedObservation, "project" | "effectiveAt" | "locator">,
  field:
    | "ORIGINAL_SANCTIONED_COST"
    | "CURRENT_SANCTIONED_COST"
    | "CUMULATIVE_EXPENDITURE",
  croreValue: number | string | undefined,
): void {
  if (croreValue === undefined) return;
  output.push({
    ...shared,
    field,
    value: parseNumber(croreValue, field) * CRORE_IN_INR,
    unit: "INR",
  });
}

function parseMoney(value: number | string, label: string): number {
  return parseNumber(value, label);
}

function parseNumber(value: number | string, label: string): number {
  const parsed =
    typeof value === "number"
      ? value
      : Number(value.replace(/[₹,\s]/g, "").trim());
  if (!Number.isFinite(parsed)) throw new Error(`Invalid ${label}: ${String(value)}`);
  return parsed;
}

function requiredText(value: string, label: string): string {
  if (!value?.trim()) throw new Error(`${label} is required`);
  return value.trim();
}
