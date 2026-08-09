# ADR-002: Tiered Fabric Workspace Scope and Scanning

## Status

Accepted for initial product design.

## Context

MetricGraph must provide a simple onboarding experience in which a user supplies Fabric workspace names and expects MetricGraph to discover the KPI estate represented by all semantic models and reports in those workspaces.

The apparent simplicity hides several platform realities:

- workspace names are human-friendly but IDs are the stable integration key;
- Power BI measures are not automatically business KPIs;
- semantic model metadata and report visual usage come from different APIs and formats;
- Power BI Admin Scanner APIs provide broad read-only metadata, measures, DAX, endorsement, and lineage;
- visual-level report usage requires deeper report-definition evidence;
- the current Fabric Get Report Definition and Get Semantic Model Definition APIs require read and write permission;
- some reports can be blocked by sensitivity restrictions or unsupported formats;
- Microsoft Fabric capabilities and permissions will change over time.

## Decision

MetricGraph will implement a **tiered, capability-based scan**.

### Root scope

The user enters workspace names. MetricGraph resolves them to workspace IDs and stores the IDs as the authoritative root scope.

### Tier 1: broad read-only inventory

The preferred enterprise connector uses the Power BI Admin Scanner APIs to inventory selected workspace IDs and retrieve semantic model measures, DAX expressions, reports, ownership, endorsement, and lineage.

Tier 1 is sufficient to create a complete technical measure inventory and preliminary KPI candidates.

### Tier 2: visual-usage enrichment

MetricGraph enriches reports using the best approved source available:

1. Git/PBIR definitions;
2. Measure Killer integration or export;
3. Fabric Get Report Definition with separately governed access;
4. future Microsoft read-only report visual-metadata APIs.

Tier 2 creates measure-to-page-to-visual usage observations and raises KPI-classification confidence.

### Coverage-aware classification

MetricGraph never concludes that a measure is not a KPI solely because no visual usage was detected. It reports the covered report set and classifies the measure based on available evidence.

### No silent scope expansion

Reports or models that cross workspace boundaries create external dependency nodes. MetricGraph may read the specific semantic model directly referenced by an in-scope report as bounded `EXTERNAL_EVIDENCE`, when permission already exists, so the report can be interpreted correctly. This does not scan unrelated items and does not make the hosting workspace part of the governed root scope. The user explicitly adds the dependency workspace before MetricGraph governs or scans that workspace comprehensively.

### Capability registry

Connector capabilities are discovered at runtime and feature flagged. The canonical KPI registry does not depend on any single Microsoft API or report format.

## Consequences

### Positive

- simple user onboarding with stable scope identity;
- thin reports can be interpreted through bounded external-model evidence without silently expanding governance scope;
- broad inventory can remain read-only;
- visual usage is more precise when available;
- missing coverage is explicit rather than misleading;
- the design can adopt future Microsoft APIs without changing KPI identity;
- the open-source core remains portable.

### Negative

- one typed workspace list does not eliminate the need for one-time admin configuration;
- the strongest visual usage evidence may require an additional integration or permission;
- scan results can be partially complete;
- the connector must support several evidence providers and parser versions;
- the UI must explain coverage without overwhelming business users.

## Rejected alternatives

### Treat every measure as a KPI

Rejected because semantic models contain helper measures, projections, formatting measures, and technical calculations.

### Require report-definition read/write permission for all selected workspaces

Rejected as the baseline because it violates least-privilege expectations for a discovery tool.

### Scan only reports and ignore semantic models

Rejected because report visuals do not expose the complete calculation dependency and measure definition context.

### Scan only semantic models and ignore reports

Rejected because MetricGraph would be unable to distinguish directly presented metrics from hidden helper measures with strong evidence.

### Expand automatically to every dependency workspace

Rejected because it changes the user's governance and security boundary without explicit approval. Reading one directly referenced model as evidence is allowed only when it remains explicitly marked, bounded to the dependency, and separate from root-scope membership.

## Follow-up

- implement the workspace scope resolver;
- implement Admin Scanner API batching and watermarks;
- implement PBIR and PBIR-Legacy usage parsing;
- create a capability-preflight screen;
- validate the Measure Killer integration path;
- revisit the permission model when Microsoft provides read-only public-definition or visual-metadata APIs.
- keep live DAX, privileged INFO metadata, AI inference, ephemeral results, and publication outside the scanner identity; their proposed trust planes are defined in [ADR-004](ADR-004-enterprise-query-and-agent-trust-planes.md).
