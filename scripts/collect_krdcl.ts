import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { buildCollectedDataset, parseKrdclProjectTable } from "../src/index.ts";

const URL = "https://www.krdcl.in/en/budgetworks-blraroundroads";
const PARSER_VERSION = "krdcl-live-v1";

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const inputIndex = argv.indexOf("--input");
  const outputIndex = argv.indexOf("--output");
  const input = inputIndex >= 0 ? argv[inputIndex + 1] : undefined;
  const output =
    outputIndex >= 0
      ? argv[outputIndex + 1]
      : "data/collected/live/krdcl.json";
  const retrievedAt = new Date().toISOString();
  const html = input
    ? await readFile(input, "utf8")
    : await fetch(URL).then(async (response) => {
        if (!response.ok) throw new Error(`KRDCL project table HTTP ${response.status}`);
        return response.text();
      });
  const result = parseKrdclProjectTable(html, retrievedAt);
  if (result.projects.length === 0) {
    throw new Error(
      "KRDCL returned no identifiable Bengaluru projects; existing ledger was preserved",
    );
  }
  const dataset = buildCollectedDataset({
    publisher: "KRDCL",
    title: "KRDCL Bengaluru surrounding roads project table",
    url: URL,
    parserVersion: PARSER_VERSION,
    retrievedAt,
    rawContent: html,
    collector: "collect:krdcl",
    result,
  });
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(dataset, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(dataset.collection, null, 2)}\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.stack ?? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
