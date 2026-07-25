"use client";

import {
  CaretDown,
  CaretRight,
  ListMagnifyingGlass,
  MagnifyingGlass,
  SpinnerGap,
  X,
} from "@phosphor-icons/react";
import * as maplibregl from "maplibre-gl";
import type {
  GeoJSONSource,
  LngLatBounds,
  Map as MapLibreMap,
} from "maplibre-gl";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

type Project = {
  id: string;
  name: string;
  agency: string;
  recordStatus: string;
  kind?: "MAJOR_PROJECT" | "LOCAL_CIVIC_WORK";
  category?:
    | "METRO"
    | "SUBURBAN_RAIL"
    | "RAILWAY"
    | "ROAD"
    | "DRAINAGE"
    | "LAKES_WATER"
    | "HEALTH"
    | "PARKS_PUBLIC_SPACE"
    | "OTHER_CIVIC";
};

type Observation = {
  id: string;
  projectId: string;
  field: string;
  value: string | number;
  unit: string;
  effectiveAt: string;
  observedAt: string;
  sourceId: string;
  locator: string;
  reviewStatus: string;
  sourceTier?: number;
  confidence?: "HIGH" | "MEDIUM" | "LOW";
};

type SourceDocument = {
  id: string;
  url: string;
  title: string;
  publisher: string;
  publishedAt?: string;
  retrievedAt: string;
};

type Ledger = {
  projects: Project[];
  observations: Observation[];
  sources: SourceDocument[];
};

type ProjectGeometry = {
  type: "Feature";
  id?: string;
  geometry: {
    type: string;
    coordinates: unknown;
  };
  properties: {
    projectId: string;
    name: string;
    localities?: string[];
    geometryAccuracy?: string;
    estimationMethod?: string;
    estimationBasis?: string;
    sourceTitle?: string;
    sourceUrls?: string[];
    projectType?: Exclude<ProjectType, "All projects">;
  };
};

type ProjectCollection = {
  type: "FeatureCollection";
  features: ProjectGeometry[];
};

type ProjectType =
  | "All projects"
  | "Metro"
  | "Suburban rail"
  | "Railways"
  | "Roads"
  | "Drainage"
  | "Lakes & water"
  | "Health"
  | "Parks & public space"
  | "Other civic";

type ProjectStatus = "On track" | "Cost increased" | "Overdue";

const projectTypes: ProjectType[] = [
  "All projects",
  "Metro",
  "Suburban rail",
  "Railways",
  "Roads",
  "Drainage",
  "Lakes & water",
  "Health",
  "Parks & public space",
  "Other civic",
];

const mapColors = {
  official: "#5b2a86",
  officialDark: "#432060",
  approximate: "#c77e1d",
  paper: "#ffffff",
} as const;

function classifyProject(project: Project): Exclude<ProjectType, "All projects"> {
  const labels: Record<
    NonNullable<Project["category"]>,
    Exclude<ProjectType, "All projects">
  > = {
    METRO: "Metro",
    SUBURBAN_RAIL: "Suburban rail",
    RAILWAY: "Railways",
    ROAD: "Roads",
    DRAINAGE: "Drainage",
    LAKES_WATER: "Lakes & water",
    HEALTH: "Health",
    PARKS_PUBLIC_SPACE: "Parks & public space",
    OTHER_CIVIC: "Other civic",
  };
  return project.category ? labels[project.category] : "Other civic";
}

function describeProject(project: Project): string {
  const name = project.name;
  const doublingCorridor = name
    .match(/^(.+?)\s+Doubling Project/i)?.[1]
    ?.replace(/\s*\[[^\]]+\]\s*$/, "")
    .trim();
  if (doublingCorridor) {
    return `Adds a second railway track along the ${doublingCorridor} corridor to increase capacity and reliability.`;
  }

  const descriptions: Record<
    NonNullable<Project["category"]>,
    string
  > = {
    METRO:
      "Expands Namma Metro with new stations and rapid-transit connections across Bengaluru.",
    SUBURBAN_RAIL:
      "Improves commuter-rail connections so residents can travel across Bengaluru more easily.",
    RAILWAY:
      "Upgrades railway infrastructure to improve capacity and reliability on this route.",
    ROAD:
      "Improves the affected road corridor for safer and smoother everyday travel.",
    DRAINAGE:
      "Improves local drainage and storm-water flow to reduce waterlogging and flooding.",
    LAKES_WATER:
      "Restores or improves local water infrastructure and the surrounding public environment.",
    HEALTH:
      "Builds or improves public health infrastructure serving residents in the area.",
    PARKS_PUBLIC_SPACE:
      "Creates or improves a park, playground or shared public space for local residents.",
    OTHER_CIVIC:
      "Builds or improves public infrastructure used by residents in the affected area.",
  };
  return project.category
    ? descriptions[project.category]
    : descriptions.OTHER_CIVIC;
}

function latestObservation(
  observations: Observation[],
  projectId: string,
  field: string,
) {
  return observations
    .filter(
      (observation) =>
        observation.projectId === projectId &&
        observation.field === field &&
        observation.reviewStatus === "APPROVED",
    )
    .sort(
      (left, right) =>
        new Date(right.effectiveAt).getTime() -
        new Date(left.effectiveAt).getTime(),
    )[0];
}

