import { readFile, writeFile } from "node:fs/promises";

import {
  inferProjectCategory,
  type LedgerData,
  type Project,
} from "../src/index.ts";

async function main(): Promise<void> {
  const file = process.argv[2] ?? "data/ledger.json";
  const ledger = JSON.parse(await readFile(file, "utf8")) as LedgerData;
  const projects = ledger.projects.map((project): Project => {
    const externalIds = [...project.externalIds];
    const name = project.name.toLowerCase();
    if (
      name.includes("metro rail project phase 2.") &&
      !name.includes("2a")
    ) {
      addExternalId(externalIds, "BMRCL_PHASE", "PHASE-2");
    }
    if (name.includes("phase-2a & 2b") || name.includes("phase 2a & 2b")) {
      addExternalId(externalIds, "BMRCL_PHASE", "PHASE-2A");
      addExternalId(externalIds, "BMRCL_PHASE", "PHASE-2B");
    }
    return {
      ...project,
      externalIds,
      kind: project.kind ?? "MAJOR_PROJECT",
      category:
        project.category ?? inferProjectCategory(project.name, project.agency),
    };
  });
  await writeFile(file, `${JSON.stringify({ ...ledger, projects }, null, 2)}\n`);
}

function addExternalId(
  ids: Array<{ system: string; value: string }>,
  system: string,
  value: string,
): void {
  if (!ids.some((id) => id.system === system && id.value === value)) {
    ids.push({ system, value });
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.stack ?? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
