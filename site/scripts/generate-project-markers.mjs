import { readFile, writeFile } from "node:fs/promises";

const [ledgerPath, portalWardsPath, legacyWardsPath, outputPath] =
  process.argv.slice(2);

if (!ledgerPath || !portalWardsPath || !legacyWardsPath || !outputPath) {
  throw new Error(
    "Usage: generate-project-markers.mjs LEDGER PORTAL_WARDS LEGACY_WARDS OUTPUT",
  );
}

const [ledger, portalWards, legacyWards] = await Promise.all([
  readJson(ledgerPath),
  readJson(portalWardsPath),
  readJson(legacyWardsPath),
]);

const portalWardByNumber = indexWards(
  portalWards.features,
  (feature) => feature.properties?.KGISWardNo,
);
const legacyByNumber = indexWards(
  legacyWards.features,
  (feature) => feature.properties?.WARD_NO,
);
const review = [];
const features = [];
let citywideFallbacks = 0;

const manualApproximatePoints = new Map([
  [
    "bengaluru-metro-rail-construction-bangalore-metro-rail-project-phase--9fe4a4d2",
    {
      coordinates: [77.629, 12.965],
      basis:
        "City orientation point for the multi-corridor Metro Phase 2A and 2B programme.",
    },
  ],
  [
    "bengaluru-metro-rail-construction-of-bangalore-metro-rail-project-pha-89a489e1",
    {
      coordinates: [77.5946, 12.9716],
      basis:
        "City orientation point for the multi-corridor Metro Phase 2 programme.",
    },
  ],
  [
    "karnataka-rail-infrastructure-development-compan-bangalore-suburban-railway-project-372ca5a4",
    {
      coordinates: [77.574, 13.005],
      basis:
        "City orientation point for the four-corridor Bengaluru Suburban Railway programme.",
    },
  ],
  [
    "bangalore-metro-rail-corporation-limited-bmrcl-phase-3a-sarjapur-to-hebbal-04c2947e",
    {
      coordinates: [77.6885, 12.9475],
      basis:
        "Approximate midpoint between the published Sarjapur and Hebbal endpoints.",
    },
  ],
]);

for (const project of ledger.projects) {
  const wardAlias = project.aliases?.find((alias) => /^Ward\s+/i.test(alias));
  const parsedWard = wardAlias?.match(/^Ward\s+(oo?|)?(\d{1,3})/i);
  if (parsedWard) {
    const legacy = Boolean(parsedWard[1]);
    const wardNumber = Number(parsedWard[2]);
    const wardFeature = (legacy ? legacyByNumber : portalWardByNumber).get(
      wardNumber,
    );
    if (!wardFeature) {
      const orientationArea =
        portalWards.features[
          hashString(project.id) % portalWards.features.length
        ];
      const coordinates = deterministicPointInGeometry(
        orientationArea.geometry,
        project.id,
      );
      features.push(
        pointFeature(project, coordinates, {
          method: "citywide-orientation-distribution",
          basis: `The portal code ${wardAlias} does not match a mapped ward boundary, so this is a distributed citywide orientation point, not an exact work site.`,
          sourceUrls: [
            "https://accounts.bbmp.gov.in/PublicView/",
            "https://github.com/datameet/Municipal_Spatial_Data/blob/master/Bangalore/BBMP.geojson",
          ],
        }),
      );
      citywideFallbacks += 1;
      continue;
    }
    const coordinates = deterministicPointInGeometry(
      wardFeature.geometry,
      project.id,
    );
    features.push(
      pointFeature(project, coordinates, {
        method: legacy
          ? "legacy-ward-area-distribution"
          : "portal-ward-area-distribution",
        basis: `Placed within the portal-reported ${legacy ? "legacy 198-ward BBMP" : "243-ward BBMP 2022"} area ${wardNumber}; this is not an exact work site.`,
        sourceUrls: [
          "https://accounts.bbmp.gov.in/PublicView/",
          legacy
            ? "https://github.com/datameet/Municipal_Spatial_Data/blob/master/Bangalore/BBMP_oldWards.geojson"
            : "https://github.com/datameet/Municipal_Spatial_Data/blob/master/Bangalore/BBMP.geojson",
        ],
      }),
    );
    continue;
  }

  const manual = manualApproximatePoints.get(project.id);
  if (manual) {
    features.push(
      pointFeature(project, manual.coordinates, {
        method: "published-scope-orientation-point",
        basis: manual.basis,
        sourceUrls: project.externalIds.some(
          (id) => id.system === "BMRCL_PHASE",
        )
          ? ["https://english.bmrc.co.in/metro-network/"]
          : ["https://ipm.mospi.gov.in/"],
      }),
    );
  }
}

