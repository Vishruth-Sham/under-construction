import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  buildCollectedDataset,
  mergeCollectorResults,
  parseBbmpPortalResponse,
  parseBbmpRows,
  partitionDateRange,
  type BbmpPortalRow,
} from "../src/index.ts";

const BASE_URL = "https://accounts.bbmp.gov.in/PublicView/";
const ENDPOINT = new URL("vss00CvStatusData.php", BASE_URL);
const PARSER_VERSION = "bbmp-live-v1";

interface Args {
  input?: string;
  output: string;
  from: string;
  to: string;
}

function parseArgs(argv: string[]): Args {
  const result: Args = {
    output: "data/collected/live/bbmp.json",
    from: "2024-04-01",
    to: new Date().toISOString().slice(0, 10),
  };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!value) throw new Error(`${flag} requires a value`);
    if (flag === "--input") result.input = value;
    else if (flag === "--output") result.output = value;
    else if (flag === "--from") result.from = value;
    else if (flag === "--to") result.to = value;
    else throw new Error(`Unknown argument: ${flag}`);
    index += 1;
  }
  return result;
}

async function fetchRows(from: string, to: string): Promise<BbmpPortalRow[]> {
  const landing = await fetch(BASE_URL);
  if (!landing.ok) {
    throw new Error(`BBMP landing page failed with HTTP ${landing.status}`);
  }
  const cookie = landing.headers.get("set-cookie")?.split(";")[0];
  if (!cookie) throw new Error("BBMP portal did not establish a public session");

  const rows = new Map<string, BbmpPortalRow>();
  for (const [partitionFrom, partitionTo] of partitionDateRange(from, to)) {
    for (const orderBy of ["1", "2"]) {
      const url = new URL(ENDPOINT);
      const parameters = {
        pAction: "LoadPaymentGridData",
        pCriteria: "%",
        pDateFrom: portalDate(partitionFrom),
        pDateTo: portalDate(partitionTo),
        pDateType: "pDT",
        pOrderBy: orderBy,
        pFinancialYearID: "-1",
        pBudgetHeadID: "-1",
        pDDOIDs: "-1",
        pWardIDs: "",
        pDateFilterYN: "true",
        pWardID: "-1",
      };
      Object.entries(parameters).forEach(([key, value]) =>
        url.searchParams.set(key, value),
      );
      const response = await fetch(url, {
        headers: { accept: "application/json, text/html", cookie },
      });
      if (!response.ok) {
        throw new Error(
          `BBMP query ${partitionFrom}..${partitionTo} failed with HTTP ${response.status}`,
        );
      }
      const text = await response.text();
      let page = parseBbmpPortalResponse(text);
      if (page.rows.length === 0 && text.trim() !== "[]") {
        throw new Error("BBMP portal returned an empty or changed response schema");
      }
      while (true) {
        for (const row of page.rows) {
          const key = `${row.wbid ?? ""}:${row.wcname ?? ""}:${row.slno ?? ""}`;
          rows.set(key, row);
        }
        if (!page.nextPage) break;
        url.searchParams.set("page", String(page.nextPage));
        url.searchParams.set("pPageNo", String(page.nextPage));
        const nextResponse = await fetch(url, {
          headers: { accept: "application/json, text/html", cookie },
        });
        if (!nextResponse.ok) {
          throw new Error(`BBMP pagination failed with HTTP ${nextResponse.status}`);
        }
        page = parseBbmpPortalResponse(await nextResponse.text());
      }
    }
  }
  return [...rows.values()];
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const retrievedAt = new Date().toISOString();
  const rows: BbmpPortalRow[] = args.input
    ? JSON.parse(await readFile(args.input, "utf8"))
    : await fetchRows(args.from, args.to);
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error("BBMP collection returned no rows; existing ledger was preserved");
  }
  const result = mergeCollectorResults(parseBbmpRows(rows));
  const rawContent = JSON.stringify(rows);
  const dataset = buildCollectedDataset({
    publisher: "BBMP Works Bill Public View",
    title: `BBMP public works activity ${args.from} to ${args.to}`,
    url: ENDPOINT.toString(),
    parserVersion: PARSER_VERSION,
    retrievedAt,
    rawContent,
    collector: "collect:bbmp",
    result,
  });
  await mkdir(path.dirname(args.output), { recursive: true });
  await writeFile(args.output, `${JSON.stringify(dataset, null, 2)}\n`);
  const { review: _review, ...summary } = dataset.collection;
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
}

function portalDate(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })
    .format(new Date(`${value}T00:00:00.000Z`))
    .replace(/ /g, "-");
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.stack ?? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
