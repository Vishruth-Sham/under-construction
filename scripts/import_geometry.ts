import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  Ledger,
  approveGeometry,
  materializeCollectedGeometry,
  validateCollectedGeometryDataset,
  type CollectedGeometryDataset,
  type LedgerData,
} from "../src/index.ts";

function argument(flag: string): string {
  const index = process.argv.indexOf(flag);
  const value = process.argv[index + 1];
  if (index < 0 || !value || value.startsWith("--")) {
    throw new Error(`${flag} is required`);
  }
  return value;
}

function assertLedger(value: unknown): asserts value is LedgerData {
  if (!value || typeof value !== "object") throw new Error("Invalid ledger");
  const candidate = value as Partial<LedgerData>;
  for (const key of [
    "projects",
    "packages",
    "observations",
    "sources",
    "geometries",
    "snapshots",
    "sourceMonitors",
  ] as const) {
    if (!Array.isArray(candidate[key])) throw new Error(`Ledger missing ${key}`);
  }
}

async function main(): Promise<void> {
  const ledgerPath = argument("--ledger");
  const inputPath = argument("--input");
  const outputPath = argument("--output");
  const approveTier1 = process.argv.includes("--approve-tier-1");
  const ledgerData: unknown = JSON.parse(await readFile(ledgerPath, "utf8"));
  assertLedger(ledgerData);
  const datasetValue: unknown = JSON.parse(await readFile(inputPath, "utf8"));
  validateCollectedGeometryDataset(datasetValue);
  const dataset: CollectedGeometryDataset = datasetValue;
  let ledger = new Ledger(ledgerData);

  const existingSource = ledger.data.sources.find(
    (source) => source.id === dataset.source.id,
  );
  if (existingSource?.contentHash !== undefined) {
    if (existingSource.contentHash !== dataset.source.contentHash) {
      throw new Error(`Changed geometry source reused id ${dataset.source.id}`);
    }
  } else {
    ledger = ledger.addSource(dataset.source);
  }

  const review = [];
  let imported = 0;
  for (const item of dataset.geometries) {
    const candidate = materializeCollectedGeometry(
      item,
      dataset.source,
      ledger.data.projects,
    );
    if (!candidate) {
      review.push({ reason: "UNMATCHED_PROJECT", item });
      continue;
    }
    if (ledger.data.geometries.some((geometry) => geometry.id === candidate.id)) {
      continue;
    }
    if (approveTier1 && dataset.source.tier === 1) {
      ledger = ledger.addGeometry(approveGeometry(candidate));
      imported += 1;
    } else {
      review.push({ reason: "APPROVAL_REQUIRED", candidate });
    }
  }

  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(ledger.data, null, 2)}\n`);
  process.stdout.write(
    `${JSON.stringify({
      imported,
      reviewRequired: review,
      totalGeometries: ledger.data.geometries.length,
    }, null, 2)}\n`,
  );
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.stack ?? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