await writeFile(
  outputPath,
  `${JSON.stringify(
    {
      type: "FeatureCollection",
      metadata: {
        generatedAt: new Date().toISOString(),
        accuracy: "APPROXIMATE",
        portalBoundary: "BBMP 243-ward boundary, 2022 delimitation",
        legacyBoundary: "legacy 198-ward BBMP boundary",
        citywideFallbacks,
        unmatchedProjects: review,
      },
      features,
    },
    null,
    2,
  )}\n`,
);

console.log(
  JSON.stringify({
    projects: ledger.projects.length,
    approximateMarkers: features.length,
    citywideFallbacks,
    unmatched: review.length,
  }),
);

async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

function indexWards(features, numberFor) {
  return new Map(
    features
      .map((feature) => [Number(numberFor(feature)), feature])
      .filter(([number]) => Number.isFinite(number)),
  );
}

function pointFeature(project, coordinates, placement) {
  return {
    type: "Feature",
    id: `approx-${project.id}`,
    geometry: { type: "Point", coordinates },
    properties: {
      projectId: project.id,
      name: project.name,
      geometryAccuracy: "APPROXIMATE",
      estimationMethod: placement.method,
      estimationBasis: placement.basis,
      sourceUrls: placement.sourceUrls,
    },
  };
}

function deterministicPointInGeometry(geometry, seedText) {
  const polygons = polygonsFromGeometry(geometry);
  const polygon = polygons
    .slice()
    .sort((left, right) => polygonArea(right[0]) - polygonArea(left[0]))[0];
  if (!polygon) throw new Error(`Unsupported ward geometry: ${geometry.type}`);

  const bounds = polygon[0].reduce(
    (result, [longitude, latitude]) => ({
      minX: Math.min(result.minX, longitude),
      minY: Math.min(result.minY, latitude),
      maxX: Math.max(result.maxX, longitude),
      maxY: Math.max(result.maxY, latitude),
    }),
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
  );
  const random = mulberry32(hashString(seedText));
  for (let attempt = 0; attempt < 240; attempt += 1) {
    const point = [
      bounds.minX + random() * (bounds.maxX - bounds.minX),
      bounds.minY + random() * (bounds.maxY - bounds.minY),
    ];
    if (pointInPolygon(point, polygon)) return point;
  }
  return polygon[0][Math.abs(hashString(seedText)) % polygon[0].length];
}

function polygonsFromGeometry(geometry) {
  if (geometry.type === "Polygon") {
    return [normalizePolygon(geometry.coordinates)];
  }
  if (geometry.type === "MultiPolygon") {
    return geometry.coordinates.map(normalizePolygon);
  }
  if (geometry.type === "GeometryCollection") {
    return geometry.geometries.flatMap(polygonsFromGeometry);
  }
  return [];
}

function normalizePolygon(polygon) {
  return polygon.map((ring) =>
    ring.map(([first, second]) =>
      first >= 12 && first <= 14 && second >= 76 && second <= 79
        ? [second, first]
        : [first, second],
    ),
  );
}

function pointInPolygon(point, rings) {
  if (!pointInRing(point, rings[0])) return false;
  return !rings.slice(1).some((ring) => pointInRing(point, ring));
}

function pointInRing([x, y], ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [xi, yi] = ring[index];
    const [xj, yj] = ring[previous];
    const intersects =
      yi > y !== yj > y &&
      x < ((xj - xi) * (y - yi)) / (yj - yi || Number.EPSILON) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function polygonArea(ring) {
  let area = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const next = (index + 1) % ring.length;
    area += ring[index][0] * ring[next][1] - ring[next][0] * ring[index][1];
  }
  return Math.abs(area / 2);
}

function hashString(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed) {
  return () => {
    let value = (seed += 0x6d2b79f5);
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
