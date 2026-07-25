import type { CollectedProject, CollectedProjectDataset } from "./collected-data.ts";
import { classifyPhysicalWork } from "./project-classification.ts";
import { sha256, stableStringify } from "./util.ts";

export interface BbmpPortalRow {
  readonly slno?: string;
  readonly wcname?: string;
  readonly wbid?: string;
  readonly nameofwork?: string;
  readonly amount?: string | number;
  readonly jobcode?: string;
  readonly remarks?: string;
  readonly brdetails?: string;
}

export interface CollectorResult {
  readonly projects: readonly CollectedProject[];
  readonly fetched: number;
  readonly included: number;
  readonly excluded: number;
  readonly reviewed: number;
  readonly review: readonly {
    locator: string;
    title: string;
    reason: string;
  }[];
}

const BBMP_JOB_NUMBER = /^(?:(?:o|r-))?\d{3}-\d{2}-\d{6}$/i;
const PORTAL_DATE = /\b\d{1,2}-[A-Za-z]{3}-\d{4}\b/g;

export function parseBbmpRows(
  rows: readonly BbmpPortalRow[],
  options: { readonly cutoff?: string } = {},
): CollectorResult {
  const cutoff = Date.parse(options.cutoff ?? "2024-04-01T00:00:00.000Z");
  const included = new Map<
    string,
    {
      project: CollectedProject;
      bills: Map<string, NonNullable<CollectedProject["bills"]>[number]>;
    }
  >();
  const review = new Map<string, CollectorResult["review"][number]>();
  const excluded = new Set<string>();

  for (const row of rows) {
    const title = cleanText(row.nameofwork ?? "");
    const rawJobNumber = cleanText(row.wcname ?? "") || firstBold(row.jobcode ?? "");
    const jobNumber = rawJobNumber.toUpperCase();
    const locator = `BBMP job ${jobNumber || "missing"}; bill ${cleanText(row.wbid ?? "") || cleanText(row.slno ?? "") || "unknown"}`;
    if (!BBMP_JOB_NUMBER.test(jobNumber)) {
      review.set(locator, {
        locator,
        title,
        reason: "missing or invalid stable BBMP job number",
      });
      continue;
    }
    if (!title) {
      review.set(locator, { locator, title, reason: "missing physical-work title" });
      continue;
    }

    const details = cleanText(row.jobcode ?? "");
    const division = extractBetween(details, "ವಿಭಾಗ :", ["ಬಜೆಟ್ :", "ಗುತ್ತಿಗೆದಾರರು :"]);
    if (!division) {
      review.set(jobNumber, { locator, title, reason: "missing BBMP agency/division" });
      continue;
    }

    const classification = classifyPhysicalWork(title, division);
    if (classification.decision === "EXCLUDE") {
      excluded.add(jobNumber);
      continue;
    }
    if (classification.decision === "REVIEW") {
      review.set(jobNumber, { locator, title, reason: classification.reason });
      continue;
    }

    const activityAt =
      latestPortalDate(row.brdetails ?? "") ??
      latestPortalDate(row.jobcode ?? "");
    if (!activityAt) {
      review.set(jobNumber, {
        locator,
        title,
        reason: "missing activity date or active status",
      });
      continue;
    }
    const explicitlyUnfinished = /\bongoing\b|\bin progress\b|\bactive\b/i.test(
      `${row.remarks ?? ""}`,
    );
    if (Date.parse(activityAt) < cutoff && !explicitlyUnfinished) {
      excluded.add(jobNumber);
      continue;
    }
    const ward = extractBetween(details, "ವಾರ್ಡ್ :", ["ವಿಭಾಗ :"]);
    const existing = included.get(jobNumber);
    const project: CollectedProject =
      existing?.project ??
      {
        name: title,
        agency: `BBMP · ${division}`,
        aliases: ward ? [`Ward ${ward}`] : [],
        externalIds: [{ system: "BBMP_JOB_NUMBER", value: jobNumber }],
        kind: "LOCAL_CIVIC_WORK",
        category: classification.category,
        locator: `BBMP Works Bill Public View; job ${jobNumber}`,
        asOf: activityAt,
        bills: [],
      };
    const bills = existing?.bills ?? new Map();
    const billId = cleanText(row.wbid ?? "") || cleanText(row.slno ?? "");
    const amount = parseMoney(row.amount);
    if (billId && amount !== undefined) {
      bills.set(billId, {
        id: billId,
        valueInr: amount,
        effectiveAt: activityAt,
        locator,
        notes: cleanText(row.brdetails ?? "") || undefined,
      });
    }
    included.set(jobNumber, {
      project: {
        ...project,
        asOf:
          Date.parse(activityAt) > Date.parse(project.asOf)
            ? activityAt
            : project.asOf,
      },
      bills,
    });
  }

  const projects = [...included.values()]
    .map(({ project, bills }) => ({
      ...project,
      bills: [...bills.values()].sort((left, right) =>
        left.id.localeCompare(right.id),
      ),
    }))
    .sort((left, right) =>
      left.externalIds[0].value.localeCompare(right.externalIds[0].value),
    );
  return {
    projects,
    fetched: rows.length,
    included: projects.length,
    excluded: excluded.size,
    reviewed: review.size,
    review: [...review.values()],
  };
}

