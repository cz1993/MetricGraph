# Fabric Workspace Scope and KPI Discovery Design

## 1. Purpose

This document defines how a business or governance user connects MetricGraph to an existing Microsoft Fabric environment by supplying a simple list of workspace names.

The intended experience is:

```text
Paste workspace names
        ↓
Resolve names to stable workspace IDs
        ↓
Verify permissions and metadata capabilities
        ↓
Inventory every semantic model and report in scope
        ↓
Extract all measures and report-usage evidence
        ↓
Classify KPI candidates, projections, helpers, and conflicts
        ↓
Open the review queue
```

The experience should feel simple to the user, but the implementation must remain explicit about permissions, scan coverage, report formats, and evidence confidence.

![Fabric workspace scope and scan flow](../assets/integration/fabric-workspace-scan-flow.svg)

A repository-ready scope example is available at [`../examples/fabric-workspace-scope.example.yaml`](../examples/fabric-workspace-scope.example.yaml).

## 2. Product decision

> A user-provided list of Fabric workspace names defines the root governance scope. MetricGraph resolves those names to stable workspace IDs, scans all semantic models and reports within those workspaces, and derives KPI candidates from the complete measure inventory plus the report-visual usage evidence available within the covered scope.

MetricGraph does **not** ask Fabric for a pre-existing list of “KPIs,” because Fabric and Power BI do not provide one universal KPI flag that reliably distinguishes business KPIs from intermediate measures, projections, formatting helpers, or other technical measures.

MetricGraph therefore scans:

1. all semantic models in the selected workspaces;
2. all measures, DAX expressions, descriptions, format strings, and semantic dependencies available for those models;
3. all reports in the selected workspaces;
4. all visual-level measure and dimension bindings that the configured report connector can inspect;
5. ownership, endorsement, sensitivity, lineage, and relevant item metadata;
6. optional external dependency boundaries.

The KPI discovery classifier then separates:

- presented metric candidates;
- canonical KPI candidates;
- time or comparison projections;
- intermediate/helper measures;
- target and benchmark measures;
- conditional-formatting and text helpers;
- duplicate or conflicting implementations;
- unclassified measures requiring review.

## 3. User experience

### 3.1 Entry point

The user can start from either:

- **Connections → Microsoft Fabric → Add scope**, or
- the global scope selector in the application header.

The user pastes one workspace name per line:

```text
Corporate Finance
Executive Analytics
Sales Analytics
```

CSV paste and multi-select search can be added later, but line-separated names are sufficient for the first delivery.

### 3.2 Name resolution

Workspace names are a friendly input only. The authoritative scope is stored by immutable workspace ID.

For every input line, MetricGraph shows:

- entered name;
- resolved current name;
- workspace ID;
- capacity and domain when available;
- the initiating user's access;
- scanner access status;
- number of semantic models;
- number of reports;
- whether deep report-usage inspection is available.

If a name cannot be resolved, or more than one candidate is returned, the user must select the correct workspace before scanning. MetricGraph must not silently choose a partial or fuzzy match.

### 3.3 Preflight result

Before starting the scan, the UI presents three separate coverage statements:

1. **Inventory coverage** — can MetricGraph list semantic models, reports, owners, endorsement, and lineage?
2. **Semantic coverage** — can it retrieve measures, descriptions, DAX, format strings, tables, columns, and dependencies?
3. **Visual-usage coverage** — can it inspect the report definition deeply enough to determine where each measure and dimension is used in visuals?

Example:

```text
3 workspaces resolved
9 semantic models discovered
18 reports discovered
18 / 18 reports inventoried
16 / 18 reports support visual-binding extraction
2 reports have explicit coverage limitations
```

Partial coverage does not block the entire scope. It produces a visible warning and a per-item reason.

### 3.4 Initial scan

The user selects **Start initial scan**. The job runs asynchronously and reports progress through stable stages:

```text
Resolving scope
Inventorying Fabric items
Reading semantic metadata
Enriching report usage
Building the dependency graph
Classifying KPI candidates
Creating review cases
Completed with coverage report
```

