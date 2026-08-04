# ADR-001: Use a graph-first domain model with a transactional system of record

- **Status:** Accepted for initial product design
- **Date:** August 2026
- **Decision owners:** Product architecture, data governance, and platform engineering
- **Related document:** `../product-design/metricgraph-product-design-specification.md`

## Context

MetricGraph must answer questions that are relationship-heavy and difficult to express as isolated catalog records:

- Which reports and business owners can be affected if a KPI definition changes?
- Which observed measures are likely implementations, projections, helpers, aliases, variants, or conflicts?
- Which KPI definition applied to a particular department, region, product, and effective date?
- Why did the system classify a measure as a KPI candidate rather than an intermediate measure?
- How can an AI agent retrieve a bounded, explainable neighborhood around a KPI without ingesting the complete catalog?

A purely document-oriented KPI registry can store definitions, but it does not naturally represent multi-hop dependency, implementation, consumption, scope, time, and governance relationships. Conversely, using a graph database as the only application store would make transactional workflows, immutable approvals, migrations, row-level security, and operational reporting unnecessarily difficult.

The first enterprise profile is Microsoft Fabric. Fabric Graph is a suitable graph runtime for relationship traversal, but the open-source product and the canonical KPI identity must not depend on one vendor-specific graph implementation.

## Decision

MetricGraph will use a **graph-first domain model** and a **dual-purpose persistence architecture**:

1. A relational transactional database is the authoritative system of record.
2. A reproducible graph projection represents business, implementation, usage, temporal, and provenance relationships.
3. The application writes authoritative changes once, together with an outbox event, in the same transaction.
4. A graph projector consumes outbox events and updates the graph projection.
5. Every projected node and edge carries source identity, provenance, confidence, observed time, and a projection checkpoint.
6. The graph can be rebuilt from authoritative records and connector observations.
7. A `GraphProvider` interface isolates graph queries from a particular graph product.
8. The Fabric enterprise profile may use Fabric Graph. Portable deployments may use another graph database, relational edge tables, or an in-memory implementation for small estates.
9. User-facing capabilities expose task-oriented graph operations rather than raw graph-storage details.

## Authoritative data in the relational system of record

The relational store owns:

- canonical KPI concepts;
- immutable KPI contract versions;
- governed variants and scope rules;
- projections, targets, aliases, and sandbox experiments;
- approvals, workflow transitions, comments, and policy decisions;
- observed-measure inventory records and immutable expression snapshots;
- connector configuration and scan checkpoints;
- implementation bindings and conformance decisions;
- audit records and transactional outbox events.

## Graph projection

The projection contains nodes such as:

- `KPIConcept`, `KPIContractVersion`, `KPIVariant`, `KPIProjection`;
- `ObservedMeasure`, `ExpressionSnapshot`, `CalculationItem`;
- `SemanticModel`, `Report`, `Page`, `Visual`, `UsageObservation`;
- `Scope`, `Owner`, `Approval`, `Policy`, `SandboxExperiment`, and `ValidationEvidence`.

The projection contains edges such as:

- `HAS_VERSION`, `VARIANT_OF`, `PROJECTS`, `IMPLEMENTS`;
- `DEPENDS_ON`, `DISPLAYS`, `BINDS_TO`, `SCOPED_TO`;
- `OWNED_BY`, `APPROVED_BY`, `SUPERSEDES`;
- `ALIAS_OF`, `CANDIDATE_SAME_AS`, `CONFLICTS_WITH`;
- `DERIVED_FROM`, `PROMOTED_TO`, and `VALIDATED_BY`.

## Required graph capabilities

The minimum `GraphProvider` contract supports:

- bounded neighborhood retrieval;
- directed reachability and reverse reachability;
- shortest explanation paths;
- dependency subgraphs;
- connected-component or cluster retrieval;
- cycle detection;
- temporal filtering by valid and observed time;
- provenance and confidence filters;
- projection freshness and coverage reporting.

Optional implementations may add centrality, community detection, graph embeddings, or vendor-specific query features.

## Why this is part of the product, not only infrastructure

The graph enables product behavior that cannot be reduced to a decorative lineage screen:

- classification features based on visual in-degree, dependency depth, and downstream reach;
- candidate KPI-family discovery based on formula, name, scope, and neighborhood similarity;
- change blast-radius analysis from a KPI contract to measures, visuals, reports, agents, and owners;
- shortest human-readable explanation paths;
- effective-dated variant resolution;
- remediation ordering using the dependency directed acyclic graph where possible;
- detection of cycles, overlapping scopes, and inconsistent mappings;
- bounded, evidence-backed retrieval for APIs and AI agents.

## Alternatives considered

### Relational tables only

Rejected as the sole model. Relational tables remain authoritative, but complex, variable-depth traversal and neighborhood comparison would become fragile and repetitive. A relational fallback may still implement small-scale traversal through recursive queries.

### Graph database as the sole system of record

Rejected. KPI approval, workflow, audit, immutable versioning, and administrative operations need strong transactional behavior and ordinary application-query patterns.

### Fabric Graph as a hard dependency

Rejected. The enterprise profile can use Fabric Graph, but the open-source core must remain deployable outside Fabric, and Microsoft platform evolution must not invalidate KPI identity or approval history.

### Lineage visualization without graph algorithms

Rejected. A product named MetricGraph must use graph structure for classification, reconciliation, impact analysis, temporal resolution, and retrieval—not merely draw boxes and arrows.

## Consequences

### Positive

- KPI identity remains portable across platforms.
- Multi-hop impact and explanation queries become first-class.
- Graph-based classification can improve as evidence grows.
- Fabric Graph can be adopted without locking the domain model to Fabric.
- The graph can be rebuilt and tested deterministically.
- AI consumers can retrieve bounded, provenance-aware context.

### Costs and risks

- The system operates an eventually consistent projection.
- Projection schemas and migration tools must be maintained.
- Coverage and freshness must be visible in every impact result.
- Duplicate, inferred, and manually approved edges require different trust treatment.
- Graph visualizations can become unusable “hairballs” without task-oriented views.

## Guardrails

- The relational registry is authoritative.
- No business approval is inferred from graph structure.
- Every inferred edge includes confidence and evidence.
- Graph results state coverage, freshness, and provenance.
- Equal-precedence variant conflicts fail closed.
- The application remains operable when the graph runtime is unavailable.
- Production write-back is not exposed through unrestricted graph or MCP operations.
- Broad graph visualization is secondary to focused tasks such as blast radius, explanation path, candidate family, and context resolution.