export function partitionDateRange(from: string, to: string): [string, string][] {
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) {
    throw new Error("Collector dates must be YYYY-MM-DD");
  }
  if (start > end) throw new Error("from date must not be after to date");
  const partitions: [string, string][] = [];
  let cursor = start;
  while (cursor <= end) {
    const financialYearEnd = new Date(
      Date.UTC(
        cursor.getUTCMonth() < 3
          ? cursor.getUTCFullYear()
          : cursor.getUTCFullYear() + 1,
        2,
        31,
      ),
    );
    const partitionEnd = financialYearEnd < end ? financialYearEnd : end;
    partitions.push([isoDate(cursor), isoDate(partitionEnd)]);
    cursor = new Date(partitionEnd.getTime() + 86_400_000);
  }
  return partitions;
}

export function parseBbmpPortalResponse(text: string): {
  readonly rows: readonly BbmpPortalRow[];
  readonly nextPage?: number;
} {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) throw new Error("not an array");
    return {
      rows: parsed.filter(
        (row): row is BbmpPortalRow => Boolean(row && typeof row === "object"),
      ),
    };
  } catch {
    const rows = [...text.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].flatMap(
      (match, rowIndex) => {
        const cells = [
          ...match[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi),
        ].map((cell) => cell[1]);
        if (cells.length < 5) return [];
        return [
          {
            slno: cleanText(cells[0]) || `${rowIndex + 1}`,
            wcname: cleanText(cells[1]),
            nameofwork: cleanText(cells[2]),
            amount: cleanText(cells[3]),
            wbid: cleanText(cells[4]),
            jobcode: cells[1],
            brdetails: cells.slice(5).join(" "),
          },
        ];
      },
    );
    const nextPage = text.match(
      /(?:data-page|[?&](?:page|pPageNo))=["']?(\d+)["']?[^>]*>\s*(?:Next|›|»)/i,
    )?.[1];
    return {
      rows,
      nextPage: nextPage ? Number(nextPage) : undefined,
    };
  }
}

export interface BmrclPhaseRow {
  readonly phase?: string | number;
  readonly detail?: string;
  readonly eng_phase_name?: string;
  readonly complete_detail?: string;
  readonly noTotal?: number;
  readonly lengthTotal?: number;
  readonly projectStatus?: string;
}

export function parseBmrclPhases(
  rows: readonly BmrclPhaseRow[],
  state: "CURRENT" | "UPCOMING",
  asOf: string,
): CollectorResult {
  const projects = rows.flatMap((row) => {
    const phase = cleanText(row.eng_phase_name ?? `Phase ${row.phase ?? ""}`);
    const scope = cleanText(row.complete_detail ?? row.detail ?? "");
    if (!phase || !scope) return [];
    const phaseId = phase.replace(/\s+/g, "-").toUpperCase();
    const milestones = [
      `State: ${state === "CURRENT" ? "Current / ongoing" : "Upcoming"}`,
      Number.isFinite(row.lengthTotal)
        ? `Published length: ${formatNumber(row.lengthTotal!)} km`
        : "",
      Number.isFinite(row.noTotal)
        ? `Published station count: ${row.noTotal}`
        : "",
      row.projectStatus ? `Portal status: ${cleanText(row.projectStatus)}` : "",
    ].filter(Boolean);
    return [
      {
        name: `${phase}: ${scope}`,
        agency: "Bangalore Metro Rail Corporation Limited (BMRCL)",
        aliases: [scope, phase],
        externalIds: [{ system: "BMRCL_PHASE", value: phaseId }],
        kind: "MAJOR_PROJECT" as const,
        category: "METRO" as const,
        locator: `BMRCL ${state.toLowerCase()} project table; ${phase}`,
        asOf,
        milestones,
      },
    ];
  });
  return {
    projects,
    fetched: rows.length,
    included: projects.length,
    excluded: 0,
    reviewed: rows.length - projects.length,
    review: [],
  };
}

