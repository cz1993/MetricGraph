# MetricGraph product-design documentation

This package contains the repository-ready design material for MetricGraph's KPI discovery, classification, variation, experimentation, and graph architecture.

The Markdown files are the canonical repository documents. The Word and PDF files distributed separately are review copies.

## Start here

- [`docs/product-design/metricgraph-product-design-specification.md`](docs/product-design/metricgraph-product-design-specification.md) — complete product design specification.
- [`docs/architecture/ADR-001-graph-first-domain-model.md`](docs/architecture/ADR-001-graph-first-domain-model.md) — architecture decision for the graph-first domain model and relational system of record.

## Examples

- [`docs/examples/net-revenue-kpi-family.yaml`](docs/examples/net-revenue-kpi-family.yaml) — concept, versions, projections, variant, implementation binding, and sandbox example.
- [`docs/examples/measure-classification-example.json`](docs/examples/measure-classification-example.json) — explainable measure-classification output.

## Diagrams

The `docs/assets` directory contains editable Graphviz source (`.dot`) plus SVG and PNG renderings for:

- measure-to-KPI classification funnel;
- KPI concept, version, projection, slice, variant, and scenario model;
- MetricGraph knowledge-graph layers;
- sandbox lifecycle.

## Design posture

- Power BI measures are technical objects; they are not automatically KPIs.
- Direct visual use creates a presented-metric candidate, not an approved KPI.
- MTD, YTD, prior-year, and variance measures are normally projections of a base KPI.
- Ordinary product or region filtering creates slices, not variants.
- Concurrent changed business rules create governed variants; changed rules over time create effective-dated contract versions.
- Temporary and A/B metrics live in a separately governed sandbox.
- The relational registry is authoritative; the graph projection powers traversal, classification, reconciliation, impact analysis, and bounded AI retrieval.