function formatCrore(observation?: Observation) {
  if (!observation || typeof observation.value !== "number") return "Not reported";
  const crore = observation.value / 10_000_000;
  return `₹${new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: crore >= 100 ? 0 : 1,
  }).format(crore)} cr`;
}

function formatCroreValue(value: number) {
  return `₹${new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 0,
  }).format(value / 10_000_000)} cr`;
}

function formatDate(observation?: Observation) {
  if (!observation || typeof observation.value !== "string") return "Not reported";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(observation.value));
}

function extendBounds(bounds: LngLatBounds, coordinates: unknown): void {
  if (
    Array.isArray(coordinates) &&
    coordinates.length >= 2 &&
    typeof coordinates[0] === "number" &&
    typeof coordinates[1] === "number"
  ) {
    bounds.extend(coordinates as [number, number]);
    return;
  }
  if (Array.isArray(coordinates)) {
    coordinates.forEach((coordinate) => extendBounds(bounds, coordinate));
  }
}

function collectCoordinatePairs(
  coordinates: unknown,
  pairs: [number, number][],
): void {
  if (
    Array.isArray(coordinates) &&
    coordinates.length >= 2 &&
    typeof coordinates[0] === "number" &&
    typeof coordinates[1] === "number"
  ) {
    pairs.push([coordinates[0], coordinates[1]]);
    return;
  }
  if (Array.isArray(coordinates)) {
    coordinates.forEach((coordinate) =>
      collectCoordinatePairs(coordinate, pairs),
    );
  }
}

function createProjectMarkers(
  collection: ProjectCollection,
  geometryAccuracy: "OFFICIAL" | "APPROXIMATE",
  projectTypesById: Map<string, Exclude<ProjectType, "All projects">>,
): ProjectCollection {
  return {
    type: "FeatureCollection",
    features: collection.features.flatMap((feature) => {
      const pairs: [number, number][] = [];
      collectCoordinatePairs(feature.geometry.coordinates, pairs);
      if (pairs.length === 0) return [];

      const longitudes = pairs.map(([longitude]) => longitude);
      const latitudes = pairs.map(([, latitude]) => latitude);
      const marker: [number, number] =
        feature.geometry.type === "Point"
          ? pairs[0]
          : [
              (Math.min(...longitudes) + Math.max(...longitudes)) / 2,
              (Math.min(...latitudes) + Math.max(...latitudes)) / 2,
            ];

      return [
        {
          type: "Feature" as const,
          id: feature.id,
          geometry: {
            type: "Point",
            coordinates: marker,
          },
          properties: {
            ...feature.properties,
            geometryAccuracy,
            projectType:
              projectTypesById.get(feature.properties.projectId) ??
              "Other civic",
          },
        },
      ];
    }),
  };
}

