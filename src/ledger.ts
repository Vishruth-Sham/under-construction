import type {
  ContractPackage,
  GeometryRecord,
  LedgerData,
  Observation,
  Project,
  Snapshot,
  SourceDocument,
  SourceMonitorState,
} from "./types.ts";
import { deepFreeze, isIsoDateLike } from "./util.ts";
import { validateGeometry, validateObservation } from "./validation.ts";

const EMPTY_DATA: LedgerData = {
  projects: [],
  packages: [],
  observations: [],
  sources: [],
  geometries: [],
  snapshots: [],
  sourceMonitors: [],
};

export class Ledger {
  readonly data: LedgerData;

  constructor(data: LedgerData = EMPTY_DATA) {
    this.data = deepFreeze({
      projects: [...data.projects],
      packages: [...data.packages],
      observations: [...data.observations],
      sources: [...data.sources],
      geometries: [...data.geometries],
      snapshots: [...data.snapshots],
      sourceMonitors: [...data.sourceMonitors],
    });
  }

  addProject(project: Project): Ledger {
    assertUnique(this.data.projects, project.id, "project");
    if (!project.name.trim() || !project.agency.trim()) {
      throw new Error("Project name and agency are required");
    }
    if (!isIsoDateLike(project.createdAt)) {
      throw new Error("Project createdAt must be a valid date");
    }
    return this.with({ projects: [...this.data.projects, deepFreeze(project)] });
  }

  addProjects(projects: readonly Project[]): Ledger {
    const ids = new Set(this.data.projects.map((project) => project.id));
    for (const project of projects) {
      if (ids.has(project.id)) throw new Error(`Duplicate project id: ${project.id}`);
      ids.add(project.id);
      if (!project.name.trim() || !project.agency.trim()) {
        throw new Error("Project name and agency are required");
      }
      if (!isIsoDateLike(project.createdAt)) {
        throw new Error("Project createdAt must be a valid date");
      }
    }
    return this.with({ projects: [...this.data.projects, ...projects] });
  }

  addPackage(packageRecord: ContractPackage): Ledger {
    assertUnique(this.data.packages, packageRecord.id, "package");
    if (!this.data.projects.some((item) => item.id === packageRecord.projectId)) {
      throw new Error(`Unknown project: ${packageRecord.projectId}`);
    }
    if (!packageRecord.name.trim() || !isIsoDateLike(packageRecord.createdAt)) {
      throw new Error("Package name and valid createdAt are required");
    }
    return this.with({
      packages: [...this.data.packages, deepFreeze(packageRecord)],
    });
  }

  addSource(source: SourceDocument): Ledger {
    assertUnique(this.data.sources, source.id, "source");
    if (!source.url.trim() || !source.title.trim() || !source.publisher.trim()) {
      throw new Error("Source URL, title, and publisher are required");
    }
    if (!isIsoDateLike(source.retrievedAt)) {
      throw new Error("Source retrievedAt must be a valid date");
    }
    if (!/^[a-f0-9]{64}$/i.test(source.contentHash)) {
      throw new Error("Source contentHash must be a SHA-256 hex digest");
    }
    return this.with({ sources: [...this.data.sources, deepFreeze(source)] });
  }

  addObservation(observation: Observation): Ledger {
    assertUnique(this.data.observations, observation.id, "observation");
    const validation = validateObservation(observation, this.data);
    if (!validation.valid) {
      throw validationError("Invalid observation", validation.issues);
    }
    return this.with({
      observations: [...this.data.observations, deepFreeze(observation)],
    });
  }

  addObservations(observations: readonly Observation[]): Ledger {
    const ids = new Set(this.data.observations.map((item) => item.id));
    for (const observation of observations) {
      if (ids.has(observation.id)) {
        throw new Error(`Duplicate observation id: ${observation.id}`);
      }
      ids.add(observation.id);
      const validation = validateObservation(observation, this.data);
      if (!validation.valid) {
        throw validationError("Invalid observation", validation.issues);
      }
    }
    return this.with({
      observations: [...this.data.observations, ...observations],
    });
  }

  addGeometry(geometry: GeometryRecord): Ledger {
    assertUnique(this.data.geometries, geometry.id, "geometry");
    const validation = validateGeometry(geometry, this.data);
    if (!validation.valid) {
      throw validationError("Invalid geometry", validation.issues);
    }
    return this.with({
      geometries: [...this.data.geometries, deepFreeze(geometry)],
    });
  }

  addSnapshot(snapshot: Snapshot): Ledger {
    assertUnique(this.data.snapshots, snapshot.id, "snapshot");
    return this.with({
      snapshots: [...this.data.snapshots, deepFreeze(snapshot)],
    });
  }

  setSourceMonitor(monitor: SourceMonitorState): Ledger {
    const withoutPrevious = this.data.sourceMonitors.filter(
      (item) => item.sourceKey !== monitor.sourceKey,
    );
    return this.with({
      sourceMonitors: [...withoutPrevious, deepFreeze(monitor)],
    });
  }

  toJSON(): LedgerData {
    return this.data;
  }

  private with(update: Partial<LedgerData>): Ledger {
    return new Ledger({ ...this.data, ...update });
  }
}

export function approveObservation(candidate: Observation): Observation {
  if (candidate.reviewStatus !== "PENDING") {
    throw new Error("Only pending observations can be approved");
  }
  return deepFreeze({ ...candidate, reviewStatus: "APPROVED" });
}

export function approveGeometry(candidate: GeometryRecord): GeometryRecord {
  if (candidate.reviewStatus !== "PENDING") {
    throw new Error("Only pending geometry can be approved");
  }
  return deepFreeze({ ...candidate, reviewStatus: "APPROVED" });
}

function assertUnique(
  records: readonly { readonly id: string }[],
  id: string,
  type: string,
): void {
  if (!id.trim()) throw new Error(`${type} id is required`);
  if (records.some((record) => record.id === id)) {
    throw new Error(`Duplicate ${type} id: ${id}`);
  }
}

function validationError(
  prefix: string,
  issues: readonly { readonly path: string; readonly message: string }[],
): Error {
  return new Error(
    `${prefix}: ${issues.map((item) => `${item.path}: ${item.message}`).join("; ")}`,
  );
}
