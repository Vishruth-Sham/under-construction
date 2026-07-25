import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  CollectedProjectAdapter,
  Ledger,
  approveObservation,
  approveProjectDiscovery,
  discoverProjects,
  prepareIngestion,
  validateCollectedDataset,
  type CollectedProjectDataset,
  type LedgerData,
  type Observation,
  type ProjectDiscoveryCandidate,
} from "../src/index.ts";

interface Arguments {
  inputs: string[];
  output: string;
  reviewOutput: string;
  existing?: string;
  approveTier1: boolean;
}

interface InputReport {
  file: string;
  sourceId: string;
  contentHash: string;
  status: "IMPORTED" | "UNCHANGED";
  discovered: number;
  created: number;
  matched: number;
  observationsApproved: number;
  observationsUnchanged: number;
  observationsRejected: number;
  fetched: number;
  included: number;
  excluded: number;
  reviewed: number;
}

interface ReviewItem {
  sourceId: string;
  type: "NEW_PROJECT" | "POSSIBLE_PROJECT_MATCH" | "OBSERVATION";
  detail: unknown;
}

interface ImportReport {
  generatedAt: string;
  inputs: InputReport[];
  reviewRequired: ReviewItem[];
  totals: {
    projects: number;
    packages: number;
    observations: number;
    sources: number;
  };
}

function parseArguments(argv: string[]): Arguments {
  const result: Arguments = {
    inputs: [],
    output: "data/ledger.json",
    reviewOutput: "data/review/project-discovery-report.json",
    approveTier1: false,
  };
  const next = (index: number, flag: string): string => {
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`${flag} requires a value`);
    }
    return value;
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--input") {
      result.inputs.push(next(index, argument));
      index += 1;
    } else if (argument === "--output") {
      result.output = next(index, argument);
      index += 1;
    } else if (argument === "--review-output") {
      result.reviewOutput = next(index, argument);
      index += 1;
    } else if (argument === "--existing") {
      result.existing = next(index, argument);
      index += 1;
    } else if (argument === "--approve-tier-1") {
      result.approveTier1 = true;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  if (result.inputs.length === 0) {
    throw new Error("Provide at least one --input collected dataset.");
  }
  return result;
}

async function readDataset(file: string): Promise<CollectedProjectDataset> {
  const parsed: unknown = JSON.parse(await readFile(file, "utf8"));
  validateCollectedDataset(parsed);
  return parsed;
}

function assertLedgerShape(value: unknown): asserts value is LedgerData {
  if (!value || typeof value !== "object") {
    throw new Error("Existing ledger must be an object");
  }
  const candidate = value as Partial<LedgerData>;
  const keys: Array<keyof LedgerData> = [
    "projects",
    "packages",
    "observations",
    "sources",
    "geometries",
    "snapshots",
    "sourceMonitors",
  ];
  for (const key of keys) {
    if (!Array.isArray(candidate[key])) {
      throw new Error(`Existing ledger is missing array: ${key}`);
    }
  }
}

async function loadLedger(existing?: string): Promise<Ledger> {
  if (!existing) return new Ledger();
  const parsed: unknown = JSON.parse(await readFile(existing, "utf8"));
  assertLedgerShape(parsed);
  return new Ledger(parsed);
}

function findExistingSource(
  ledger: Ledger,
  dataset: CollectedProjectDataset,
): CollectedProjectDataset["source"] | undefined {
  const prior = ledger.data.sources.find((source) => source.id === dataset.source.id);
  if (!prior) return undefined;
  if (prior.contentHash !== dataset.source.contentHash) {
    throw new Error(
      `Source ${dataset.source.id} already exists with a different hash. ` +
        "Use a versioned source id for changed content.",
    );
  }
  return prior;
}

function queueProject(
  report: ImportReport,
  sourceId: string,
  type: ReviewItem["type"],
  candidate: ProjectDiscoveryCandidate,
): void {
  report.reviewRequired.push({ sourceId, type, detail: candidate });
}