export function parseBmrclUpcomingHtml(
  html: string,
  asOf: string,
): CollectorResult {
  const table = extractHtmlTables(html).find((rows) =>
    rows.some((row) => row.some((cell) => /phase|ಹಂತ/i.test(cell))),
  );
  if (!table || table.length < 2) {
    return {
      projects: [],
      fetched: 0,
      included: 0,
      excluded: 0,
      reviewed: 1,
      review: [
        {
          locator: "BMRCL upcoming-projects table",
          title: "",
          reason: "expected upcoming project table was not found",
        },
      ],
    };
  }
  const rows = table
    .slice(2)
    .filter((row) => row.length >= 10)
    .map((row) => ({
      phase: row[1],
      detail: `${translateBmrclPlace(row[2])} to ${translateBmrclPlace(row[3])}`,
      eng_phase_name: normalizePhase(row[1]),
      complete_detail: `${translateBmrclPlace(row[2])} to ${translateBmrclPlace(row[3])}`,
      lengthTotal: parseNumber(row[6]),
      noTotal: parseNumber(row[9]),
      projectStatus: "Upcoming",
    }));
  return parseBmrclPhases(rows, "UPCOMING", asOf);
}

export function parseKrdclProjectTable(
  html: string,
  asOf: string,
): CollectorResult {
  const tables = extractHtmlTables(html);
  const table = tables.find((rows) =>
    rows.some((row) =>
      row.some((cell) => /package|length|cost|remarks|work name/i.test(cell)),
    ),
  );
  if (!table || table.length < 2) {
    return {
      projects: [],
      fetched: 0,
      included: 0,
      excluded: 0,
      reviewed: 1,
      review: [
        {
          locator: "KRDCL Bengaluru project table",
          title: "",
          reason: "expected project table was not found",
        },
      ],
    };
  }

  const header = table[0].map((cell) => cell.toLowerCase());
  const find = (pattern: RegExp) => header.findIndex((cell) => pattern.test(cell));
  const nameIndex = find(/work|project|road/);
  const packageIndex = find(/package|pkg/);
  const lengthIndex = find(/length/);
  const costIndex = find(/cost|amount/);
  const remarksIndex = find(/remark|status/);
  const review: CollectorResult["review"][number][] = [];
  const projects: CollectedProject[] = [];

  table.slice(1).forEach((row, index) => {
    const name = cleanText(row[nameIndex] ?? "");
    const packageId = cleanText(row[packageIndex] ?? "") || `${index + 1}`;
    if (!name) return;
    const classification = classifyPhysicalWork(name, "KRDCL");
    if (classification.decision !== "INCLUDE") {
      review.push({
        locator: `KRDCL table row ${index + 2}`,
        title: name,
        reason: classification.reason,
      });
      return;
    }
    const length = parseNumber(row[lengthIndex]);
    const costCrore = parseNumber(row[costIndex]);
    const remarks = cleanText(row[remarksIndex] ?? "");
    projects.push({
      name,
      agency: "Karnataka Road Development Corporation Limited (KRDCL)",
      aliases: [],
      externalIds: [{ system: "KRDCL_PACKAGE", value: packageId }],
      kind: "MAJOR_PROJECT",
      category: "ROAD",
      locator: `KRDCL Bengaluru project table; package ${packageId}`,
      asOf,
      currentCostInr:
        costCrore === undefined ? undefined : costCrore * 10_000_000,
      milestones: [
        length === undefined ? "" : `Published road length: ${length} km`,
        remarks,
      ].filter(Boolean),
    });
  });
  return {
    projects,
    fetched: Math.max(0, table.length - 1),
    included: projects.length,
    excluded: 0,
    reviewed: review.length,
    review,
  };
}

