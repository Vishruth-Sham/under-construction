import type {
  GeoJsonGeometry,
  GeometryRecord,
  LedgerData,
  Observation,
  ObservationField,
  ObservationUnit,
  Position,
  ValidationIssue,
  ValidationResult,
} from "./types.ts";
import { isIsoDateLike } from "./util.ts";

const BENGALURU_BOUNDS = {
  minLongitude: 77.2,
  maxLongitude: 78.0,
  minLatitude: 12.65,
  maxLatitude: 13.35,
} as const;

const FIELD_UNITS: Readonly<Record<ObservationField, ObservationUnit>> = {
  ORIGINAL_SANCTIONED_COST: "INR",
  CURRENT_SANCTIONED_COST: "INR",
  TENDER_ESTIMATE: "INR",
  AWARD_VALUE: "INR",
  CUMULATIVE_EXPENDITURE: "INR",
  BILL_VALUE: "INR",
  PAYMENT: "INR",
  ORIGINAL_DEADLINE: "DATE",
  REVISED_DEADLINE: "DATE",
  ACTUAL_COMPLETION: "DATE",
  WORK_ORDER_START: "DATE",
  TENDER_WORK_DURATION_DAYS: "DAYS",
  PHYSICAL_PROGRESS: "PERCENT",
  MILESTONE: "TEXT",
};

const MONEY_FIELDS = new Set<ObservationField>([
  "ORIGINAL_SANCTIONED_COST",
  "CURRENT_SANCTIONED_COST",
  "TENDER_ESTIMATE",
  "AWARD_VALUE",
  "CUMULATIVE_EXPENDITURE",
  "BILL_VALUE",
  "PAYMENT",
]);

const DATE_FIELDS = new Set<ObservationField>([
  "ORIGINAL_DEADLINE",
  "REVISED_DEADLINE",
  "ACTUAL_COMPLETION",
  "WORK_ORDER_START",
]);

export function validateObservation(
  observation: Observation,
  data?: Pick<LedgerData, "projects" | "packages" | "sources">,
): ValidationResult {
  const issues: ValidationIssue[] = [];
  requiredString(issues, "id", observation.id);
  requiredString(issues, "projectId", observation.projectId);
  requiredString(issues, "sourceId", observation.sourceId);
  requiredString(issues, "locator", observation.locator);

  if (!isIsoDateLike(observation.effectiveAt)) {
    issue(issues, "effectiveAt", "INVALID_DATE", "Must be a parseable ISO date or datetime.");
  }
  if (!isIsoDateLike(observation.observedAt)) {
    issue(issues, "observedAt", "INVALID_DATE", "Must be a parseable ISO date or datetime.");
  }
  if (
    isIsoDateLike(observation.effectiveAt) &&
    isIsoDateLike(observation.observedAt) &&
    Date.parse(observation.observedAt) < Date.parse(observation.effectiveAt)
  ) {
    issue(
      issues,
      "observedAt",
      "OBSERVED_BEFORE_EFFECTIVE",
      "Evidence cannot be observed before it became effective.",
    );
  }

  const expectedUnit = FIELD_UNITS[observation.field];
  if (observation.unit !== expectedUnit) {
    issue(
      issues,
      "unit",
      "INVALID_UNIT",
      `${observation.field} must use ${expectedUnit}, not ${observation.unit}.`,
    );
  }

  if (MONEY_FIELDS.has(observation.field)) {
    if (typeof observation.value !== "number" || !Number.isFinite(observation.value)) {
      issue(issues, "value", "INVALID_MONEY", "Financial values must be finite numbers.");
    } else if (observation.value < 0) {
      issue(issues, "value", "NEGATIVE_MONEY", "Financial values cannot be negative.");
    }
  }

  if (DATE_FIELDS.has(observation.field) && !isIsoDateLike(observation.value)) {
    issue(issues, "value", "INVALID_DATE_VALUE", "Date observations must contain a date.");
  }

  if (observation.field === "TENDER_WORK_DURATION_DAYS") {
    if (
      typeof observation.value !== "number" ||
      !Number.isInteger(observation.value) ||
      observation.value <= 0
    ) {
      issue(
        issues,
        "value",
        "INVALID_DURATION",
        "Tender work duration must be a positive whole number of days.",
      );
    }
  }

  if (observation.field === "PHYSICAL_PROGRESS") {
    if (
      typeof observation.value !== "number" ||
      !Number.isFinite(observation.value) ||
      observation.value < 0 ||
      observation.value > 100
    ) {
      issue(
        issues,
        "value",
        "INVALID_PERCENT",
        "Physical progress must be between 0 and 100.",
      );
    }
    if (observation.reportingMethod !== "EXPLICIT_REPORTED") {
      issue(
        issues,
        "reportingMethod",
        "INFERRED_PROGRESS_FORBIDDEN",
        "Physical progress must be explicitly reported by a source.",
      );
    }
  }

  if (
    observation.field === "MILESTONE" &&
    (typeof observation.value !== "string" || observation.value.trim().length === 0)
  ) {
    issue(issues, "value", "INVALID_MILESTONE", "Milestones must be non-empty text.");
  }

  if (observation.scope === "PACKAGE" && !observation.packageId) {
    issue(issues, "packageId", "PACKAGE_REQUIRED", "Package scope requires a packageId.");
  }
  if (observation.scope === "PROJECT" && observation.packageId) {
    issue(
      issues,
      "packageId",
      "PROJECT_SCOPE_PACKAGE",
      "Project-scoped observations cannot specify a packageId.",
    );
  }

  if (data) {
    const project = data.projects.find((item) => item.id === observation.projectId);
    if (!project) {
      issue(issues, "projectId", "UNKNOWN_PROJECT", "The referenced project does not exist.");
    }
    if (observation.packageId) {
      const packageRecord = data.packages.find((item) => item.id === observation.packageId);
      if (!packageRecord) {
        issue(issues, "packageId", "UNKNOWN_PACKAGE", "The referenced package does not exist.");
      } else if (packageRecord.projectId !== observation.projectId) {
        issue(
          issues,
          "packageId",
          "PACKAGE_PROJECT_MISMATCH",
          "The package belongs to another project.",
        );
      }
    }
    const source = data.sources.find((item) => item.id === observation.sourceId);
    if (!source) {
      issue(issues, "sourceId", "UNKNOWN_SOURCE", "The referenced source does not exist.");
    } else if (source.tier !== observation.sourceTier) {
      issue(
        issues,
        "sourceTier",
        "SOURCE_TIER_MISMATCH",
        "Observation sourceTier must match its source document.",
      );
    }
  }

  return { valid: issues.length === 0, issues };
}