The user can close the dialog and return later. A completed scan opens a summary and the Review Queue.

## 4. Scope semantics

### 4.1 Root scope

The listed workspace IDs form the **root scope**. MetricGraph inventories every supported semantic model and report in those workspaces. Any external model read solely to explain an in-scope report is marked `EXTERNAL_EVIDENCE` and is not a root-scope member.

### 4.2 Reports using an external semantic model

A report in a selected workspace may connect to a semantic model in another workspace.

MetricGraph must not silently broaden the **governed root scope**. It creates an external boundary:

```text
Executive Report Workspace / Revenue Scorecard
        ↓ uses
Corporate Semantic Models / Finance Model
        ↓
External evidence object — hosting workspace is outside root scope
```

To keep the onboarding seamless, MetricGraph may read the **specific referenced semantic model** as bounded external evidence when the configured scanner is already permitted to do so. This does not add the hosting workspace to the root scope and does not authorize a scan of its unrelated reports, models, or other items.

The UI must distinguish:

- root-scope items, which are governed and scanned comprehensively;
- referenced external evidence, which is inspected only to explain an in-scope report;
- unresolved external dependencies, where the model cannot be inspected;
- explicitly added dependency workspaces, which become normal root-scope members after approval.

The user can choose **Add dependency workspace to scope** when the external workspace should be governed comprehensively. When bounded evidence access is unavailable, the report remains inventoried and its semantic/visual coverage is marked partial.

### 4.3 External reports consuming an in-scope model

A semantic model in the selected workspaces may be consumed by reports outside the root scope.

Two policies are supported:

- **Strict scope** — do not inspect external consumers; show that usage coverage is bounded by the selected workspaces.
- **Dependency-aware discovery** — where tenant-admin metadata is available, identify external consumer boundaries and allow explicit scope expansion. Referenced external models used by in-scope reports may still be read as bounded evidence under section 4.2.

Strict governance scope is the default because it matches the user's stated selection and avoids unexpected expansion. Bounded technical evidence does not change scope membership.

### 4.4 Renames, deletion, and scope removal

- Workspace rename: retain the workspace ID and update the displayed name.
- Workspace deletion: mark the scope member unavailable; retain historical observations.
- Workspace removed from MetricGraph scope: stop future scans but retain its audit history according to retention policy.
- Workspace moved to another capacity or domain: update the workspace metadata without changing KPI identity.

## 5. Identity and permissions model

MetricGraph should separate the interactive user identity from the background scanner identity.

### 5.1 Interactive user identity

The signed-in user's Microsoft Entra identity is used for:

- opening MetricGraph;
- entering or selecting workspaces;
- resolving workspaces the user is allowed to see;
- recording who created or changed the scope;
- enforcing MetricGraph business permissions.

### 5.2 Background scanner identity

A dedicated MetricGraph service principal or managed identity performs scheduled scans. It should be isolated in a dedicated Entra security group and use federated credentials or managed identity where possible rather than a long-lived client secret.

### 5.3 Recommended enterprise mode: read-only admin scanner

For broad semantic inventory, the recommended mode uses the Power BI/Fabric read-only Admin Scanner APIs.

One-time tenant setup is required:

1. create the MetricGraph scanner application identity;
2. place it in an approved Entra security group;
3. enable **Service principals can access read-only admin APIs** for that group;
4. enable **Enhance admin APIs responses with detailed metadata**;
5. enable **Enhance admin APIs responses with DAX and mashup expressions**;
6. enable service-principal access to Fabric public APIs where Fabric REST endpoints are used;
7. approve MetricGraph's policy of persisting metadata only for explicitly selected scope IDs.

The admin API identity has broad technical visibility even though MetricGraph intentionally scans and persists only the selected workspaces. This is an important security characteristic and must be documented in the enterprise approval package.

### 5.4 Workspace-scoped mode

For organizations that do not permit the admin scanner, the scanner identity can be added to selected workspaces.

This mode is more tightly scoped, but its coverage is lower:

- Viewer access is enough to list semantic models and reports.
- Some deeper operations require additional item permissions.
- The current Fabric public definition APIs require read and write permission on the report or semantic model.

MetricGraph should not disguise that permission gap. It should show the exact unavailable capability and offer a safer enrichment alternative.

### 5.5 Deep-report identity

Visual-level usage extraction should be treated as a separately controlled capability.

Possible sources, in recommended order, are:

1. documented PBIR/PBIP files in an approved Git repository;
2. a licensed Measure Killer export or integration, where approved;
3. Fabric Report Get Definition for selected reports, using a separately governed identity that has the required item permission;
4. an approved user-provided report definition export;
5. future Microsoft read-only report-definition or visual-metadata APIs.

The deep-report identity must be logically separated from any future write-back component. MetricGraph's scanner code should not implement update or delete endpoints merely because the platform permission happens to include write capability.

## 6. Connector architecture

```text
MetricGraph Web App
        │
        │ create ScopeDefinition and ScanJob
        ▼
Scope and Scan API
        │
        ├── Workspace Directory Resolver
        │     ├── Fabric List Workspaces
        │     ├── Power BI Get Groups as Admin
        │     └── Fabric Admin List Workspaces (feature flagged)
        │
        ├── Capability Preflight
        │     ├── tenant settings
        │     ├── identity mode
        │     ├── item permissions
        │     ├── report format
        │     └── sensitivity restrictions
        │
        └── Scan Orchestrator
              ├── Admin Scanner Adapter
              ├── Fabric Item Inventory Adapter
              ├── Semantic Metadata Parser
              ├── Report Definition Parser
              ├── Measure Killer Adapter (optional)
              ├── Git/PBIR Adapter (optional)
              └── SemPy Validation Adapter (later)
                        │
                        ▼
               Normalization Pipeline
                        │
             ┌──────────┴──────────┐
             ▼                     ▼
      Relational Registry     Graph Projection
             │                     │
             └──────────┬──────────┘
                        ▼
                 KPI Classifier
                        │
                        ▼
                  Review Queue
```

The browser never receives tenant credentials and does not perform the scan directly.

## 7. Scan layers

### 7.1 Layer A — workspace directory

Inputs:

- workspace names supplied by the user;
- current tenant ID;
- user identity;
- optional domain, tag, or capacity filters.

Outputs:

- resolved workspace IDs;
- current display names;
- state;
- capacity and domain when available;
- resolution evidence;
- ambiguity status.

The stable `workspaceId` becomes the scope key.

### 7.2 Layer B — broad Fabric and Power BI inventory

For each workspace, inventory:

- semantic models;
- reports;
- folders where supported;
- item IDs and names;
- model/report relationships;
- owners;
- endorsement;
- sensitivity labels;
- tags;
- modification time;
- lineage and datasource relationships where available;
- report format, such as PBIR or PBIR-Legacy.

The Admin Scanner API accepts 1 to 100 workspace IDs per scan request. The orchestrator batches larger scopes and respects API concurrency, retry, and throttling limits.

The initial scanner request should prefer `lineage=true`, `datasetSchema=true`, and `datasetExpressions=true`, while keeping `datasourceDetails=false` and `getArtifactUsers=false` unless an approved use case requires those more sensitive fields.

### 7.3 Layer C — semantic model metadata

For every semantic model, capture as available:

- tables and columns;
- measures;
- DAX expressions;
- descriptions;
- format strings;
- hidden state;
- calculation groups and calculation items;
- relationships;
- partitions and source expressions where policy permits;
- measure-to-measure and measure-to-column dependencies;
- model endorsement and sensitivity context.

The Admin Scanner API is the preferred broad source for measures and DAX because it can remain read-only. TMDL, XMLA, TOM, or SemPy can enrich selected models when deeper metadata is justified and permitted.

### 7.4 Layer D — report and visual usage

For every report, capture as available:

- connected semantic model;
- report pages;
- visual IDs, names, titles, and types;
- measure bindings by visual role;
- dimension bindings by axis, rows, columns, legend, small multiples, filters, and slicers;
- tooltip measures;
- conditional-formatting measures;
- dynamic title or text measures;
- field parameters and calculation selections;
- hidden pages and support visuals;
- report-local measures where represented;
- bookmarks and selections only when needed for usage interpretation.

The report parser normalizes each finding to a `UsageObservation` rather than storing a raw report as the only evidence.

Example:

```json
{
  "workspaceId": "6e335e92-a2a2-4b5a-970a-bd6a89fbb765",
  "reportId": "cfafbeb1-8037-4d0c-896e-a46fb27ff229",
  "pageId": "executive-summary",
  "visualId": "revenue-card",
  "visualType": "card",
  "semanticModelId": "3546052c-ae64-4526-b1a8-52af7761426f",
  "measure": "Finance[Net Revenue]",
  "usageRole": "PRIMARY_QUANTITATIVE",
  "evidenceSource": "FABRIC_REPORT_DEFINITION",
  "confidence": 1.0
}
```

### 7.5 Layer E — KPI classification

MetricGraph uses all available evidence, not only naming conventions.

Strong KPI-candidate evidence includes:

- direct use in a primary quantitative visual role;
- use in cards, KPI visuals, gauges, scorecards, matrix values, chart values, or business-facing table values;
- use across several reports or audiences;
- business description, target, threshold, owner, or objective relationship;
- relatively low dependency depth;
- downstream projections such as MTD, YTD, prior year, or variance.

Helper or technical evidence includes:

- no direct quantitative visual use within covered reports;
- only use by other measures;
- only conditional-formatting, tooltip, dynamic-title, filter, or navigation roles;
- deep dependency position;
- projection signatures such as MTD, YTD, PY, rolling, or variance;
- no business description or ownership.

The classifier outputs an explainable recommendation. It never grants canonical KPI status automatically.

## 8. Coverage and confidence

MetricGraph must never equate “not observed” with “does not exist.”

Every workspace, model, report, measure, visual, and graph edge carries coverage metadata:

```text
Inventory coverage: complete / partial / unavailable
Semantic coverage: complete / partial / unavailable
Visual usage coverage: complete / partial / unavailable
Dependency coverage: complete / partial / inferred
Last successful scan
Evidence source
Parser/API version
Restriction reason
```

Typical restriction reasons include:

- scanner tenant setting disabled;
- DAX-expression enhancement disabled;
- service principal not approved;
- workspace not accessible;
- report definition requires additional permission;
- encrypted sensitivity label blocks public definition retrieval;
- unsupported report type or definition format;
- external semantic model outside scope;
- report or model changed during scan;
- API throttling or transient failure.

A measure with no detected visual usage should be labeled:

> No direct visual presentation was detected within the covered reports.

It should not be labeled:

> This is not a KPI.

## 9. Scope and scan data model

### 9.1 Scope definition

```json
{
  "scopeId": "finance-governance-scope",
  "tenantId": "tenant-guid",
  "name": "Finance KPI scope",
  "rootWorkspaces": [
    {
      "workspaceId": "6e335e92-a2a2-4b5a-970a-bd6a89fbb765",
      "nameAtSelection": "Corporate Finance",
      "selectedBy": "user-object-id",
      "selectedAt": "2026-08-03T20:00:00Z"
    }
  ],
  "externalDependencyPolicy": "PROMPT_TO_EXPAND",
  "externalConsumerPolicy": "STRICT",
  "visualEnrichmentMode": "BEST_AVAILABLE",
  "enabled": true
}
```

### 9.2 Scan job

```json
{
  "scanJobId": "scan-guid",
  "scopeId": "finance-governance-scope",
  "scanType": "INITIAL",
  "status": "ENRICHING_REPORT_USAGE",
  "startedBy": "user-object-id",
  "startedAt": "2026-08-04T03:05:00Z",
  "progress": {
    "workspaces": {"complete": 3, "total": 3},
    "semanticModels": {"complete": 9, "total": 9},
    "reports": {"complete": 16, "total": 18}
  },
  "coverage": {
    "inventory": 1.0,
    "semanticMetadata": 1.0,
    "visualUsage": 0.89
  }
}
```