export default function Home() {
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [geometry, setGeometry] = useState<ProjectCollection | null>(null);
  const [estimatedGeometry, setEstimatedGeometry] =
    useState<ProjectCollection | null>(null);
  const [portalGeometry, setPortalGeometry] =
    useState<ProjectCollection | null>(null);
  const [query, setQuery] = useState("");
  const [projectType, setProjectType] =
    useState<ProjectType>("All projects");
  const [activeView, setActiveView] = useState<"map" | "analytics">("map");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(120);
  const [mapReady, setMapReady] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [analyticsAsOf] = useState(() => Date.now());
  const [leftSidebarWidth, setLeftSidebarWidth] = useState(400);
  const [detailSidebarWidth, setDetailSidebarWidth] = useState(448);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const previousProjectTypeRef = useRef<ProjectType>(projectType);
  const sidebarDragRef = useRef<{
    side: "left" | "right";
    startX: number;
    startWidth: number;
  } | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/data/ledger.json").then((response) => {
        if (!response.ok) throw new Error("Ledger unavailable");
        return response.json() as Promise<Ledger>;
      }),
      fetch("/data/projects.geojson").then((response) => {
        if (!response.ok) throw new Error("Map data unavailable");
        return response.json() as Promise<ProjectCollection>;
      }),
      fetch("/data/estimated-projects.geojson").then((response) => {
        if (!response.ok) throw new Error("Estimated map data unavailable");
        return response.json() as Promise<ProjectCollection>;
      }),
      fetch("/data/portal-projects.geojson").then((response) => {
        if (!response.ok) throw new Error("Portal map data unavailable");
        return response.json() as Promise<ProjectCollection>;
      }),
    ])
      .then(
        ([
          nextLedger,
          nextGeometry,
          nextEstimatedGeometry,
          nextPortalGeometry,
        ]) => {
        setLedger(nextLedger);
        setGeometry(nextGeometry);
        setEstimatedGeometry(nextEstimatedGeometry);
        setPortalGeometry(nextPortalGeometry);
        },
      )
      .catch(() => setLoadError(true));
  }, []);

  const projectTypesById = useMemo(
    () =>
      new Map(
        (ledger?.projects ?? []).map((project) => [
          project.id,
          classifyProject(project),
        ]),
      ),
    [ledger],
  );

  const filteredProjects = useMemo(() => {
    if (!ledger) return [];
    const cleanQuery = query.trim().toLowerCase();
    return ledger.projects.filter((project) => {
      const matchesType =
        projectType === "All projects" ||
        classifyProject(project) === projectType;
      const matchesQuery =
        cleanQuery.length === 0 ||
        `${project.name} ${project.agency}`.toLowerCase().includes(cleanQuery);
      return matchesType && matchesQuery;
    });
  }, [ledger, projectType, query]);

  const lowConfidenceProjectIds = useMemo(
    () =>
      new Set(
        (ledger?.observations ?? [])
          .filter(
            (observation) =>
              observation.confidence === "LOW" ||
              (observation.sourceTier ?? 1) >= 3,
          )
          .map((observation) => observation.projectId),
      ),
    [ledger],
  );

  const filteredIds = useMemo(
    () => new Set(filteredProjects.map((project) => project.id)),
    [filteredProjects],
  );

  const displayedProjects = useMemo(
    () => filteredProjects.slice(0, visibleLimit),
    [filteredProjects, visibleLimit],
  );

  const visibleGeometry = useMemo<ProjectCollection>(
    () => ({
      type: "FeatureCollection",
      features:
        geometry?.features.filter((feature) =>
          filteredIds.has(feature.properties.projectId),
        ) ?? [],
    }),
    [filteredIds, geometry],
  );

  const visibleEstimatedGeometry = useMemo<ProjectCollection>(
    () => ({
      type: "FeatureCollection",
      features:
        estimatedGeometry?.features.filter((feature) =>
          filteredIds.has(feature.properties.projectId),
        ) ?? [],
    }),
    [estimatedGeometry, filteredIds],
  );

  const visiblePortalGeometry = useMemo<ProjectCollection>(
    () => ({
      type: "FeatureCollection",
      features:
        portalGeometry?.features.filter((feature) =>
          filteredIds.has(feature.properties.projectId),
        ) ?? [],
    }),
    [filteredIds, portalGeometry],
  );

  const visibleProjectMarkers = useMemo<ProjectCollection>(
    () => ({
      type: "FeatureCollection",
      features: [
        ...createProjectMarkers(
          visibleGeometry,
          "OFFICIAL",
          projectTypesById,
        ).features,
        ...createProjectMarkers(
          visibleEstimatedGeometry,
          "APPROXIMATE",
          projectTypesById,
        ).features,
        ...visiblePortalGeometry.features.map((feature) => ({
          ...feature,
          properties: {
            ...feature.properties,
            projectType:
              projectTypesById.get(feature.properties.projectId) ??
              "Other civic",
          },
        })),
      ],
    }),
    [
      projectTypesById,
      visibleEstimatedGeometry,
      visibleGeometry,
      visiblePortalGeometry,
    ],
  );

  const allProjectMarkers = useMemo<ProjectCollection>(
    () => ({
      type: "FeatureCollection",
      features: [
        ...createProjectMarkers(
          geometry ?? { type: "FeatureCollection", features: [] },
          "OFFICIAL",
          projectTypesById,
        ).features,
        ...createProjectMarkers(
          estimatedGeometry ?? { type: "FeatureCollection", features: [] },
          "APPROXIMATE",
          projectTypesById,
        ).features,
        ...(portalGeometry?.features ?? []).map((feature) => ({
          ...feature,
          properties: {
            ...feature.properties,
            projectType:
              projectTypesById.get(feature.properties.projectId) ??
              "Other civic",
          },
        })),
      ],
    }),
    [estimatedGeometry, geometry, portalGeometry, projectTypesById],
  );

  useEffect(() => {
    if (
      !mapContainerRef.current ||
      !geometry ||
      !estimatedGeometry ||
      !portalGeometry ||
      !ledger ||
      mapRef.current
    ) {
      return;
    }

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [77.5946, 12.9716],
      zoom: 9.4,
      attributionControl: { compact: true },
    });

    const initialBounds = new maplibregl.LngLatBounds();
    [
      ...allProjectMarkers.features,
    ].forEach((feature) =>
      extendBounds(initialBounds, feature.geometry.coordinates),
    );
    if (!initialBounds.isEmpty()) {
      map.fitBounds(initialBounds, {
        padding: { top: 52, right: 52, bottom: 52, left: 52 },
        maxZoom: 10.5,
        duration: 0,
      });
    }

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "top-right",
    );

    map.on("load", () => {
      map.addSource("projects", {
        type: "geojson",
        data: geometry,
      });
      map.addSource("estimated-projects", {
        type: "geojson",
        data: estimatedGeometry,
      });
      map.addSource("project-dots", {
        type: "geojson",
        data: allProjectMarkers,
      });
      map.addLayer({
        id: "estimated-line-casing",
        type: "line",
        source: "estimated-projects",
        filter: ["==", ["geometry-type"], "LineString"],
        paint: {
          "line-color": mapColors.paper,
          "line-width": 7,
          "line-opacity": 0.9,
        },
      });
      map.addLayer({
        id: "estimated-lines",
        type: "line",
        source: "estimated-projects",
        filter: ["==", ["geometry-type"], "LineString"],
        paint: {
          "line-color": mapColors.approximate,
          "line-width": 3,
          "line-opacity": 0.82,
          "line-dasharray": [2, 2],
        },
      });
      map.addLayer({
        id: "project-casing",
        type: "line",
        source: "projects",
        paint: {
          "line-color": mapColors.paper,
          "line-width": 8,
          "line-opacity": 0.92,
        },
      });
      map.addLayer({
        id: "project-lines",
        type: "line",
        source: "projects",
        paint: {
          "line-color": mapColors.official,
          "line-width": 4,
          "line-opacity": 0.94,
        },
      });
      map.addLayer({
        id: "selected-line",
        type: "line",
        source: "projects",
        filter: ["==", ["get", "projectId"], ""],
        paint: {
          "line-color": mapColors.officialDark,
          "line-width": 7,
          "line-opacity": 1,
        },
      });
      map.addLayer({
        id: "selected-estimated-line",
        type: "line",
        source: "estimated-projects",
        filter: ["==", ["get", "projectId"], ""],
        paint: {
          "line-color": mapColors.officialDark,
          "line-width": 5,
          "line-opacity": 1,
          "line-dasharray": [2, 2],
        },
      });
      map.addLayer({
        id: "project-dots",
        type: "circle",
        source: "project-dots",
        paint: {
          "circle-radius": 6,
          "circle-color": [
            "match",
            ["get", "projectType"],
            "Metro",
            "#5b2a86",
            "Suburban rail",
            "#7c3aa8",
            "Railways",
            "#a03d34",
            "Roads",
            "#c77e1d",
            "Drainage",
            "#237e92",
            "Lakes & water",
            "#23877d",
            "Health",
            "#2d7e4f",
            "Parks & public space",
            "#4d7c3a",
            "#78736a",
          ],
          "circle-opacity": 0.62,
          "circle-stroke-color": mapColors.paper,
          "circle-stroke-width": 1.25,
        },
      });
      map.addLayer({
        id: "selected-project-dot",
        type: "circle",
        source: "project-dots",
        filter: ["==", ["get", "projectId"], ""],
        paint: {
          "circle-radius": 24,
          "circle-color": [
            "match",
            ["get", "projectType"],
            "Metro",
            "#5b2a86",
            "Suburban rail",
            "#7c3aa8",
            "Railways",
            "#a03d34",
            "Roads",
            "#c77e1d",
            "Drainage",
            "#237e92",
            "Lakes & water",
            "#23877d",
            "Health",
            "#2d7e4f",
            "Parks & public space",
            "#4d7c3a",
            "#78736a",
          ],
          "circle-opacity": 0.38,
          "circle-stroke-color": [
            "match",
            ["get", "projectType"],
            "Metro",
            "#5b2a86",
            "Suburban rail",
            "#7c3aa8",
            "Railways",
            "#a03d34",
            "Roads",
            "#c77e1d",
            "Drainage",
            "#237e92",
            "Lakes & water",
            "#23877d",
            "Health",
            "#2d7e4f",
            "Parks & public space",
            "#4d7c3a",
            "#78736a",
          ],
          "circle-stroke-width": 2,
        },
      });
      ["project-lines", "estimated-lines"].forEach(
        (layerId) => {
          map.on("mouseenter", layerId, () => {
            map.getCanvas().style.cursor = "pointer";
          });
          map.on("mouseleave", layerId, () => {
            map.getCanvas().style.cursor = "";
          });
          map.on("click", layerId, (event) => {
            const projectId = event.features?.[0]?.properties?.projectId;
            if (typeof projectId === "string") setSelectedId(projectId);
          });
        },
      );
      ["project-dots", "selected-project-dot"].forEach((layerId) => {
        map.on("mouseenter", layerId, () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", layerId, () => {
          map.getCanvas().style.cursor = "";
        });
        map.on("click", layerId, (event) => {
          const projectId = event.features?.[0]?.properties?.projectId;
          if (typeof projectId === "string") setSelectedId(projectId);
        });
      });

    });

    mapRef.current = map;
    setMapReady(true);
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [
    estimatedGeometry,
    geometry,
    ledger,
    portalGeometry,
    allProjectMarkers,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;
    const source = map.getSource("projects") as GeoJSONSource | undefined;
    const estimatedSource = map.getSource("estimated-projects") as
      | GeoJSONSource
      | undefined;
    const dotSource = map.getSource("project-dots") as GeoJSONSource | undefined;
    source?.setData(visibleGeometry);
    estimatedSource?.setData(visibleEstimatedGeometry);
    dotSource?.setData(visibleProjectMarkers);
  }, [
    mapReady,
    visibleEstimatedGeometry,
    visibleGeometry,
    visibleProjectMarkers,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (
      !mapReady ||
      !map ||
      previousProjectTypeRef.current === projectType
    ) {
      return;
    }
    previousProjectTypeRef.current = projectType;

    const bounds = new maplibregl.LngLatBounds();
    visibleProjectMarkers.features.forEach((feature) =>
      extendBounds(bounds, feature.geometry.coordinates),
    );
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    if (bounds.isEmpty()) {
      map.easeTo({
        center: [77.5946, 12.9716],
        zoom: 9.4,
        duration: reduceMotion ? 0 : 420,
      });
      return;
    }

    map.fitBounds(bounds, {
      padding: { top: 64, right: 64, bottom: 64, left: 64 },
      maxZoom: 10.5,
      duration: reduceMotion ? 0 : 420,
    });
  }, [mapReady, projectType, visibleProjectMarkers]);

  useEffect(() => {
    const map = mapRef.current;
    if (
      !mapReady ||
      !map ||
      !map.isStyleLoaded() ||
      !map.getLayer("selected-line")
    ) {
      return;
    }
    map.setFilter("selected-line", [
      "==",
      ["get", "projectId"],
      selectedId ?? "",
    ]);
    map.setFilter("selected-estimated-line", [
      "==",
      ["get", "projectId"],
      selectedId ?? "",
    ]);
    map.setFilter("selected-project-dot", [
      "==",
      ["get", "projectId"],
      selectedId ?? "",
    ]);
    const feature =
      geometry?.features.find(
        (item) => item.properties.projectId === selectedId,
      ) ??
      estimatedGeometry?.features.find(
        (item) => item.properties.projectId === selectedId,
      ) ??
      portalGeometry?.features.find(
        (item) => item.properties.projectId === selectedId,
      );
    if (!feature) return;
    const bounds = new maplibregl.LngLatBounds();
    extendBounds(bounds, feature.geometry.coordinates);
    if (!bounds.isEmpty()) {
      const reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      map.fitBounds(bounds, {
        padding: { top: 96, right: 72, bottom: 72, left: 72 },
        maxZoom: 12,
        duration: reduceMotion ? 0 : 420,
      });
    }
  }, [estimatedGeometry, geometry, mapReady, portalGeometry, selectedId]);

  useEffect(() => {
    mapRef.current?.resize();
  }, [activeView, detailSidebarWidth, leftSidebarWidth, selectedId]);

  const selectedProject = ledger?.projects.find(
    (project) => project.id === selectedId,
  );

  const selectedObservations = selectedProject
    ? {
        originalCost: latestObservation(
          ledger?.observations ?? [],
          selectedProject.id,
          "ORIGINAL_SANCTIONED_COST",
        ),
        currentCost: latestObservation(
          ledger?.observations ?? [],
          selectedProject.id,
          "CURRENT_SANCTIONED_COST",
        ),
        spend: latestObservation(
          ledger?.observations ?? [],
          selectedProject.id,
          "CUMULATIVE_EXPENDITURE",
        ),
        originalDeadline: latestObservation(
          ledger?.observations ?? [],
          selectedProject.id,
          "ORIGINAL_DEADLINE",
        ),
        revisedDeadline: latestObservation(
          ledger?.observations ?? [],
          selectedProject.id,
          "REVISED_DEADLINE",
        ),
        progress: latestObservation(
          ledger?.observations ?? [],
          selectedProject.id,
          "PHYSICAL_PROGRESS",
        ),
      }
    : null;

  const isSelectedDeadlineRevised = Boolean(
    selectedObservations?.originalDeadline &&
      selectedObservations.revisedDeadline &&
      String(selectedObservations.revisedDeadline.value) !==
        String(selectedObservations.originalDeadline.value),
  );
  const selectedProgressPercent = selectedObservations?.progress
    ? Number(selectedObservations.progress.value)
    : null;
  const filledProgressSegments =
    selectedProgressPercent === null
      ? 0
      : Math.round((selectedProgressPercent / 100) * 10);

  const analytics = useMemo(() => {
    const observationsByProject = new Map<string, Observation[]>();
    for (const observation of ledger?.observations ?? []) {
      if (observation.reviewStatus !== "APPROVED") continue;
      const group = observationsByProject.get(observation.projectId) ?? [];
      group.push(observation);
      observationsByProject.set(observation.projectId, group);
    }

    const latest = (projectId: string, field: string) =>
      (observationsByProject.get(projectId) ?? [])
        .filter((observation) => observation.field === field)
        .sort(
          (left, right) =>
            new Date(right.effectiveAt).getTime() -
            new Date(left.effectiveAt).getTime(),
        )[0];

    let totalApproved = 0;
    let totalSpent = 0;
    const statusCounts: Record<ProjectStatus, number> = {
      "On track": 0,
      "Cost increased": 0,
      Overdue: 0,
    };
    const now = analyticsAsOf;

    for (const project of filteredProjects) {
      const originalCost = latest(project.id, "ORIGINAL_SANCTIONED_COST");
      const currentCost =
        latest(project.id, "CURRENT_SANCTIONED_COST") ?? originalCost;
      const spent = latest(project.id, "CUMULATIVE_EXPENDITURE");
      const originalDeadline = latest(project.id, "ORIGINAL_DEADLINE");
      const currentDeadline =
        latest(project.id, "REVISED_DEADLINE") ?? originalDeadline;

      const approvedValue =
        typeof currentCost?.value === "number" ? currentCost.value : 0;
      const originalValue =
        typeof originalCost?.value === "number" ? originalCost.value : 0;
      const spentValue = typeof spent?.value === "number" ? spent.value : 0;
      totalApproved += approvedValue;
      totalSpent += spentValue;

      const deadlineValue =
        typeof currentDeadline?.value === "string"
          ? Date.parse(currentDeadline.value)
          : Number.NaN;
      const isOverdue =
        Number.isFinite(deadlineValue) && deadlineValue < now;
      const isCostIncreased =
        approvedValue > 0 &&
        originalValue > 0 &&
        approvedValue > originalValue;

      if (isOverdue) {
        statusCounts.Overdue += 1;
      } else if (isCostIncreased) {
        statusCounts["Cost increased"] += 1;
      } else {
        statusCounts["On track"] += 1;
      }
    }

    const totalProjects = filteredProjects.length;
    return {
      totalProjects,
      totalApproved,
      totalSpent,
      utilisedPercent:
        totalApproved > 0 ? (totalSpent / totalApproved) * 100 : 0,
      overduePercent:
        totalProjects > 0
          ? (statusCounts.Overdue / totalProjects) * 100
          : 0,
      statusCounts,
    };
  }, [analyticsAsOf, filteredProjects, ledger]);

  function clearFilters() {
    setQuery("");
    setProjectType("All projects");
    setVisibleLimit(120);
  }

  function clampSidebarWidth(side: "left" | "right", width: number) {
    return side === "left"
      ? Math.min(560, Math.max(320, width))
      : Math.min(640, Math.max(360, width));
  }

  function beginSidebarResize(
    side: "left" | "right",
    event: ReactPointerEvent<HTMLDivElement>,
  ) {
    if (window.innerWidth < 960) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    sidebarDragRef.current = {
      side,
      startX: event.clientX,
      startWidth:
        side === "left" ? leftSidebarWidth : detailSidebarWidth,
    };
  }

  function continueSidebarResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = sidebarDragRef.current;
    if (!drag) return;
    const delta = event.clientX - drag.startX;
    const nextWidth = clampSidebarWidth(
      drag.side,
      drag.startWidth + (drag.side === "left" ? delta : -delta),
    );
    if (drag.side === "left") {
      setLeftSidebarWidth(nextWidth);
    } else {
      setDetailSidebarWidth(nextWidth);
    }
  }

  function finishSidebarResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    sidebarDragRef.current = null;
  }

  function resizeSidebarWithKeyboard(
    side: "left" | "right",
    event: ReactKeyboardEvent<HTMLDivElement>,
  ) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const direction = event.key === "ArrowRight" ? 1 : -1;
    if (side === "left") {
      setLeftSidebarWidth((width) =>
        clampSidebarWidth(side, width + direction * 16),
      );
    } else {
      setDetailSidebarWidth((width) =>
        clampSidebarWidth(side, width - direction * 16),
      );
    }
  }

  return (
    <main
      className="app"
      style={
        {
          "--left-sidebar-width": `${leftSidebarWidth}px`,
          "--detail-sidebar-width": `${detailSidebarWidth}px`,
        } as CSSProperties
      }
    >
      <header className="topbar">
        <a className="brand" href="#" aria-label="Under Construction home">
          <span className="brand-mark" aria-hidden="true">
            UC
          </span>
          <span className="brand-copy">
            <span className="brand-title">Under Construction</span>
            <span className="brand-subtitle">
              Bengaluru infrastructure tracker
            </span>
          </span>
        </a>
        <p className="updated-date">
          Last updated <strong className="num">26 Jul 2026</strong>
        </p>
      </header>

      <nav className="view-tabs" aria-label="Project views">
        <button
          type="button"
          data-active={activeView === "map"}
          aria-current={activeView === "map" ? "page" : undefined}
          onClick={() => setActiveView("map")}
        >
          Map
        </button>
        <button
          type="button"
          data-active={activeView === "analytics"}
          aria-current={activeView === "analytics" ? "page" : undefined}
          onClick={() => setActiveView("analytics")}
        >
          Analytics
        </button>
      </nav>

      <section
        className="controls"
        aria-label="Project filters"
        hidden={activeView !== "map"}
      >
        <div className="sidebar-intro">
          <h1>What’s being built around Bengaluru?</h1>
        </div>

        <label className="field">
          <span className="field-label field-label-sr">Find a project</span>
          <span
            className="field-control search-control"
            data-state={loadError ? "error" : !ledger ? "loading" : "default"}
          >
            <MagnifyingGlass size={18} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setVisibleLimit(120);
              }}
              placeholder="Metro, road, hospital…"
              aria-describedby={loadError ? "load-error" : undefined}
              aria-invalid={loadError}
            />
          </span>
          {loadError && (
            <span className="field-helper" id="load-error" aria-live="polite">
              Project data could not be loaded. Refresh to try again.
            </span>
          )}
        </label>

        <label className="field">
          <span className="field-label">Project type</span>
          <span className="field-control">
            <select
              value={projectType}
              onChange={(event) => {
                setProjectType(event.target.value as ProjectType);
                setSelectedId(null);
                setVisibleLimit(120);
              }}
              aria-label="Filter by project type"
            >
              {projectTypes.map((type) => (
                <option value={type} key={type}>
                  {type}
                </option>
              ))}
            </select>
            <CaretDown className="chevron" size={16} aria-hidden="true" />
          </span>
        </label>
      </section>

      <section
        className="map-shell"
        data-detail-open={Boolean(selectedProject)}
        hidden={activeView !== "map"}
      >
        <div
          className="map"
          ref={mapContainerRef}
          role="application"
          aria-label="Interactive map of Bengaluru public projects"
        />
        {!mapReady && !loadError && (
          <div className="map-loading" role="status">
            <SpinnerGap size={20} aria-hidden="true" />
            Loading project map…
          </div>
        )}
      </section>

      <section
        className="project-panel"
        aria-label="Public projects"
        hidden={activeView !== "map"}
      >
        <div className="project-list-wrap">
          {filteredProjects.length > 0 ? (
            <ul className="project-list">
              {displayedProjects.map((project) => {
                return (
                  <li
                    className="project-row"
                    data-selected={selectedId === project.id}
                    data-project-type={classifyProject(project)}
                    key={project.id}
                  >
                    <button
                      className="project-button"
                      type="button"
                      onClick={() => setSelectedId(project.id)}
                      aria-expanded={selectedId === project.id}
                    >
                      <span className="project-name">{project.name}</span>
                      <CaretRight size={18} aria-hidden="true" />
                      <span className="project-agency">{project.agency}</span>
                      {lowConfidenceProjectIds.has(project.id) && (
                        <span className="tag">Unverified</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="empty">
              <ListMagnifyingGlass size={28} aria-hidden="true" />
              <strong>No projects match these filters.</strong>
              <span>Try another project type or clear your search.</span>
              <button
                className="reset-button"
                type="button"
                onClick={clearFilters}
              >
                Clear filters
              </button>
            </div>
          )}
          {displayedProjects.length < filteredProjects.length && (
            <div className="load-more-wrap">
              <button
                className="load-more-button"
                type="button"
                onClick={() => setVisibleLimit((limit) => limit + 120)}
              >
                Show more projects
              </button>
            </div>
          )}
        </div>
      </section>

      <div
        className="sidebar-resizer sidebar-resizer-left"
        hidden={activeView !== "map"}
        role="separator"
        tabIndex={0}
        aria-label="Resize project list"
        aria-orientation="vertical"
        aria-valuemin={320}
        aria-valuemax={560}
        aria-valuenow={leftSidebarWidth}
        onPointerDown={(event) => beginSidebarResize("left", event)}
        onPointerMove={continueSidebarResize}
        onPointerUp={finishSidebarResize}
        onPointerCancel={finishSidebarResize}
        onKeyDown={(event) => resizeSidebarWithKeyboard("left", event)}
      >
        <span aria-hidden="true" />
      </div>

      {activeView === "map" && selectedProject && selectedObservations && (
        <>
          <button
            className="detail-backdrop"
            type="button"
            aria-label="Close project details"
            onClick={() => setSelectedId(null)}
          />
          <div
            className="sidebar-resizer sidebar-resizer-right"
            role="separator"
            tabIndex={0}
            aria-label="Resize project details"
            aria-orientation="vertical"
            aria-valuemin={360}
            aria-valuemax={640}
            aria-valuenow={detailSidebarWidth}
            onPointerDown={(event) => beginSidebarResize("right", event)}
            onPointerMove={continueSidebarResize}
            onPointerUp={finishSidebarResize}
            onPointerCancel={finishSidebarResize}
            onKeyDown={(event) => resizeSidebarWithKeyboard("right", event)}
          >
            <span aria-hidden="true" />
          </div>
          <aside
            className="detail-panel"
            hidden={activeView !== "map"}
            data-project-type={classifyProject(selectedProject)}
            aria-label={`Details for ${selectedProject.name}`}
          >
            <div className="detail-head">
              <span className="detail-eyebrow">
                {selectedProject.kind === "LOCAL_CIVIC_WORK"
                  ? `Local civic work · ${classifyProject(selectedProject)}`
                  : `${classifyProject(selectedProject)} project`}
              </span>
              <h2>{selectedProject.name}</h2>
              <p className="detail-description">
                {describeProject(selectedProject)}
              </p>
              {lowConfidenceProjectIds.has(selectedProject.id) && (
                <span className="tag">Unverified</span>
              )}
              <button
                className="close-button"
                type="button"
                aria-label="Close project details"
                onClick={() => setSelectedId(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="detail-scroll">
              <dl className="spec-list">
                <div className="spec-row">
                  <dt>Budget approved</dt>
                  <dd
                    className="num"
                    data-changed={Boolean(
                      selectedObservations.originalCost &&
                        selectedObservations.currentCost &&
                        Number(selectedObservations.currentCost.value) >
                          Number(selectedObservations.originalCost.value),
                    )}
                  >
                    {formatCrore(selectedObservations.currentCost)}
                  </dd>
                </div>
                <div className="spec-row">
                  <dt>Original budget</dt>
                  <dd className="num">
                    {formatCrore(selectedObservations.originalCost)}
                  </dd>
                </div>
                <div className="spec-row">
                  <dt>Spent so far</dt>
                  <dd className="num">
                    {formatCrore(selectedObservations.spend)}
                  </dd>
                </div>
                <div className="spec-row">
                  <dt>Original deadline</dt>
                  <dd className="num">
                    {formatDate(selectedObservations.originalDeadline)}
                  </dd>
                </div>
                <div className="spec-row">
                  <dt>Current deadline</dt>
                  <dd
                    className="num"
                    data-changed={isSelectedDeadlineRevised}
                  >
                    {formatDate(
                      selectedObservations.revisedDeadline ??
                        selectedObservations.originalDeadline,
                    )}
                  </dd>
                </div>
              </dl>

              <div className="progress-block">
                <div className="progress-head">
                  <span>Physical progress</span>
                  <span className="progress-value num">
                    {selectedObservations.progress
                      ? `${selectedObservations.progress.value}%`
                      : "Not reported"}
                  </span>
                </div>
                {selectedProgressPercent !== null && (
                  <>
                    <div
                      className="progress-segments"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={selectedProgressPercent}
                    >
                      {Array.from({ length: 10 }, (_, index) => (
                        <span
                          className={
                            index < filledProgressSegments ? "seg filled" : "seg"
                          }
                          data-filled={index < filledProgressSegments}
                          key={index}
                        />
                      ))}
                    </div>
                    <div className="progress-endpoints" aria-hidden="true">
                      <span>Groundbreaking</span>
                      <span>Handover</span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </aside>
        </>
      )}

      <section
        className="analytics-view"
        aria-label="Project analytics"
        hidden={activeView !== "analytics"}
      >
        <div className="analytics-filter">
          <label className="field">
            <span className="field-label">Project type</span>
            <span className="field-control">
              <select
                value={projectType}
                onChange={(event) => {
                  setProjectType(event.target.value as ProjectType);
                  setSelectedId(null);
                  setVisibleLimit(120);
                }}
                aria-label="Filter analytics by project type"
              >
                {projectTypes.map((type) => (
                  <option value={type} key={type}>
                    {type}
                  </option>
                ))}
              </select>
              <CaretDown className="chevron" size={16} aria-hidden="true" />
            </span>
          </label>
        </div>

        <div className="metric-grid">
          <article className="metric-card metric-card-projects">
            <span>Total projects</span>
            <strong className="num">{analytics.totalProjects}</strong>
          </article>
          <article className="metric-card metric-card-budget">
            <span>Total budget approved</span>
            <strong className="num">
              {formatCroreValue(analytics.totalApproved)}
            </strong>
          </article>
          <article className="metric-card metric-card-spent">
            <span>Total spent so far</span>
            <strong className="num">
              {formatCroreValue(analytics.totalSpent)}
            </strong>
            <small>
              {Math.round(analytics.utilisedPercent)}% of approved budget
            </small>
          </article>
          <article className="metric-card metric-card-overdue">
            <span>Overdue</span>
            <strong className="num">
              {Math.round(analytics.overduePercent)}%
            </strong>
            <small>
              {analytics.statusCounts.Overdue} of {analytics.totalProjects}{" "}
              projects past deadline
            </small>
          </article>
        </div>

        <div className="analytics-panels">
          <article className="analytics-panel">
            <h2>Projects by status</h2>
            <div className="status-bars">
              {(
                [
                  ["On track", "on-track"],
                  ["Cost increased", "cost-increased"],
                  ["Overdue", "overdue"],
                ] as const
              ).map(([status, className]) => {
                const count = analytics.statusCounts[status];
                const percent =
                  analytics.totalProjects > 0
                    ? (count / analytics.totalProjects) * 100
                    : 0;
                return (
                  <div className="status-row" key={status}>
                    <span>{status}</span>
                    <span className="status-track" aria-hidden="true">
                      <span
                        className={`status-fill status-fill-${className}`}
                        style={{ width: `${percent}%` }}
                      />
                    </span>
                    <strong className="num">{count}</strong>
                  </div>
                );
              })}
            </div>
          </article>

          <article className="analytics-panel">
            <h2>Budget utilised</h2>
            <div
              className="budget-track"
              role="progressbar"
              aria-label="Approved budget utilised"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(analytics.utilisedPercent)}
            >
              <span
                style={{
                  width: `${Math.min(100, analytics.utilisedPercent)}%`,
                }}
              />
            </div>
            <div className="budget-labels">
              <span>
                Spent{" "}
                <strong className="num">
                  {formatCroreValue(analytics.totalSpent)}
                </strong>
              </span>
              <span>
                Approved{" "}
                <strong className="num">
                  {formatCroreValue(analytics.totalApproved)}
                </strong>
              </span>
            </div>
          </article>
        </div>
      </section>

      <footer className="foot-line" id="about-data">
        <p>
          Independent, unofficial tracker — not affiliated with BBMP, BMRCL, or
          any government body. Figures may be incomplete or outdated. Verify
          before relying on them.
        </p>
      </footer>
    </main>
  );
}
