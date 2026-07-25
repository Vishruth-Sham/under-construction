import { readFile, writeFile } from "node:fs/promises";

import type { LedgerData } from "../src/index.ts";

async function main(): Promise<void> {
  const file = process.argv[2] ?? "data/ledger.json";
  const ledger = JSON.parse(await readFile(file, "utf8")) as LedgerData;
  const sourceIds = new Set(
    ledger.sources
      .filter((source) => source.publisher === "BBMP Works Bill Public View")
      .map((source) => source.id),
  );
  const observations = ledger.observations.filter(
    (observation) =>
      !(sourceIds.has(observation.sourceId) && observation.field === "BILL_VALUE"),
  );
  await writeFile(
    file,
    `${JSON.stringify({ ...ledger, observations }, null, 2)}\n`,
  );
  process.stdout.write(
    `Removed ${ledger.observations.length - observations.length} pre-publication BBMP bill observations with incorrectly selected activity dates.\n`,
  );
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.stack ?? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
