export type ISODateTime = string;
export type ISODate = string;

export type RecordStatus =
  | "TRACKED"
  | "PARTIAL"
  | "WATCHLIST"
  | "COMPLETED"
  | "ARCHIVED";

export type ProjectKind = "MAJOR_PROJECT" | "LOCAL_CIVIC_WORK";

export type ProjectCategory =
  | "METRO"
  | "SUBURBAN_RAIL"
  | "RAILWAY"
  | "ROAD"
  | "DRAINAGE"
  | "LAKES_WATER"
  | "HEALTH"
  | "PARKS_PUBLIC_SPACE"
  | "OTHER_CIVIC";

export type SourceTier = 1 | 2 | 3;
export type ReviewStatus = "PENDING" | "APPROVED" | "REJECTED" | "SUPERSEDED";
export type ObservationScope = "PROJECT" | "PACKAGE";

export type ObservationField =
  | "ORIGINAL_SANCTIONED_COST"
  | "CURRENT_SANCTIONED_COST"
  | "TENDER_ESTIMATE"
  | "AWARD_VALUE"
  | "CUMULATIVE_EXPENDITURE"
  | "BILL_VALUE"
  | "PAYMENT"
  | "ORIGINAL_DEADLINE"
  | "REVISED_DEADLINE"
  | "ACTUAL_COMPLETION"
  | "WORK_ORDER_START"
  | "TENDER_WORK_DURATION_DAYS"
  | "PHYSICAL_PROGRESS"
  | "MILESTONE";

export type ObservationUnit =
  | "INR"
  | "PERCENT"
  | "DATE"
  | "DAYS"
  | "TEXT";

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue =
  | JsonPrimitive
  | JsonValue[]
  | { readonly [key: string]: JsonValue };

export interface ExternalIdentifier {
  readonly system: string;
  readonly value: string;
}

export interface Project {
  readonly id: string;
  readonly name: string;
  readonly agency: string;
  readonly aliases: readonly string[];
  readonly externalIds: readonly ExternalIdentifier[];
  readonly kind?: ProjectKind;
  readonly category?: ProjectCategory;
  readonly recordStatus: RecordStatus;
  readonly createdAt: ISODateTime;
  readonly archivedReason?: string;
}

export interface ContractPackage {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly externalIds: readonly ExternalIdentifier[];
  readonly createdAt: ISODateTime;
}

export interface SourceDocument {
  readonly id: string;
  readonly url: string;
  readonly title: string;
  readonly publisher: string;
  readonly tier: SourceTier;
  readonly retrievedAt: ISODateTime;
  readonly publishedAt?: ISODateTime;
  readonly contentHash: string;
  readonly parserVersion: string;
  readonly documentType:
    | "JSON"
    | "HTML"
    | "PDF"
    | "GEOJSON"
    | "NEWS_REPORT"
    | "OTHER";
}

export interface Observation {
  readonly id: string;
  readonly projectId: string;
  readonly packageId?: string;
  readonly field: ObservationField;
  readonly value: JsonValue;
  readonly unit: ObservationUnit;
  readonly scope: ObservationScope;
  readonly effectiveAt: ISODateTime;
  readonly observedAt: ISODateTime;
  readonly sourceId: string;
  readonly sourceTier: SourceTier;
  readonly locator: string;
  readonly reviewStatus: ReviewStatus;
  readonly reportingMethod?: "EXPLICIT_REPORTED";
  readonly notes?: string;
}

export type Position = readonly [number, number];

export type GeoJsonGeometry =
  | { readonly type: "Point"; readonly coordinates: Position }
  | { readonly type: "LineString"; readonly coordinates: readonly Position[] }
  | {
      readonly type: "MultiLineString";
      readonly coordinates: readonly (readonly Position[])[];
    }
  | { readonly type: "Polygon"; readonly coordinates: readonly (readonly Position[])[] }
  | {
      readonly type: "MultiPolygon";
      readonly coordinates: readonly (readonly (readonly Position[])[])[];
    };

export type GeometryAccuracy =
  | "OFFICIAL"
  | "TRACED_FROM_OFFICIAL_MAP"
  | "APPROXIMATE_POINT"
  | "AREA_ONLY";

export type SpatialExtent = "GEOMETRY" | "AFFECTED_AREAS" | "CITYWIDE";

export interface GeometryRecord {
  readonly id: string;
  readonly projectId: string;
  readonly packageId?: string;
  readonly spatialExtent: SpatialExtent;
  readonly geometry?: GeoJsonGeometry;
  readonly accuracy: GeometryAccuracy;
  readonly sourceId: string;
  readonly effectiveAt: ISODateTime;
  readonly observedAt: ISODateTime;
  readonly boundaryVersion: string;
  readonly corporations: readonly string[];
  readonly wards: readonly string[];
  readonly localities: readonly string[];
  readonly reviewStatus: ReviewStatus;
}

