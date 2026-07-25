#!/usr/bin/env python3
"""Collect the four official BSRP corridor projects from K-RIDE's project page."""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
import ssl
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

PARSER_VERSION = "1.0.0"
CORRIDORS = (
    ("1", "SAMPIGE", "KSR Bengaluru City", "Devanahalli"),
    ("2", "MALLIGE", "Baiyyapanahalli Terminal", "Chikkabanavara"),
    ("3", "PARIJAATA", "Kengeri", "Whitefield"),
    ("4", "KANAKA", "Heelalige", "Rajankunte"),
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--input", type=Path)
    source.add_argument("--url")
    parser.add_argument("--raw-output", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--published-at", required=True)
    parser.add_argument("--source-url")
    return parser.parse_args()


def download(url: str, output: Path) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "BengaluruProjectLedger/0.1"})
    with urllib.request.urlopen(request, timeout=60) as response:
        payload = response.read()
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(payload)
    return payload


def plain_text(payload: bytes) -> str:
    source = payload.decode("utf-8", errors="replace")
    source = re.sub(r"<script\b.*?</script>", " ", source, flags=re.I | re.S)
    source = re.sub(r"<style\b.*?</style>", " ", source, flags=re.I | re.S)
    source = re.sub(r"<[^>]+>", " ", source)
    return re.sub(r"\s+", " ", html.unescape(source)).strip()


def collect(payload: bytes, as_of: str) -> list[dict]:
    text = plain_text(payload)
    projects: list[dict] = []
    for number, flower, origin, destination in CORRIDORS:
        pattern = re.compile(
            rf"{number}\.\s*{re.escape(flower)}.*?"
            rf"{re.escape(origin)}\s*[–-]\s*{re.escape(destination)}\s*"
            rf"(\d+(?:\.\d+)?)\s*km\s*\|\s*(\d+)\s*stations",
            re.I,
        )
        match = pattern.search(text)
        if not match:
            raise ValueError(f"Could not locate K-RIDE corridor {number} ({flower})")
        length_km = float(match.group(1))
        stations = int(match.group(2))
        projects.append(
            {
                "name": (
                    f"BSRP Corridor {number} - {flower.title()}: "
                    f"{origin} - {destination}"
                ),
                "agency": "Karnataka Rail Infrastructure Development Company Limited [K-RIDE]",
                "aliases": [f"BSRP Corridor {number}", flower.title()],
                "externalIds": [
                    {"system": "KRIDE_BSRP_CORRIDOR", "value": number}
                ],
                "locator": (
                    f"Official K-RIDE About page; corridor {number}; "
                    f"{length_km:g} km; {stations} stations"
                ),
                "asOf": as_of,
            }
        )
    return projects


def main() -> int:
    args = parse_args()
    if args.url:
        if not args.raw_output:
            raise ValueError("--raw-output is required with --url")
        payload = download(args.url, args.raw_output)
        raw_path = args.raw_output
        source_url = args.url
    else:
        payload = args.input.read_bytes()
        raw_path = args.input
        source_url = args.source_url or args.input.resolve().as_uri()
    collected_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    as_of = datetime.fromisoformat(args.published_at.replace("Z", "+00:00")).isoformat()
    as_of = as_of.replace("+00:00", "Z")
    projects = collect(payload, as_of)
    dataset = {
        "schemaVersion": "project-discovery/v1",
        "source": {
            "id": f"kride-about-{args.published_at[:10]}",
            "url": source_url,
            "title": "K-RIDE Bengaluru Suburban Rail Project Corridors",
            "publisher": "K-RIDE",
            "tier": 1,
            "retrievedAt": collected_at,
            "publishedAt": args.published_at,
            "contentHash": hashlib.sha256(payload).hexdigest(),
            "parserVersion": PARSER_VERSION,
            "documentType": "HTML",
        },
        "projects": projects,
        "collection": {
            "collector": "scripts/collect_kride.py",
            "collectedAt": collected_at,
            "rawPath": str(raw_path),
            "transportWarnings": [],
        },
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(dataset, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps({"projects": len(projects), "output": str(args.output)}))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"collect_kride: {exc}", file=sys.stderr)
        raise

