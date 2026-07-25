#!/usr/bin/env python3
"""Collect Bengaluru-area projects from a MoSPI PAIMANA flash-report PDF."""

from __future__ import annotations

import argparse
import calendar
import hashlib
import json
import re
import ssl
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import pdfplumber

PARSER_VERSION = "1.1.0"
CRORE_IN_INR = 10_000_000
DIRECT_CITY_PROJECT_TERMS = (
    "bangalore metro",
    "bengaluru metro",
    "bangalore suburban railway",
    "bengaluru suburban railway",
)
TRUSTED_BENGALURU_PROJECT_CODES = {
    "702635",  # Bangalore Metro Phase 2
    "702665",  # Bangalore Metro Phase 2A & 2B
    "703585",  # Yeshvanthpur - Channasandra doubling
    "703586",  # Baiyyappanahalli - Hosur doubling
    "705663",  # Bangalore - Whitefield quadrupling
    "705941",  # Bangalore Suburban Railway Project
    "612745",  # ESIC Hospital, Bommasandra
    "612748",  # ESIC Hospital, Harohalli
    "618519",  # Satellite Town Ring Road package
    "618520",  # Bangalore Ring Road package 1
    "618706",  # Bangalore-Nidagatta package 1
    "618707",  # Bengaluru-Mysuru additional works
    "619071",  # Tumkur-Nelamangala
    "619072",  # Bangalore/TN border-Hoskote
    "619073",  # Bangalore Ring Road package 2
    "619199",  # Bangalore-Chennai Expressway package 1
}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--input", type=Path, help="Existing flash-report PDF")
    source.add_argument("--url", help="Flash-report PDF URL")
    parser.add_argument("--raw-output", type=Path, help="Where to save a downloaded PDF")
    parser.add_argument("--output", type=Path, required=True, help="Collected JSON path")
    parser.add_argument("--published-at", required=True, help="Report publication/as-of date")
    parser.add_argument("--source-url", help="Canonical source URL when using --input")
    parser.add_argument(
        "--allow-insecure-tls",
        action="store_true",
        help="Allow an official endpoint with a broken certificate; recorded as a warning",
    )
    return parser.parse_args()


def download(url: str, output: Path, allow_insecure: bool) -> bytes:
    context = ssl._create_unverified_context() if allow_insecure else None
    request = urllib.request.Request(url, headers={"User-Agent": "BengaluruProjectLedger/0.1"})
    with urllib.request.urlopen(request, context=context, timeout=90) as response:
        payload = response.read()
    if not payload.startswith(b"%PDF"):
        raise ValueError("MoSPI response is not a PDF")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(payload)
    return payload


def parenthesized_values(text: str) -> list[str]:
    return [
        line.strip()[1:-1].strip()
        for line in text.splitlines()
        if re.fullmatch(r"\([^()]*\)", line.strip())
    ]


def split_identity(cell: str) -> tuple[str, str, str, str | None]:
    lines = [line.strip() for line in cell.splitlines() if line.strip()]
    code_index = next(
        (index for index, line in enumerate(lines) if re.fullmatch(r"\(\d{6}\)", line)),
        None,
    )
    if code_index is None or code_index == 0:
        raise ValueError(f"Cannot locate project identity in: {cell!r}")
    project_code = lines[code_index][1:-1]
    legacy_code = None
    if code_index + 1 < len(lines) and re.fullmatch(r"\([^()]*\)", lines[code_index + 1]):
        candidate = lines[code_index + 1][1:-1].strip()
        legacy_code = None if candidate == "-" else candidate

    agency_index = code_index - 1
    while agency_index >= 0 and not re.fullmatch(r"\([^()]+\)", lines[agency_index]):
        agency_index -= 1
    if agency_index < 0:
        raise ValueError(f"Cannot locate agency in: {cell!r}")
    agency = lines[agency_index][1:-1].strip()
    name = " ".join(lines[:agency_index]).strip()
    return name, agency, project_code, legacy_code


def numbers(cell: str) -> list[float]:
    return [
        float(value)
        for value in re.findall(r"(?<![A-Za-z])\d+(?:\.\d+)?", cell or "")
    ]


def dates(cell: str) -> list[str]:
    return re.findall(r"\d{2}/\d{4}", cell or "")


def month_end(value: str) -> str:
    month, year = map(int, value.split("/"))
    day = calendar.monthrange(year, month)[1]
    return f"{year:04d}-{month:02d}-{day:02d}T00:00:00.000Z"