export interface Snapshot {
  readonly id: string;
  readonly publishedAt: ISODateTime;
  readonly asOf: ISODateTime;
  readonly projectIds: readonly string[];
  readonly packageIds: readonly string[];
  readonly observationIds: readonly string[];
  readonly geometryIds: readonly string[];
  readonly sourceDocumentIds: readonly string[];
  readonly checksum: string;
}

export type SourceHealth = "HEALTHY" | "STALE" | "FAILING" | "NEVER_CHECKED";

export interface SourceMonitorState {
  readonly sourceKey: string;
  readonly cadenceDays: number;
  readonly lastCheckedAt?: ISODateTime;
  readonly lastSuccessAt?: ISODateTime;
  readonly lastChangedAt?: ISODateTime;
  readonly lastContentHash?: string;
  readonly failureCount: number;
  readonly nextDueAt?: ISODateTime;
  readonly health: SourceHealth;
  readonly lastError?: string;
}

export interface LedgerData {
  readonly projects: readonly Project[];
  readonly packages: readonly ContractPackage[];
  readonly observations: readonly Observation[];
  readonly sources: readonly SourceDocument[];
  readonly geometries: readonly GeometryRecord[];
  readonly snapshots: readonly Snapshot[];
  readonly sourceMonitors: readonly SourceMonitorState[];
}

export interface ResolvedField {
  readonly field: ObservationField;
  readonly observation: Observation;
  readonly competing: readonly Observation[];
}

export interface PackageState {
  readonly package: ContractPackage;
  readonly fields: Readonly<Partial<Record<ObservationField, ResolvedField>>>;
}

export interface ProjectState {
  readonly project: Project;
  readonly asOf: ISODateTime;
  readonly fields: Readonly<Partial<Record<ObservationField, ResolvedField>>>;
  readonly packages: readonly PackageState[];
  readonly geometry?: GeometryRecord;
  readonly hasAnyLocation: boolean;
  readonly hasSourceConflict: boolean;
}

export type AttentionFlag =
  | "OVERDUE"
  | "DEADLINE_REVISED"
  | "COST_INCREASED"
  | "PROGRESS_STALE_90D"
  | "SOURCE_CONFLICT"
  | "MISSING_BASELINE"
  | "MISSING_LOCATION";

