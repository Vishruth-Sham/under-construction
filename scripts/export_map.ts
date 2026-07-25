import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { buildMapExport, type LedgerData } from "../src/index.ts";

function valueAfter(flag: string, fallback?: string): string {
  const index = process.argv.indexOf(flag);
  if (index < 0) {
    if (fallback !== undefined) return fallback;
    throw new Error(`${flag} is required`);
  }
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${flag} requires a value`);
  return value;
}

async function main(): Promise<void> {
  const ledgerPath = valueAfter("--ledger", "data/ledger.json");
  const geojsonPath = valueAfter("--geojson", "data/map/projects.geojson");
  const nonGeometricPath = valueAfter(
    "--non-geometric",
    "data/map/non-geometric.json",
  );
  const asOf = valueAfter("--as-of", new Date().toISOString());
  const data = JSON.parse(await readFile(ledgerPath, "utf8")) as LedgerData;
  const map = buildMapExport(data, asOf);

  await mkdir(path.dirname(geojsonPath), { recursive: true });
  await mkdir(path.dirname(nonGeometricPath), { recursive: true });
  await writeFile(
    geojsonPath,
    `${JSON.stringify(map.featureCollection, null, 2)}\n`,
  );
  await writeFile(
    nonGeometricPath,
    `${JSON.stringify(map.nonGeometric, null, 2)}\n`,
  );
  process.stdout.write(
    `${JSON.stringify({
      features: map.featureCollection.features.length,
      nonGeometric: map.nonGeometric.length,
      geojson: geojsonPath,
    })}\n`,
  );
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.stack ?? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