### 9.3 Scan snapshot

Each successful connector call produces an immutable source snapshot or normalized hash containing:

- source identity;
- source item ID;
- retrieval time;
- source modification time;
- API and schema version;
- content hash;
- parser version;
- normalized observations;
- errors and warnings.

This supports drift detection, reproducibility, and reprocessing when parsers improve.

## 10. Initial and incremental scanning

### 10.1 Initial scan

The first scan is a complete inventory of the selected root workspaces.

### 10.2 Scheduled refresh

Recommended starting cadence:

- broad inventory: daily;
- high-change workspaces: every 4–6 hours;
- governance health aggregation: after each scan;
- SemPy validation: separately scheduled or change-triggered.

### 10.3 Incremental strategy

MetricGraph should avoid deeply reparsing every item on every run.

Use:

- Get Modified Workspaces where admin scanning is enabled;
- item modification timestamps;
- report format and definition hashes;
- semantic-model definition hashes;
- connector watermarks;
- scan snapshots.

A changed workspace triggers item inventory. Only changed or previously incomplete semantic models and reports receive deeper enrichment.

### 10.4 Manual refresh

Users with appropriate permission can request:

- rescan scope;
- rescan one workspace;
- rescan one semantic model;
- rescan one report;
- retry incomplete visual enrichment;
- reclassify from existing snapshots without calling Fabric again.

## 11. Failure handling

The scan is partially successful by design.

```text
Workspace A: completed
Workspace B: semantic inventory completed; 2 report definitions restricted
Workspace C: throttled; retry scheduled
```

Rules:

- retry 429 and retriable long-running-operation failures using `Retry-After`;
- do not restart completed workspace batches unnecessarily;
- preserve previous successful observations until a replacement succeeds;
- mark stale evidence rather than deleting it immediately;
- surface workspace-specific errors in the UI;
- allow the user to proceed with review while remaining gaps are visible.

## 12. Security and privacy

The initial connector is metadata-only.

MetricGraph should not query or persist business fact rows during discovery. Stored content can include:

- item and workspace identifiers;
- names and descriptions;
- DAX, TMDL, and report definitions where permitted;
- measure and visual relationships;
- owner and approval identifiers;
- endorsement and sensitivity metadata;
- scan and validation evidence;
- hashes and timestamps.

Controls:

- encrypt metadata at rest and in transit;
- place secrets outside the application database;
- use managed identity or federated credentials where possible;
- minimize persisted user email addresses;
- preserve source sensitivity context;
- restrict raw definition snapshots to technical administrators;
- log every scope change and scan initiation;
- never use a report-definition permission to modify a report in the discovery connector;
- implement an explicit outbound network and API allowlist.

## 13. Dynamic Microsoft capability model

Microsoft Fabric APIs and item formats will continue to evolve. MetricGraph therefore resolves capabilities at runtime.

Example capability record:

```json
{
  "capability": "REPORT_VISUAL_BINDINGS",
  "provider": "FABRIC_REPORT_DEFINITION",
  "state": "AVAILABLE_WITH_ADDITIONAL_PERMISSION",
  "apiVersion": "v1",
  "format": ["PBIR", "PBIRLegacy"],
  "tenantSetting": "Service principals can call Fabric public APIs",
  "lastCompatibilityTest": "2026-08-03T20:00:00Z",
  "fallbackProviders": ["GIT_PBIR", "MEASURE_KILLER_EXPORT"]
}
```

When Microsoft introduces a read-only report-definition or visual-metadata API, the connector should adopt it behind the same `REPORT_VISUAL_BINDINGS` capability without changing the KPI registry, scope IDs, or user workflow.

The same principle applies to DAX INFO functions. MetricGraph monitors the official INFO index for change, but production execution uses a versioned, reviewed allowlist rather than executing newly documented functions automatically. The current friendly baseline is `INFO.VIEW.TABLES()`, `INFO.VIEW.COLUMNS()`, `INFO.VIEW.MEASURES()`, and `INFO.VIEW.RELATIONSHIPS()`. `INFO.VIEW.MEASURES()` is mandatory only for a `FULL_INFO_COVERAGE` claim. An unavailable privileged probe produces explicit partial coverage and never causes the broad scanner identity to acquire write permission.