export interface ValidationIssue {
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

export interface ValidationResult {
  readonly valid: boolean;
  readonly issues: readonly ValidationIssue[];
}

export interface CandidateProject {
  readonly name: string;
  readonly agency: string;
  readonly aliases?: readonly string[];
  readonly externalIds?: readonly ExternalIdentifier[];
  readonly kind?: ProjectKind;
  readonly category?: ProjectCategory;
}

export interface CandidatePackage {
  readonly name: string;
  readonly aliases?: readonly string[];
  readonly externalIds?: readonly ExternalIdentifier[];
}

export interface ProjectMatch {
  readonly kind:
    | "EXACT_EXTERNAL_ID"
    | "EXACT_NAME_OR_ALIAS"
    | "POSSIBLE_NAME"
    | "NO_MATCH";
  readonly project?: Project;
  readonly score: number;
}

export interface PackageMatch {
  readonly kind:
    | "EXACT_EXTERNAL_ID"
    | "EXACT_NAME_OR_ALIAS"
    | "POSSIBLE_NAME"
    | "NO_MATCH";
  readonly package?: ContractPackage;
  readonly score: number;
}

export type ReviewReason =
  | "NEW_FIELD"
  | "CHANGED_VALUE"
  | "SOURCE_CONFLICT"
  | "LOWER_TIER_REPORT";

export interface ReconciliationResult {
  readonly review: readonly {
    readonly candidate: Observation;
    readonly reason: ReviewReason;
    readonly previous?: Observation;
  }[];
  readonly duplicates: readonly Observation[];
  readonly unchanged: readonly {
    readonly candidate: Observation;
    readonly previous: Observation;
  }[];
  readonly rejected: readonly {
    readonly candidate: Observation;
    readonly issues: readonly ValidationIssue[];
  }[];
}

export interface SourceCheck {
  readonly checkedAt: ISODateTime;
  readonly success: boolean;
  readonly contentHash?: string;
  readonly error?: string;
}

export interface SnapshotDiff {
  readonly addedProjectIds: readonly string[];
  readonly removedProjectIds: readonly string[];
  readonly addedPackageIds: readonly string[];
  readonly removedPackageIds: readonly string[];
  readonly addedObservationIds: readonly string[];
  readonly removedObservationIds: readonly string[];
  readonly addedGeometryIds: readonly string[];
  readonly removedGeometryIds: readonly string[];
  readonly addedSourceDocumentIds: readonly string[];
  readonly removedSourceDocumentIds: readonly string[];
}

export interface MapFeatureProperties {
  readonly projectId: string;
  readonly packageId?: string;
  readonly name: string;
  readonly agency: string;
  readonly recordStatus: RecordStatus;
  readonly flags: readonly AttentionFlag[];
  readonly sourceId: string;
  readonly geometryAccuracy: GeometryAccuracy;
  readonly geometryAsOf: ISODateTime;
  readonly boundaryVersion: string;
  readonly corporations: readonly string[];
  readonly wards: readonly string[];
  readonly localities: readonly string[];
}

export interface MapFeature {
  readonly type: "Feature";
  readonly id: string;
  readonly geometry: GeoJsonGeometry;
  readonly properties: MapFeatureProperties;
}

export interface MapFeatureCollection {
  readonly type: "FeatureCollection";
  readonly generatedAt: ISODateTime;
  readonly features: readonly MapFeature[];
}

export interface NonGeometricMapRecord {
  readonly id: string;
  readonly projectId: string;
  readonly packageId?: string;
  readonly name: string;
  readonly agency: string;
  readonly spatialExtent: Exclude<SpatialExtent, "GEOMETRY">;
  readonly accuracy: GeometryAccuracy;
  readonly flags: readonly AttentionFlag[];
  readonly sourceId: string;
  readonly geometryAsOf: ISODateTime;
  readonly boundaryVersion: string;
  readonly corporations: readonly string[];
  readonly wards: readonly string[];
  readonly localities: readonly string[];
}

export interface MapExport {
  readonly featureCollection: MapFeatureCollection;
  readonly nonGeometric: readonly NonGeometricMapRecord[];
}

export interface ExtractedObservation {
  readonly project: CandidateProject;
  readonly package?: CandidatePackage;
  readonly field: ObservationField;
  readonly value: JsonValue;
  readonly unit: ObservationUnit;
  readonly effectiveAt: ISODateTime;
  readonly locator: string;
  readonly reportingMethod?: "EXPLICIT_REPORTED";
  readonly notes?: string;
}

export interface SourceAdapter<TPayload = unknown> {
  readonly key: string;
  readonly parserVersion: string;
  /**
   * PROJECT sources may propose new top-level projects.
   * CONTRACT sources may only enrich an already known project.
   */
  readonly discoveryLevel: "PROJECT" | "CONTRACT";
  discover?(
    payload: TPayload,
    source: SourceDocument,
  ): readonly ProjectDiscoverySeed[];
  extract(
    payload: TPayload,
    source: SourceDocument,
  ): readonly ExtractedObservation[];
}

export interface ProjectDiscoverySeed {
  readonly project: CandidateProject;
  readonly locator: string;
}

export interface ProjectDiscoveryCandidate {
  readonly id: string;
  readonly name: string;
  readonly agency: string;
  readonly aliases: readonly string[];
  readonly externalIds: readonly ExternalIdentifier[];
  readonly kind: ProjectKind;
  readonly category: ProjectCategory;
  readonly sourceId: string;
  readonly sourceTier: SourceTier;
  readonly locators: readonly string[];
  readonly observedAt: ISODateTime;
  readonly reviewStatus: "PENDING";
}

export interface ProjectDiscoveryResult {
  readonly extracted: readonly ExtractedObservation[];
  readonly newCandidates: readonly ProjectDiscoveryCandidate[];
  readonly matched: readonly {
    readonly candidate: ProjectDiscoveryCandidate;
    readonly project: Project;
  }[];
  readonly possibleMatches: readonly {
    readonly candidate: ProjectDiscoveryCandidate;
    readonly project: Project;
    readonly score: number;
  }[];
  readonly ignoredContractRows: number;
}

export interface IngestionStagingResult {
  readonly candidates: readonly Observation[];
  readonly unmatchedProjects: readonly ExtractedObservation[];
  readonly unmatchedPackages: readonly ExtractedObservation[];
}

export interface IngestionPreparationResult extends IngestionStagingResult {
  readonly extracted: readonly ExtractedObservation[];
  readonly reconciliation: ReconciliationResult;
}

export interface SourceDefinition {
  readonly key: string;
  readonly name: string;
  readonly url: string;
  readonly evidence: readonly string[];
  readonly cadenceDays: number;
  readonly tier: SourceTier;
  readonly ingestionMode: "AUTOMATED" | "STRUCTURED_EXTRACTION" | "MANUAL_REVIEW";
}

export interface PackageAggregates {
  readonly awardValue?: number;
  readonly cumulativeExpenditure?: number;
  readonly tenderEstimate?: number;
}