export function validateGeometry(
  record: GeometryRecord,
  data?: Pick<LedgerData, "projects" | "packages" | "sources">,
): ValidationResult {
  const issues: ValidationIssue[] = [];
  requiredString(issues, "id", record.id);
  requiredString(issues, "projectId", record.projectId);
  requiredString(issues, "sourceId", record.sourceId);
  requiredString(issues, "boundaryVersion", record.boundaryVersion);

  if (!isIsoDateLike(record.effectiveAt)) {
    issue(issues, "effectiveAt", "INVALID_DATE", "Must be a parseable ISO date or datetime.");
  }
  if (!isIsoDateLike(record.observedAt)) {
    issue(issues, "observedAt", "INVALID_DATE", "Must be a parseable ISO date or datetime.");
  }

  if (record.spatialExtent === "GEOMETRY" && !record.geometry) {
    issue(
      issues,
      "geometry",
      "GEOMETRY_REQUIRED",
      "GEOMETRY spatial extent requires a GeoJSON geometry.",
    );
  }
  if (record.spatialExtent !== "GEOMETRY" && record.geometry) {
    issue(
      issues,
      "geometry",
      "UNEXPECTED_GEOMETRY",
      "Area-only and citywide records must not fabricate geometry.",
    );
  }
  if (record.accuracy === "AREA_ONLY" && record.spatialExtent === "GEOMETRY") {
    issue(
      issues,
      "accuracy",
      "AREA_ONLY_WITH_GEOMETRY",
      "AREA_ONLY accuracy cannot be attached to exact geometry.",
    );
  }
  if (record.spatialExtent === "AFFECTED_AREAS") {
    const places = record.corporations.length + record.wards.length + record.localities.length;
    if (places === 0) {
      issue(
        issues,
        "localities",
        "AFFECTED_AREA_REQUIRED",
        "Affected-area records need at least one corporation, ward, or locality.",
      );
    }
  }

  if (
    record.wards.length > 0 &&
    !(
      /legacy.*198|198.*legacy/i.test(record.boundaryVersion) ||
      /verified.*369|369.*verified/i.test(record.boundaryVersion)
    )
  ) {
    issue(
      issues,
      "boundaryVersion",
      "WARD_VERSION_UNVERIFIED",
      "Ward references must explicitly identify the legacy 198-ward boundary.",
    );
  }

  if (record.geometry) {
    validateGeoJson(record.geometry, issues);
  }

  if (data) {
    const project = data.projects.find((item) => item.id === record.projectId);
    if (!project) {
      issue(issues, "projectId", "UNKNOWN_PROJECT", "The referenced project does not exist.");
    }
    if (record.packageId) {
      const packageRecord = data.packages.find((item) => item.id === record.packageId);
      if (!packageRecord) {
        issue(issues, "packageId", "UNKNOWN_PACKAGE", "The referenced package does not exist.");
      } else if (packageRecord.projectId !== record.projectId) {
        issue(
          issues,
          "packageId",
          "PACKAGE_PROJECT_MISMATCH",
          "The package belongs to another project.",
        );
      }
    }
    if (!data.sources.some((item) => item.id === record.sourceId)) {
      issue(issues, "sourceId", "UNKNOWN_SOURCE", "The referenced source does not exist.");
    }
  }

  return { valid: issues.length === 0, issues };
}