## 14. Hosting and runtime

The workspace-scope workflow is part of the MetricGraph web application.

For the Fabric deployment profile:

- the web app stores scope and scan-job state in the MetricGraph database;
- a backend connector worker performs REST calls and parsing;
- a Fabric Pipeline may schedule and monitor connector jobs;
- Fabric notebooks and SemPy are used for technical validation, not for the core interactive onboarding screen;
- OneLake may store encrypted immutable scan snapshots where enterprise policy permits;
- the graph projection is rebuilt from normalized registry events.

The same connector worker should also run as a containerized background job for the open-source deployment.

## 15. Initial delivery scope

The initial connector deliverable includes:

1. line-separated workspace-name entry;
2. exact-name resolution and disambiguation;
3. stable workspace-ID scope storage;
4. capability and permission preflight;
5. Admin Scanner API integration;
6. semantic-model and report inventory;
7. measure and DAX ingestion;
8. endorsement, ownership, and lineage ingestion;
9. PBIR/PBIR-Legacy report-definition parser where access exists;
10. visual-role normalization;
11. KPI/helper/projection candidate classification;
12. explicit coverage reporting;
13. asynchronous progress and retry;
14. scheduled incremental refresh;
15. scope audit history;
16. bounded external-model evidence for in-scope thin reports, with explicit root-scope separation.

Direct DAX modification, report modification, semantic-model deployment, and automatic KPI approval are excluded.

Live DAX **evaluation**, SemPy validation, generated agent artifacts, and optional report publication are planned as a separate increment. They do not expand this metadata connector's identity or data boundary. See the [enterprise execution plan](../implementation/ENTERPRISE_CONNECTIVITY_AGENTIC_EXECUTION_PLAN.md) and [ADR-004](../architecture/ADR-004-enterprise-query-and-agent-trust-planes.md). The query plane uses delegated user identity by default; the optional publication plane uses a separately approved identity.

## 16. Acceptance criteria

The connector is ready for pilot when:

- a user can paste at least ten workspace names and resolve them without handling IDs manually;
- the stored scope remains valid after a workspace rename;
- every semantic model and report in the resolved workspaces is inventoried or carries a specific error;
- every measure returned by the scanner appears in the technical inventory;
- reports with supported definition access produce visual-level usage observations;
- unsupported reports remain visible as coverage gaps;
- a report using an out-of-scope model creates an external-boundary record; any bounded model enrichment is labeled evidence-only and does not scan unrelated items or silently expand root scope;
- an initial scan can resume after throttling or transient failure;
- no business fact rows are persisted;
- users can see why a measure was classified as a KPI candidate, projection, helper, or unresolved;
- the resulting candidate inventory feeds the MetricGraph Review Queue.

## 17. API mapping

| MetricGraph need | Preferred Microsoft capability | Notes |
|---|---|---|
| Resolve user-visible workspaces | Fabric List Workspaces | Preferred for interactive or workspace-scoped mode; returns workspaces the principal can access. Store IDs after resolution. |
| Tenant workspace directory | Power BI Get Groups as Admin | Recommended enterprise name resolver for the admin-scanner profile; production API with tenant-admin/service-principal authentication. |
| Rich Fabric workspace directory | Fabric Admin List Workspaces | Useful for domain, tags, and capacity; currently preview and feature flagged. |
| Broad metadata inventory | Power BI Admin Scanner APIs | Selected workspace IDs; metadata, measures, DAX, lineage, endorsement. |
| Incremental discovery | Get Modified Workspaces | Use watermarks and item hashes. |
| List semantic models | Fabric List Semantic Models | Viewer workspace role is sufficient for listing. |
| List reports | Fabric List Reports | Viewer workspace role is sufficient for listing. |
| Semantic model public definition | Fabric Get Semantic Model Definition | TMDL/TMSL; current API requires read/write permission. Optional enrichment only. |
| Report public definition | Fabric Get Report Definition | PBIR/PBIR-Legacy definition; current API requires read/write permission. Optional deep usage enrichment. |
| Report file structure | PBIR documented schemas | `visual.json` contains visual metadata and query information. |
| Technical validation | SemPy / Semantic Link | Later validation evidence, not initial discovery authority. |
| Native agent schema/report context | Remote Power BI MCP server | Preview and feature flagged; useful for model schema, report metadata/text, query generation, and execution; not the sole production provider. |
| Mandatory full-INFO measure probe | `INFO.VIEW.MEASURES()` over an authorized XMLA/SemPy path | Ordinary Power BI `executeQueries` does not support INFO functions; permission and expression visibility are reported separately. |
| Interactive semantic query | Power BI Execute DAX Queries (Arrow) or Execute Queries (JSON) | Delegated-user identity by default; provider chosen by capacity/capability and result requirements. |

