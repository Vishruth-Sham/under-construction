import { access, readdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";

async function main(): Promise<void> {
  const directory = "data/collected/live";
  const files = (await readdir(directory))
    .filter((file) => file.endsWith(".json"))
    .map((file) => path.join(directory, file))
    .sort();
  if (files.length === 0) {
    throw new Error("No successful live collector outputs were found");
  }
  await access("data/ledger.json");
  const arguments_ = [
    "--experimental-strip-types",
    "scripts/import_collected.ts",
    "--existing",
    "data/ledger.json",
    "--output",
    "data/ledger.json",
    "--review-output",
    "data/review/live-project-discovery-report.json",
    "--approve-tier-1",
    ...files.flatMap((file) => ["--input", file]),
  ];
  const child = spawn(process.execPath, arguments_, { stdio: "inherit" });
  const code = await new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (value) => resolve(value ?? 1));
  });
  if (code !== 0) throw new Error(`Live import failed with exit code ${code}`);
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.stack ?? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
