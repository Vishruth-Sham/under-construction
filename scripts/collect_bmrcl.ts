import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  buildCollectedDataset,
  mergeCollectorResults,
  parseBmrclPhases,
  parseBmrclUpcomingHtml,
  type BmrclPhaseRow,
} from "../src/index.ts";

const NETWORK_URL = "https://english.bmrc.co.in/metro-network/";
const UPCOMING_URL = "https://english.bmrc.co.in/upcoming-projects/";
const API_BASE = "https://english.bmrc.co.in:8282/api";
const PARSER_VERSION = "bmrcl-live-v1";

interface Args {
  currentInput?: string;
  upcomingInput?: string;
  output: string;
}

function parseArgs(argv: string[]): Args {
  const result: Args = { output: "data/collected/live/bmrcl.json" };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!value) throw new Error(`${flag} requires a value`);
    if (flag === "--current-input") result.currentInput = value;
    else if (flag === "--upcoming-input") result.upcomingInput = value;
    else if (flag === "--output") result.output = value;
    else throw new Error(`Unknown argument: ${flag}`);
    index += 1;
  }
  return result;
}

async function discoverPublicApiKey(html: string): Promise<string> {
  const scripts = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map(
    (match) => new URL(match[1], NETWORK_URL).toString(),
  );
  for (const script of scripts) {
    const response = await fetch(script);
    if (!response.ok) continue;
    const source = await response.text();
    const key = source.match(/API_KEY\s*=\s*\\?["']([a-f0-9]{32})/i)?.[1];
    if (key) return key;
  }
  throw new Error("BMRCL public API configuration was not found");
}

async function fetchCurrentRows(networkHtml: string): Promise<BmrclPhaseRow[]> {
  const apiKey = await discoverPublicApiKey(networkHtml);
  const response = await fetch(
    `${API_BASE}/users/togetProjectsByPhase/get-ongoing-project/Ongoing`,
    {
      headers: {
        accept: "application/json",
        authorization: `Bearer ${apiKey}`,
      },
    },
  );
  if (!response.ok) throw new Error(`BMRCL API failed with HTTP ${response.status}`);
  const body = (await response.json()) as {
    status?: string;
    results?: BmrclPhaseRow[];
  };
  if (body.status !== "success" || !Array.isArray(body.results)) {
    throw new Error("BMRCL current-project response schema changed");
  }
  return body.results;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const retrievedAt = new Date().toISOString();
  const networkHtml = args.currentInput
    ? ""
    : await fetch(NETWORK_URL).then(async (response) => {
        if (!response.ok) throw new Error(`BMRCL network page HTTP ${response.status}`);
        return response.text();
      });
  const currentBody = args.currentInput
    ? await readFile(args.currentInput, "utf8")
    : JSON.stringify(await fetchCurrentRows(networkHtml));
  const currentParsed: unknown = JSON.parse(currentBody);
  const currentRows = Array.isArray(currentParsed)
    ? currentParsed
    : ((currentParsed as { results?: BmrclPhaseRow[] }).results ?? []);
  const upcomingHtml = args.upcomingInput
    ? await readFile(args.upcomingInput, "utf8")
    : await fetch(UPCOMING_URL).then(async (response) => {
        if (!response.ok) throw new Error(`BMRCL upcoming page HTTP ${response.status}`);
        return response.text();
      });
  const result = mergeCollectorResults(
    parseBmrclPhases(currentRows, "CURRENT", retrievedAt),
    parseBmrclUpcomingHtml(upcomingHtml, retrievedAt),
  );
  if (result.projects.length === 0) {
    throw new Error("BMRCL collection returned no projects; ledger was preserved");
  }
  const dataset = buildCollectedDataset({
    publisher: "BMRCL",
    title: "BMRCL current and upcoming project tables",
    url: NETWORK_URL,
    parserVersion: PARSER_VERSION,
    retrievedAt,
    rawContent: `${currentBody}\n${upcomingHtml}`,
    collector: "collect:bmrcl",
    result,
  });
  await mkdir(path.dirname(args.output), { recursive: true });
  await writeFile(args.output, `${JSON.stringify(dataset, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(dataset.collection, null, 2)}\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.stack ?? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