def is_bengaluru(name: str, agency: str, code: str) -> bool:
    if code in TRUSTED_BENGALURU_PROJECT_CODES:
        return True
    text = f"{name} {agency}".lower()
    return any(term in text for term in DIRECT_CITY_PROJECT_TERMS)


def parse_project(row: list[str | None], page_number: int, as_of: str) -> dict | None:
    if len(row) != 8 or not row[0] or not str(row[0]).strip().isdigit():
        return None
    if not row[1] or not row[2] or "Karnataka" not in row[2]:
        return None

    name, agency, project_code, legacy_code = split_identity(row[1])
    if not is_bengaluru(name, agency, project_code):
        return None

    cost_values = numbers(row[5] or "")
    expenditure_values = numbers(row[6] or "")
    progress_values = numbers(row[7] or "")
    deadline_values = dates(row[4] or "")
    external_ids = [{"system": "MOSPI_PROJECT_CODE", "value": project_code}]
    if legacy_code:
        external_ids.append({"system": "MOSPI_LEGACY_OCMS_CODE", "value": legacy_code})

    project = {
        "name": name,
        "agency": agency,
        "externalIds": external_ids,
        "locator": f"PDF page {page_number}; Sl.No {str(row[0]).strip()}; project code {project_code}",
        "asOf": as_of,
    }
    if cost_values:
        project["originalCostInr"] = round(cost_values[0] * CRORE_IN_INR)
        project["currentCostInr"] = round(
            (cost_values[1] if len(cost_values) > 1 else cost_values[0]) * CRORE_IN_INR
        )
    if expenditure_values:
        project["cumulativeExpenditureInr"] = round(
            expenditure_values[0] * CRORE_IN_INR
        )
    if progress_values:
        project["physicalProgressPercent"] = progress_values[0]
    if deadline_values:
        project["originalDeadline"] = month_end(deadline_values[0])
        if len(deadline_values) > 1:
            project["revisedDeadline"] = month_end(deadline_values[1])
    return project


def collect(pdf_path: Path, as_of: str) -> list[dict]:
    projects: list[dict] = []
    seen_codes: set[str] = set()
    with pdfplumber.open(pdf_path) as document:
        for page_number, page in enumerate(document.pages, start=1):
            for table in page.extract_tables():
                if not table or len(table[0]) != 8:
                    continue
                for row in table[1:]:
                    project = parse_project(row, page_number, as_of)
                    if not project:
                        continue
                    code = project["externalIds"][0]["value"]
                    if code in seen_codes:
                        continue
                    seen_codes.add(code)
                    projects.append(project)
    return sorted(projects, key=lambda item: (item["agency"], item["name"]))


def main() -> int:
    args = parse_args()
    collected_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    warnings: list[str] = []
    if args.url:
        if not args.raw_output:
            raise ValueError("--raw-output is required with --url")
        payload = download(args.url, args.raw_output, args.allow_insecure_tls)
        pdf_path = args.raw_output
        source_url = args.url
        if args.allow_insecure_tls:
            warnings.append("TLS certificate validation was bypassed for download")
    else:
        pdf_path = args.input
        payload = pdf_path.read_bytes()
        source_url = args.source_url or pdf_path.resolve().as_uri()

    if not payload.startswith(b"%PDF"):
        raise ValueError("Input is not a PDF")
    as_of = datetime.fromisoformat(args.published_at.replace("Z", "+00:00")).isoformat()
    if as_of.endswith("+00:00"):
        as_of = as_of.replace("+00:00", "Z")
    projects = collect(pdf_path, as_of)
    if not projects:
        raise RuntimeError("Collector found no Bengaluru-area projects")

    dataset = {
        "schemaVersion": "project-discovery/v1",
        "source": {
            "id": f"mospi-{args.published_at[:7]}",
            "url": source_url,
            "title": f"MoSPI PAIMANA Flash Report {args.published_at[:7]}",
            "publisher": "Ministry of Statistics and Programme Implementation",
            "tier": 1,
            "retrievedAt": collected_at,
            "publishedAt": args.published_at,
            "contentHash": hashlib.sha256(payload).hexdigest(),
            "parserVersion": PARSER_VERSION,
            "documentType": "PDF",
        },
        "projects": projects,
        "collection": {
            "collector": "scripts/collect_mospi.py",
            "collectedAt": collected_at,
            "rawPath": str(pdf_path),
            "transportWarnings": warnings,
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
        print(f"collect_mospi: {exc}", file=sys.stderr)
        raise