## 18. References

- Microsoft Learn, **Workspaces - List Workspaces**: <https://learn.microsoft.com/en-us/rest/api/fabric/core/workspaces/list-workspaces>
- Microsoft Learn, **Workspaces - List Workspaces (Admin)**: <https://learn.microsoft.com/en-us/rest/api/fabric/admin/workspaces/list-workspaces>
- Microsoft Learn, **Admin - Groups GetGroupsAsAdmin**: <https://learn.microsoft.com/en-us/rest/api/power-bi/admin/groups-get-groups-as-admin>
- Microsoft Learn, **Metadata scanning overview**: <https://learn.microsoft.com/en-us/fabric/governance/metadata-scanning-overview>
- Microsoft Learn, **Set up metadata scanning**: <https://learn.microsoft.com/en-us/fabric/admin/metadata-scanning-setup>
- Microsoft Learn, **Admin - WorkspaceInfo PostWorkspaceInfo**: <https://learn.microsoft.com/en-us/rest/api/power-bi/admin/workspace-info-post-workspace-info>
- Microsoft Learn, **Admin - WorkspaceInfo GetScanResult**: <https://learn.microsoft.com/en-us/rest/api/power-bi/admin/workspace-info-get-scan-result>
- Microsoft Learn, **Admin - WorkspaceInfo GetModifiedWorkspaces**: <https://learn.microsoft.com/en-us/rest/api/power-bi/admin/workspace-info-get-modified-workspaces>
- Microsoft Learn, **Items - List Semantic Models**: <https://learn.microsoft.com/en-us/rest/api/fabric/semanticmodel/items/list-semantic-models>
- Microsoft Learn, **Items - List Reports**: <https://learn.microsoft.com/en-us/rest/api/fabric/report/items/list-reports>
- Microsoft Learn, **Items - Get Semantic Model Definition**: <https://learn.microsoft.com/en-us/rest/api/fabric/semanticmodel/items/get-semantic-model-definition>
- Microsoft Learn, **Items - Get Report Definition**: <https://learn.microsoft.com/en-us/rest/api/fabric/report/items/get-report-definition>
- Microsoft Learn, **Power BI Desktop project report folder / PBIR**: <https://learn.microsoft.com/en-us/power-bi/developer/projects/projects-report>
- Microsoft Learn, **DAX INFO functions**: <https://learn.microsoft.com/en-us/dax/info-functions-dax>
- Microsoft Learn, **INFO.VIEW.MEASURES**: <https://learn.microsoft.com/en-us/dax/info-view-measures-function-dax>
- Microsoft Learn, **Execute DAX Queries (Arrow)**: <https://learn.microsoft.com/en-us/power-bi/developer/execute-dax-queries-arrow/overview>
- Microsoft Learn, **Remote Power BI MCP server**: <https://learn.microsoft.com/en-us/power-bi/developer/mcp/remote-mcp-server-get-started>
- Microsoft Learn, **Power BI connectivity with Semantic Link**: <https://learn.microsoft.com/en-us/fabric/data-science/semantic-link-power-bi>
