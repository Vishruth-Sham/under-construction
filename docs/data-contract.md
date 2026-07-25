# Public data contract

The website expects four generated files in `site/public/data/`. They are
intentionally absent from this repository.

## `ledger.json`

```json
{
  "projects": [
    {
      "id": "stable-project-id",
      "name": "Project name",
      "agency": "Owning agency",
      "recordStatus": "WATCHLIST",
      "kind": "MAJOR_PROJECT",
      "category": "METRO"
    }
  ],
  "observations": [
    {
      "id": "stable-observation-id",
      "projectId": "stable-project-id",
      "field": "CURRENT_SANCTIONED_COST",
      "value": 10000000,
      "unit": "INR",
      "effectiveAt": "2026-01-31T00:00:00Z",
      "observedAt": "2026-02-01T00:00:00Z",
      "sourceId": "source-id",
      "locator": "record locator",
      "reviewStatus": "APPROVED"
    }
  ],
  "sources": []
}
```

## Geometry collections

`projects.geojson` contains official or source-traced geometry.
`estimated-projects.geojson` contains manually reviewed corridor or area
guides. `portal-projects.geojson` contains approximate ward or locality
orientation points.

Every feature requires:

```json
{
  "type": "Feature",
  "geometry": {
    "type": "Point",
    "coordinates": [77.59, 12.97]
  },
  "properties": {
    "projectId": "stable-project-id",
    "name": "Project name",
    "geometryAccuracy": "APPROXIMATE",
    "estimationBasis": "Why this placement is defensible",
    "sourceUrls": ["https://government.example/record"]
  }
}
```

Approximate geometry is for orientation. It must never be presented as a
surveyed route or exact work site.

## Privacy and publication

Do not commit:

- portal response bodies;
- populated ledgers or GeoJSON exports;
- reviewer notes or unmatched candidates;
- personal data encountered in payment records;
- hosting configuration or environment values;
- credentials, cookies or session identifiers.

Public fixtures should be synthetic and clearly labelled.

