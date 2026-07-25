#!/usr/bin/env python3
"""Extract exact K-RIDE alignment layers from official KMZ tender archives."""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from xml.etree import ElementTree

PARSER_VERSION = "1.0.0"
KML_NAMESPACE = {"k": "http://www.opengis.net/kml/2.2"}
BENGALURU_BOUNDS = (77.2, 78.0, 12.65, 13.35)
ARCHIVE_URLS = {
    "corridor-2": (
        "https://kride.in/wp-content/uploads/2023/08/"
        "KMZ-File-of-Corridor-2-Alignment-with-station-locations-zip.zip"
    ),
    "corridor-4a": "https://kride.in/wp-content/uploads/2024/08/Fwd__KMZ_File.zip",
    "corridor-4b": (
        "https://kride.in/wp-content/uploads/2024/08/"
        "Alignemnt-C4B-KMZ-file-zip.zip"
    ),
}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--corridor-2", type=Path, required=True)
    parser.add_argument("--corridor-4a", type=Path, required=True)
    parser.add_argument("--corridor-4b", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--published-at", required=True)
    parser.add_argument(
        "--source-url",
        default="https://kride.in/closed-tenders/",
    )
    return parser.parse_args()


def read_kml_from_outer_archive(path: Path) -> ElementTree.Element:
    with zipfile.ZipFile(path) as outer:
        members = [name for name in outer.namelist() if not name.endswith("/")]
        if len(members) != 1:
            raise ValueError(f"Expected one KMZ payload in {path}")
        payload = outer.read(members[0])
    with zipfile.ZipFile(io.BytesIO(payload)) as kmz:
        kml_members = [
            name for name in kmz.namelist() if name.lower().endswith(".kml")
        ]
        if len(kml_members) != 1:
            raise ValueError(f"Expected one KML document in {path}")
        return ElementTree.fromstring(kmz.read(kml_members[0]))


def folder_lines(root: ElementTree.Element, folder_name: str) -> list[list[list[float]]]:
    lines: list[list[list[float]]] = []
    for folder in root.findall(".//k:Folder", KML_NAMESPACE):
        name = folder.findtext("k:name", default="", namespaces=KML_NAMESPACE)
        if name != folder_name:
            continue
        for coordinates in folder.findall(
            "k:Placemark/k:LineString/k:coordinates",
            KML_NAMESPACE,
        ):
            points = []
            for token in (coordinates.text or "").split():
                longitude, latitude = map(float, token.split(",")[:2])
                validate_position(longitude, latitude, folder_name)
                points.append([longitude, latitude])
            if len(points) >= 2:
                lines.append(points)
    if not lines:
        raise ValueError(f"No linework found in KML folder {folder_name!r}")
    return deduplicate_lines(lines)


def validate_position(longitude: float, latitude: float, locator: str) -> None:
    min_lon, max_lon, min_lat, max_lat = BENGALURU_BOUNDS
    if not (min_lon <= longitude <= max_lon and min_lat <= latitude <= max_lat):
        raise ValueError(
            f"Coordinate outside Bengaluru bounds in {locator}: "
            f"{longitude}, {latitude}"
        )


def deduplicate_lines(lines: list[list[list[float]]]) -> list[list[list[float]]]:
    output = []
    seen = set()
    for line in lines:
        forward = tuple((point[0], point[1]) for point in line)
        reverse = tuple(reversed(forward))
        key = min(forward, reverse)
        if key in seen:
            continue
        seen.add(key)
        output.append(line)
    return output


def combined_hash(paths: list[Path]) -> str:
    digest = hashlib.sha256()
    for path in paths:
        digest.update(path.name.encode())
        digest.update(hashlib.sha256(path.read_bytes()).digest())
    return digest.hexdigest()


def main() -> int:
    args = parse_args()
    paths = [args.corridor_2, args.corridor_4a, args.corridor_4b]
    roots = [read_kml_from_outer_archive(path) for path in paths]
    corridor_2 = folder_lines(roots[0], "approved alignment")
    corridor_4 = folder_lines(roots[1], "PRO.C4") + folder_lines(
        roots[2], "Track Center"
    )
    collected_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    as_of = datetime.fromisoformat(args.published_at.replace("Z", "+00:00"))
    effective_at = as_of.isoformat().replace("+00:00", "Z")

    dataset = {
        "schemaVersion": "geometry-discovery/v1",
        "source": {
            "id": f"kride-alignments-{args.published_at[:10]}",
            "url": args.source_url,
            "title": "K-RIDE official BSRP alignment KMZ tender drawings",
            "publisher": "K-RIDE",
            "tier": 1,
            "retrievedAt": collected_at,
            "publishedAt": args.published_at,
            "contentHash": combined_hash(paths),
            "parserVersion": PARSER_VERSION,
            "documentType": "OTHER",
        },
        "geometries": [
            {
                "projectExternalId": {
                    "system": "KRIDE_BSRP_CORRIDOR",
                    "value": "2",
                },
                "spatialExtent": "GEOMETRY",
                "geometry": {
                    "type": "MultiLineString",
                    "coordinates": corridor_2,
                },
                "accuracy": "OFFICIAL",
                "effectiveAt": effective_at,
                "boundaryVersion": "No ward assignment; K-RIDE tender alignment",
                "corporations": [],
                "wards": [],
                "localities": ["Baiyyapanahalli Terminal", "Chikkabanavara"],
                "locator": (
                    "Corridor-2 official KMZ; KML folder 'approved alignment'; "
                    f"{len(corridor_2)} unique line strings"
                ),
            },
            {
                "projectExternalId": {
                    "system": "KRIDE_BSRP_CORRIDOR",
                    "value": "4",
                },
                "spatialExtent": "GEOMETRY",
                "geometry": {
                    "type": "MultiLineString",
                    "coordinates": corridor_4,
                },
                "accuracy": "OFFICIAL",
                "effectiveAt": effective_at,
                "boundaryVersion": "No ward assignment; K-RIDE tender alignment",
                "corporations": [],
                "wards": [],
                "localities": ["Heelalige", "Rajankunte"],
                "locator": (
                    "Corridor-4 official KMZs; C4A KML folder 'PRO.C4' and "
                    f"C4B folder 'Track Center'; {len(corridor_4)} line strings"
                ),
            },
        ],
        "collection": {
            "collector": "scripts/collect_kride_geometry.py",
            "collectedAt": collected_at,
            "rawPaths": [str(path) for path in paths],
            "rawSources": [
                {
                    "path": str(path),
                    "url": ARCHIVE_URLS[key],
                    "contentHash": hashlib.sha256(path.read_bytes()).hexdigest(),
                }
                for key, path in zip(
                    ("corridor-2", "corridor-4a", "corridor-4b"),
                    paths,
                )
            ],
        },
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(dataset, indent=2) + "\n")
    print(
        json.dumps(
            {
                "geometries": len(dataset["geometries"]),
                "corridor2Lines": len(corridor_2),
                "corridor4Lines": len(corridor_4),
                "output": str(args.output),
            }
        )
    )
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"collect_kride_geometry: {exc}", file=sys.stderr)
        raise