export function buildCollectedDataset(input: {
  readonly publisher: string;
  readonly title: string;
  readonly url: string;
  readonly parserVersion: string;
  readonly retrievedAt: string;
  readonly rawContent: string;
  readonly collector: string;
  readonly result: CollectorResult;
  readonly warnings?: readonly string[];
}): CollectedProjectDataset {
  const hash = sha256(input.rawContent);
  return {
    schemaVersion: "project-discovery/v1",
    source: {
      id: `${slug(input.publisher)}-${input.retrievedAt.slice(0, 10)}-${hash.slice(0, 12)}`,
      url: input.url,
      title: input.title,
      publisher: input.publisher,
      tier: 1,
      retrievedAt: input.retrievedAt,
      contentHash: hash,
      parserVersion: input.parserVersion,
      documentType: "JSON",
    },
    projects: input.result.projects,
    collection: {
      collector: input.collector,
      collectedAt: input.retrievedAt,
      transportWarnings: input.warnings,
      fetched: input.result.fetched,
      included: input.result.included,
      excluded: input.result.excluded,
      reviewed: input.result.reviewed,
      review: input.result.review,
    },
  };
}

export function mergeCollectorResults(
  ...results: readonly CollectorResult[]
): CollectorResult {
  const projects = new Map<string, CollectedProject>();
  const review = results.flatMap((result) => result.review);
  for (const result of results) {
    for (const project of result.projects) {
      const key = stableStringify(project.externalIds);
      projects.set(key, project);
    }
  }
  return {
    projects: [...projects.values()],
    fetched: results.reduce((sum, result) => sum + result.fetched, 0),
    included: projects.size,
    excluded: results.reduce((sum, result) => sum + result.excluded, 0),
    reviewed: review.length,
    review,
  };
}

function extractHtmlTables(html: string): string[][][] {
  return [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].map(
    (table) =>
      [...table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
        [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(
          (cell) => cleanText(cell[1]),
        ),
      ),
  );
}

function cleanText(value: string): string {
  return decodeHtml(
    value
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

function decodeHtml(value: string): string {
  return value
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#x27;|&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_match, code: string) =>
      String.fromCodePoint(Number(code)),
    )
    .replace(/\s+/g, " ")
    .trim();
}

function firstBold(html: string): string {
  return cleanText(html.match(/<b\b[^>]*>(.*?)<\/b>/i)?.[1] ?? "");
}

function extractBetween(
  text: string,
  start: string,
  ends: readonly string[],
): string {
  const startIndex = text.indexOf(start);
  if (startIndex < 0) return "";
  const valueStart = startIndex + start.length;
  const endIndexes = ends
    .map((end) => text.indexOf(end, valueStart))
    .filter((index) => index >= 0);
  const valueEnd = endIndexes.length > 0 ? Math.min(...endIndexes) : text.length;
  return text.slice(valueStart, valueEnd).trim();
}

function latestPortalDate(value: string): string | undefined {
  const dates = [...value.matchAll(PORTAL_DATE)]
    .map((match) => Date.parse(`${match[0]} 00:00:00 GMT+0530`))
    .filter(Number.isFinite);
  if (dates.length === 0) return undefined;
  return new Date(Math.max(...dates)).toISOString();
}

function parseMoney(value: string | number | undefined): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (!value) return undefined;
  const parsed = Number(value.replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseNumber(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = value.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  if (!match) return undefined;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function normalizePhase(value: string): string {
  const number = value.match(/\d+(?:[A-Za-z])?/i)?.[0];
  return number ? `Phase ${number.toUpperCase()}` : cleanText(value);
}

function translateBmrclPlace(value: string): string {
  const cleaned = cleanText(value).replace(/^\d+\.\s*/, "");
  const translations: Readonly<Record<string, string>> = {
    "ಸರ್ಜಾಪುರ": "Sarjapur",
    "ಹೆಬ್ಬಾಳ": "Hebbal",
  };
  return translations[cleaned] ?? cleaned;
}

function formatNumber(value: number): string {
  return Number(value.toFixed(3)).toString();
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}
