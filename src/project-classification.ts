import type { ProjectCategory } from "./types.ts";

export type PhysicalWorkDecision = "INCLUDE" | "EXCLUDE" | "REVIEW";

export interface PhysicalWorkClassification {
  readonly decision: PhysicalWorkDecision;
  readonly category: ProjectCategory;
  readonly reason: string;
}

const excludedPatterns: readonly RegExp[] = [
  /\bconsult(?:ancy|ant|ing)\b/i,
  /\bdetailed project report\b|\bdpr\b/i,
  /\bmanpower\b|\bstaff(?:ing)?\b/i,
  /\binsurance\b/i,
  /\boffice (?:supply|supplies|stationery|equipment)\b/i,
  /\bvehicle hire\b|\bhiring of vehicle/i,
  /\bsoftware\b|\bdata entry\b|\bdigitization\b/i,
  /\bsecurity services?\b|\bhousekeeping\b/i,
  /\baudit(?:ing)?\b|\bfeasibility study\b|\bsurvey only\b/i,
  /\bannual maintenance contract\b|\bamc\b/i,
  /\bsupply of\b(?!.*(?:and (?:installation|laying|construction)))/i,
];

const physicalPatterns: readonly RegExp[] = [
  /\bconstruct(?:ion|ing)?\b/i,
  /\bimprov(?:ement|ements|ing)\b/i,
  /\bdevelop(?:ment|ing)\b/i,
  /\bresurfac(?:e|ing)\b|\brecarpet(?:ing)?\b|\basphalt(?:ing)?\b/i,
  /\brestor(?:ation|ing)\b|\brenovat(?:ion|ing)\b|\brepair(?:s|ing)?\b/i,
  /\bwiden(?:ing)?\b/i,
  /\broads?\b|\bstreets?\b|\bbridges?\b|\bflyovers?\b|\bunderpasses?\b|\bculverts?\b|\bpotholes?\b|\bpot holes?\b/i,
  /\bdrains?\b|\bstorm water\b|\brain water\b|\bsewer(?:age)?\b|\bdesilt(?:ing)?\b/i,
  /\blakes?\b|\bponds?\b|\bwater bod(?:y|ies)\b/i,
  /\bparks?\b|\bplaygrounds?\b|\bpublic spaces?\b/i,
  /\bhospitals?\b|\bhealth cent(?:er|re)s?\b|\bclinics?\b/i,
  /\bfootpaths?\b|\bsidewalks?\b|\bpedestrian\b|\bjunctions?\b|\bskywalks?\b/i,
  /\bbuildings?\b|\bschools?\b|\bcolleges?\b|\bmarkets?\b|\bcrematoriums?\b/i,
  /\bfenc(?:e|ing)\b|\blandscap(?:e|ing)\b|\bbeautification\b/i,
  /\blaying\b|\binstallation\b|\berection\b/i,
];

export function inferProjectCategory(
  title: string,
  agency = "",
): ProjectCategory {
  const text = `${title} ${agency}`.toLowerCase();
  if (/\bmetro\b|\bbmrcl\b/.test(text)) return "METRO";
  if (/\bsuburban rail\b|\bbsrp\b|\bk-ride\b|\bkride\b/.test(text)) {
    return "SUBURBAN_RAIL";
  }
  if (/\brailway\b|\brail line\b|\bdoubling\b|\bquadrupling\b/.test(text)) {
    return "RAILWAY";
  }
  if (/\blakes?\b|\bponds?\b|\bwater bod(?:y|ies)\b|\brain water\b/.test(text)) {
    return "LAKES_WATER";
  }
  if (/\bdrains?\b|\bstorm water\b|\bsewer(?:age)?\b/.test(text)) {
    return "DRAINAGE";
  }
  if (/\bhospitals?\b|\bhealth cent(?:er|re)s?\b|\bclinics?\b/.test(text)) {
    return "HEALTH";
  }
  if (/\bparks?\b|\bplaygrounds?\b|\bpublic spaces?\b|\bplazas?\b/.test(text)) {
    return "PARKS_PUBLIC_SPACE";
  }
  if (
    /\broads?\b|\bstreets?\b|\bbridges?\b|\bflyovers?\b|\bunderpasses?\b|\bculverts?\b|\bfootpaths?\b|\bjunctions?\b|\bhighways?\b|\bpotholes?\b|\bpot holes?\b/.test(
      text,
    )
  ) {
    return "ROAD";
  }
  return "OTHER_CIVIC";
}

export function classifyPhysicalWork(
  title: string,
  agency = "",
): PhysicalWorkClassification {
  const category = inferProjectCategory(title, agency);
  const excluded = excludedPatterns.find((pattern) => pattern.test(title));
  if (excluded) {
    return {
      decision: "EXCLUDE",
      category,
      reason: `non-physical procurement pattern: ${excluded.source}`,
    };
  }
  const included = physicalPatterns.find((pattern) => pattern.test(title));
  if (included) {
    return {
      decision: "INCLUDE",
      category,
      reason: `physical work pattern: ${included.source}`,
    };
  }
  return {
    decision: "REVIEW",
    category,
    reason: "title does not deterministically describe a physical work",
  };
}
