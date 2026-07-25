import { createProjectMatcher } from "./matching.ts";
import type {
  Project,
  ProjectDiscoveryCandidate,
  ProjectDiscoveryResult,
  ProjectDiscoverySeed,
  SourceAdapter,
  SourceDocument,
} from "./types.ts";
import {
  deepFreeze,
  normalizeText,
  sha256,
  stableStringify,
  uniqueSorted,
} from "./util.ts";
import { inferProjectCategory } from "./project-classification.ts";

/**
 * Discovers top-level projects only from sources explicitly classified as
 * PROJECT-level. Contract and bill sources are blocked from proposing projects.
 */
export function discoverProjects<TPayload>(
  adapter: SourceAdapter<TPayload>,
  payload: TPayload,
  source: SourceDocument,
  existingProjects: readonly Project[],
): ProjectDiscoveryResult {
  if (source.parserVersion !== adapter.parserVersion) {
    throw new Error(
      `Parser version mismatch: source records ${source.parserVersion}, adapter is ${adapter.parserVersion}`,
    );
  }

  const extracted = adapter.extract(payload, source);
  if (adapter.discoveryLevel === "CONTRACT") {
    return {
      extracted,
      newCandidates: [],
      matched: [],
      possibleMatches: [],
      ignoredContractRows: extracted.length,
    };
  }

  const seeds =
    adapter.discover?.(payload, source) ??
    extracted.map((item) => ({
      project: item.project,
      locator: item.locator,
    }));
  const candidates = groupCandidates(seeds, source);
  const newCandidates: ProjectDiscoveryCandidate[] = [];
  const matched: ProjectDiscoveryResult["matched"][number][] = [];
  const possibleMatches: ProjectDiscoveryResult["possibleMatches"][number][] = [];
  const matchProject = createProjectMatcher(existingProjects);

  for (const candidate of candidates) {
    const match = matchProject(candidate);
    if (
      match.project &&
      (match.kind === "EXACT_EXTERNAL_ID" ||
        match.kind === "EXACT_NAME_OR_ALIAS")
    ) {
      matched.push({ candidate, project: match.project });
    } else if (match.project && match.kind === "POSSIBLE_NAME") {
      possibleMatches.push({
        candidate,
        project: match.project,
        score: match.score,
      });
    } else {
      newCandidates.push(candidate);
    }
  }

  return {
    extracted,
    newCandidates,
    matched,
    possibleMatches,
    ignoredContractRows: 0,
  };
}

export function approveProjectDiscovery(
  candidate: ProjectDiscoveryCandidate,
  options: { readonly id?: string; readonly createdAt?: string } = {},
): Project {
  if (candidate.reviewStatus !== "PENDING") {
    throw new Error("Only pending project candidates can be approved");
  }
  const createdAt = options.createdAt ?? candidate.observedAt;
  if (!Number.isFinite(Date.parse(createdAt))) {
    throw new Error("createdAt must be a valid date");
  }
  const id =
    options.id ??
    `${slug(candidate.agency)}-${slug(candidate.name)}-${candidate.id.slice(-8)}`;

  return deepFreeze({
    id,
    name: candidate.name,
    agency: candidate.agency,
    aliases: candidate.aliases,
    externalIds: candidate.externalIds,
    kind: candidate.kind,
    category: candidate.category,
    recordStatus: "WATCHLIST",
    createdAt,
  });
}

function groupCandidates(
  seeds: readonly ProjectDiscoverySeed[],
  source: SourceDocument,
): ProjectDiscoveryCandidate[] {
  const grouped = new Map<
    string,
    {
      name: string;
      agency: string;
      aliases: Set<string>;
      externalIds: Map<string, { system: string; value: string }>;
      locators: Set<string>;
      kind: ProjectDiscoveryCandidate["kind"];
      category: ProjectDiscoveryCandidate["category"];
    }
  >();

  for (const item of seeds) {
    const externalIds = item.project.externalIds ?? [];
    const key =
      externalIds.length > 0
        ? externalIds
            .map(
              (externalId) =>
                `${normalizeText(externalId.system)}:${normalizeText(externalId.value)}`,
            )
            .sort()
            .join("|")
        : `${normalizeText(item.project.agency)}:${normalizeText(item.project.name)}`;
    const group = grouped.get(key) ?? {
      name: item.project.name.trim(),
      agency: item.project.agency.trim(),
      aliases: new Set<string>(),
      externalIds: new Map(),
      locators: new Set<string>(),
      kind: item.project.kind ?? "MAJOR_PROJECT",
      category:
        item.project.category ??
        inferProjectCategory(item.project.name, item.project.agency),
    };
    for (const alias of item.project.aliases ?? []) {
      if (alias.trim()) group.aliases.add(alias.trim());
    }
    for (const externalId of externalIds) {
      group.externalIds.set(
        `${normalizeText(externalId.system)}:${normalizeText(externalId.value)}`,
        externalId,
      );
    }
    group.locators.add(item.locator);
    grouped.set(key, group);
  }

  return [...grouped.entries()]
    .map(([key, group]) => {
      const identity = {
        sourceId: source.id,
        key,
        name: group.name,
        agency: group.agency,
      };
      return deepFreeze({
        id: `project_candidate_${sha256(stableStringify(identity)).slice(0, 20)}`,
        name: group.name,
        agency: group.agency,
        aliases: uniqueSorted(group.aliases),
        externalIds: [...group.externalIds.values()].sort((left, right) =>
          `${left.system}:${left.value}`.localeCompare(
            `${right.system}:${right.value}`,
          ),
        ),
        kind: group.kind,
        category: group.category,
        sourceId: source.id,
        sourceTier: source.tier,
        locators: uniqueSorted(group.locators),
        observedAt: source.retrievedAt,
        reviewStatus: "PENDING" as const,
      });
    })
    .sort((left, right) =>
      `${left.agency}:${left.name}`.localeCompare(`${right.agency}:${right.name}`),
    );
}

function slug(value: string): string {
  return normalizeText(value).replaceAll(" ", "-").slice(0, 48) || "project";
}
