import type {
  CandidatePackage,
  CandidateProject,
  ContractPackage,
  ExternalIdentifier,
  PackageMatch,
  Project,
  ProjectMatch,
} from "./types.ts";
import { normalizeText } from "./util.ts";

export function matchProject(
  candidate: CandidateProject,
  existingProjects: readonly Project[],
): ProjectMatch {
  return createProjectMatcher(existingProjects)(candidate);
}

export function createProjectMatcher(
  existingProjects: readonly Project[],
): (candidate: CandidateProject) => ProjectMatch {
  const externalIndex = new Map<string, Project>();
  const exactNameIndex = new Map<string, Project>();
  const agencyIndex = new Map<string, Project[]>();
  for (const project of existingProjects) {
    const agency = normalizeText(project.agency);
    for (const id of project.externalIds) {
      externalIndex.set(externalIdKey(id), project);
    }
    for (const name of [project.name, ...project.aliases]) {
      exactNameIndex.set(`${agency}:${normalizeText(name)}`, project);
    }
    agencyIndex.set(agency, [...(agencyIndex.get(agency) ?? []), project]);
  }

  return (candidate: CandidateProject): ProjectMatch => {
    const externalMatch = (candidate.externalIds ?? [])
      .map((id) => externalIndex.get(externalIdKey(id)))
      .find(Boolean);
  if (externalMatch) {
    return { kind: "EXACT_EXTERNAL_ID", project: externalMatch, score: 1 };
  }

  const candidateAgency = normalizeText(candidate.agency);
  const candidateNames = new Set(
    [candidate.name, ...(candidate.aliases ?? [])].map(normalizeText),
  );
    const exactMatch = [...candidateNames]
      .map((name) => exactNameIndex.get(`${candidateAgency}:${name}`))
      .find(Boolean);
  if (exactMatch) {
    return { kind: "EXACT_NAME_OR_ALIAS", project: exactMatch, score: 1 };
  }

    const possible = (agencyIndex.get(candidateAgency) ?? [])
    .map((project) => ({
      project,
      score: Math.max(
        ...[project.name, ...project.aliases].flatMap((existingName) =>
          [candidate.name, ...(candidate.aliases ?? [])].map((candidateName) =>
            tokenSimilarity(existingName, candidateName),
          ),
        ),
      ),
    }))
    .sort((left, right) => right.score - left.score)[0];

  if (possible && possible.score >= 0.75) {
    return { kind: "POSSIBLE_NAME", ...possible };
  }
  return { kind: "NO_MATCH", score: possible?.score ?? 0 };
  };
}

export function matchPackage(
  candidate: CandidatePackage,
  projectId: string,
  packages: readonly ContractPackage[],
): PackageMatch {
  const projectPackages = packages.filter((item) => item.projectId === projectId);
  const externalMatch = projectPackages.find((packageRecord) =>
    intersectsExternalIds(candidate.externalIds ?? [], packageRecord.externalIds),
  );
  if (externalMatch) {
    return { kind: "EXACT_EXTERNAL_ID", package: externalMatch, score: 1 };
  }

  const candidateNames = new Set(
    [candidate.name, ...(candidate.aliases ?? [])].map(normalizeText),
  );
  const exactMatch = projectPackages.find((packageRecord) =>
    [packageRecord.name, ...packageRecord.aliases]
      .map(normalizeText)
      .some((name) => candidateNames.has(name)),
  );
  if (exactMatch) {
    return { kind: "EXACT_NAME_OR_ALIAS", package: exactMatch, score: 1 };
  }

  const possible = projectPackages
    .map((packageRecord) => ({
      package: packageRecord,
      score: Math.max(
        ...[packageRecord.name, ...packageRecord.aliases].flatMap((existingName) =>
          [candidate.name, ...(candidate.aliases ?? [])].map((candidateName) =>
            tokenSimilarity(existingName, candidateName),
          ),
        ),
      ),
    }))
    .sort((left, right) => right.score - left.score)[0];

  if (possible && possible.score >= 0.75) {
    return { kind: "POSSIBLE_NAME", ...possible };
  }
  return { kind: "NO_MATCH", score: possible?.score ?? 0 };
}

function intersectsExternalIds(
  left: readonly ExternalIdentifier[],
  right: readonly ExternalIdentifier[],
): boolean {
  const keys = new Set(
    left.map(
      (item) => `${normalizeText(item.system)}:${normalizeText(item.value)}`,
    ),
  );
  return right.some((item) =>
    keys.has(`${normalizeText(item.system)}:${normalizeText(item.value)}`),
  );
}

function externalIdKey(item: ExternalIdentifier): string {
  return `${normalizeText(item.system)}:${normalizeText(item.value)}`;
}

function tokenSimilarity(left: string, right: string): number {
  const leftTokens = new Set(normalizeText(left).split(" ").filter(Boolean));
  const rightTokens = new Set(normalizeText(right).split(" ").filter(Boolean));
  if (leftTokens.size === 0 || rightTokens.size === 0) return 0;
  const intersection = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  const union = new Set([...leftTokens, ...rightTokens]).size;
  return intersection / union;
}