async function main(): Promise<void> {
  const args = parseArguments(process.argv.slice(2));
  let ledger = await loadLedger(args.existing);
  const report: ImportReport = {
    generatedAt: new Date().toISOString(),
    inputs: [],
    reviewRequired: [],
    totals: { projects: 0, packages: 0, observations: 0, sources: 0 },
  };

  for (const input of args.inputs) {
    const dataset = await readDataset(input);
    const existingSource = findExistingSource(ledger, dataset);
    if (!existingSource) ledger = ledger.addSource(dataset.source);
    const adapter = new CollectedProjectAdapter(
      `collected:${dataset.source.publisher}`,
      dataset.source.parserVersion,
    );
    const discovery = discoverProjects(
      adapter,
      dataset,
      dataset.source,
      ledger.data.projects,
    );

    const approvedProjects = [];
    for (const candidate of discovery.newCandidates) {
      if (args.approveTier1 && dataset.source.tier === 1) {
        approvedProjects.push(
          approveProjectDiscovery(candidate, { createdAt: report.generatedAt }),
        );
      } else {
        queueProject(report, dataset.source.id, "NEW_PROJECT", candidate);
      }
    }
    if (approvedProjects.length > 0) {
      ledger = ledger.addProjects(approvedProjects);
    }
    const created = approvedProjects.length;
    for (const possible of discovery.possibleMatches) {
      report.reviewRequired.push({
        sourceId: dataset.source.id,
        type: "POSSIBLE_PROJECT_MATCH",
        detail: possible,
      });
    }
    for (const item of dataset.collection.review ?? []) {
      report.reviewRequired.push({
        sourceId: dataset.source.id,
        type: "NEW_PROJECT",
        detail: { classification: "AMBIGUOUS_OR_INVALID", ...item },
      });
    }

    const prepared = prepareIngestion(
      adapter,
      dataset,
      dataset.source,
      ledger.data,
    );
    const approvedObservations: Observation[] = [];
    for (const review of prepared.reconciliation.review) {
      if (args.approveTier1 && dataset.source.tier === 1) {
        approvedObservations.push(
          approveObservation(review.candidate as Observation),
        );
      } else {
        report.reviewRequired.push({
          sourceId: dataset.source.id,
          type: "OBSERVATION",
          detail: review,
        });
      }
    }
    if (approvedObservations.length > 0) {
      ledger = ledger.addObservations(approvedObservations);
    }
    const observationsApproved = approvedObservations.length;

    const observationsUnchanged =
      prepared.reconciliation.unchanged.length +
      prepared.reconciliation.duplicates.length;
    report.inputs.push({
      file: input,
      sourceId: dataset.source.id,
      contentHash: dataset.source.contentHash,
      status:
        existingSource &&
        created === 0 &&
        observationsApproved === 0 &&
        report.reviewRequired.every((item) => item.sourceId !== dataset.source.id)
          ? "UNCHANGED"
          : "IMPORTED",
      discovered:
        discovery.newCandidates.length +
        discovery.matched.length +
        discovery.possibleMatches.length,
      created,
      matched: discovery.matched.length,
      observationsApproved,
      observationsUnchanged,
      observationsRejected: prepared.reconciliation.rejected.length,
      fetched: dataset.collection.fetched ?? dataset.projects.length,
      included: dataset.collection.included ?? dataset.projects.length,
      excluded: dataset.collection.excluded ?? 0,
      reviewed:
        (dataset.collection.reviewed ?? 0) +
        discovery.possibleMatches.length,
    });
  }

  report.totals = {
    projects: ledger.data.projects.length,
    packages: ledger.data.packages.length,
    observations: ledger.data.observations.length,
    sources: ledger.data.sources.length,
  };
  await mkdir(path.dirname(args.output), { recursive: true });
  await mkdir(path.dirname(args.reviewOutput), { recursive: true });
  await writeFile(args.output, `${JSON.stringify(ledger.data, null, 2)}\n`);
  await writeFile(args.reviewOutput, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(
    `${JSON.stringify({ generatedAt: report.generatedAt, inputs: report.inputs, totals: report.totals, reviewRequired: report.reviewRequired.length }, null, 2)}\n`,
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