function validateGeoJson(geometry: GeoJsonGeometry, issues: ValidationIssue[]): void {
  const positions = flattenPositions(geometry);
  if (geometry.type === "Point" && positions.length !== 1) {
    issue(issues, "geometry", "INVALID_POINT", "Point geometry requires one coordinate.");
  }
  if (geometry.type === "LineString" && geometry.coordinates.length < 2) {
    issue(issues, "geometry", "SHORT_LINE", "LineString requires at least two coordinates.");
  }
  if (
    geometry.type === "MultiLineString" &&
    geometry.coordinates.some((line) => line.length < 2)
  ) {
    issue(
      issues,
      "geometry",
      "SHORT_LINE",
      "Every MultiLineString segment requires at least two coordinates.",
    );
  }
  if (geometry.type === "Polygon") {
    validatePolygonRings(geometry.coordinates, "geometry.coordinates", issues);
  }
  if (geometry.type === "MultiPolygon") {
    geometry.coordinates.forEach((polygon, index) =>
      validatePolygonRings(polygon, `geometry.coordinates.${index}`, issues),
    );
  }

  positions.forEach(([longitude, latitude], index) => {
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
      issue(
        issues,
        `geometry.coordinates.${index}`,
        "NON_FINITE_COORDINATE",
        "Coordinates must be finite numbers.",
      );
    } else if (
      longitude < BENGALURU_BOUNDS.minLongitude ||
      longitude > BENGALURU_BOUNDS.maxLongitude ||
      latitude < BENGALURU_BOUNDS.minLatitude ||
      latitude > BENGALURU_BOUNDS.maxLatitude
    ) {
      issue(
        issues,
        `geometry.coordinates.${index}`,
        "OUTSIDE_BENGALURU",
        "Coordinate falls outside the configured Bengaluru validation bounds.",
      );
    }
  });
}

function flattenPositions(geometry: GeoJsonGeometry): readonly Position[] {
  switch (geometry.type) {
    case "Point":
      return [geometry.coordinates];
    case "LineString":
      return geometry.coordinates;
    case "MultiLineString":
    case "Polygon":
      return geometry.coordinates.flat();
    case "MultiPolygon":
      return geometry.coordinates.flat(2);
  }
}

function validatePolygonRings(
  rings: readonly (readonly Position[])[],
  path: string,
  issues: ValidationIssue[],
): void {
  if (rings.length === 0) {
    issue(issues, path, "EMPTY_POLYGON", "Polygon requires at least one ring.");
    return;
  }
  rings.forEach((ring, index) => {
    if (ring.length < 4) {
      issue(
        issues,
        `${path}.${index}`,
        "SHORT_RING",
        "Polygon rings require at least four coordinates.",
      );
      return;
    }
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      issue(
        issues,
        `${path}.${index}`,
        "OPEN_RING",
        "Polygon rings must be closed.",
      );
    }
  });
}

function issue(
  issues: ValidationIssue[],
  path: string,
  code: string,
  message: string,
): void {
  issues.push({ path, code, message });
}

function requiredString(
  issues: ValidationIssue[],
  path: string,
  value: unknown,
): void {
  if (typeof value !== "string" || value.trim().length === 0) {
    issue(issues, path, "REQUIRED", "A non-empty string is required.");
  }
}
