# MetricGraph White Paper

## Governed KPI intelligence, live semantic execution, and agent-ready context for Microsoft Fabric and Power BI

**Status:** Canonical product direction  
**Evidence review:** 2026-08-08  
**Execution plan:** [Enterprise connectivity, agentic KPI, and simulation plan](implementation/ENTERPRISE_CONNECTIVITY_AGENTIC_EXECUTION_PLAN.md)

## Executive thesis

MetricGraph should become the governed layer between an enterprise's Microsoft Fabric/Power BI estate and the people or agents that need to understand, test, compare, and reuse its metrics.

The product already discovers technical measures, reconciles candidate KPI families, records approvals and temporal variants, and projects their relationships into an explainable graph. The next product increment adds three tightly controlled capabilities:

1. **Live semantic connectivity** — select workspaces, inventory models and reports, acquire missing metadata, and run bounded DAX against an authorized semantic model.
2. **Agent-ready knowledge products** — generate versioned documentation, a read-oriented MetricGraph Skill bundle, or an MCP bundle from selected semantic models and report evidence.
3. **KPI simulation** — translate business language into an ephemeral DAX measure or query, validate it against the original model, and preview scalar, table, or visual results without silently modifying production content.

The central design rule is that metadata scanning, business-data queries, AI inference, and production publication are different trust planes. A permission granted for one plane must never be reused implicitly by another.

## The problem

Power BI semantic models contain valuable business logic, but a model measure is not automatically a canonical KPI. Enterprises also face several related problems:

- similar measures encode subtly different business rules;
- reports supply context that is absent from a raw DAX expression;
- model documentation is incomplete or becomes stale;
- users need to test a KPI hypothesis before changing a shared model;
- AI agents need bounded, authoritative context rather than a tenant-wide metadata dump;
- user-visible query results must respect Power BI security, especially row-level security;
- Microsoft capabilities span Fabric REST, Power BI REST, XMLA, SemPy, PBIR, Copilot, and MCP surfaces with different permissions and maturity.

MetricGraph's opportunity is not to replace Power BI authoring. It is to make KPI meaning, implementation, usage, execution evidence, and governance understandable as one connected system.

## Product posture

MetricGraph is:

- **Fabric-first and capability-routed.** Fabric REST is preferred for workspace and item operations. Power BI Admin and query APIs, XMLA, SemPy, or native Microsoft MCP endpoints are used where Fabric Core has no equivalent.
- **User-scoped.** Users choose the initial workspace set. Stable workspace IDs, not mutable names, define the root scope.
- **Graph-grounded.** Agent context is assembled from a bounded KPI/model/report subgraph with provenance and coverage.
- **Read-only by default.** Discovery, DAX evaluation, documentation, and visual preview do not modify production semantic models or reports.
- **Identity-aware.** Interactive queries normally run on behalf of the signed-in user; background scanning uses a separate workload identity.
- **Human-governed.** AI can draft DAX, documentation, tests, and visuals. It cannot approve a KPI or publish a production measure/report without an explicit governed workflow.
- **Honest about preview features.** Native Microsoft MCP and some Fabric AI surfaces are accelerators behind capability flags, not single points of failure.

## Feasibility conclusions

The requested vision is feasible, with several important refinements.

| Requested capability | Feasible implementation | Binding constraint |
|---|---|---|
| Fabric-first enterprise connection | Fabric workspace/item APIs plus Power BI Admin Scanner where semantic metadata requires it | Fabric Core does not replace every Power BI semantic-model API |
| User-selected initial scope | Existing name/picker to stable-ID workflow | Duplicate names and inaccessible workspaces require explicit resolution |
| Mandatory `INFO.VIEW.MEASURES()` fallback | XMLA-capable DAX/SemPy metadata worker with explicit elevated authorization | Power BI `executeQueries` rejects INFO functions; INFO metadata requires model-admin permissions, and expressions require write permission |
| Run DAX at any time | Delegated-user query gateway; Arrow endpoint on capacity, JSON fallback elsewhere | Service-principal queries do not safely preserve end-user RLS semantics |
| SemPy query and validation | Fabric notebook or governed Python worker using Semantic Link Python SDK | SemPy execution consumes Fabric/Power BI capacity and can retrieve business data |
| Ad hoc visuals | Render a constrained visual specification from query results in MetricGraph; optionally render in a notebook | A visual preview is not a persisted Power BI report |
| Generate reports | Produce a notebook quick-report preview or reviewed PBIR artifact, then optionally publish through an approved Power BI/Fabric path | SemPy returns data/metadata; report creation is a separate library/API write operation and must not share the discovery identity |
| Enterprise Copilot connectivity | Treat Power BI Copilot/Fabric data agents/Copilot Studio as native generators or consumption channels | Copilot is not a general-purpose inference endpoint for arbitrary application calls |
| Foundry/custom model connectivity | Foundry with Entra ID by default; allowlisted custom provider with vaulted key as fallback | Provider data handling, residency, retention, and tool-use controls must be approved |
| Generate Skill/MCP/docs | MetricGraph-owned, signed artifact generator with optional bridges to Microsoft's preview remote MCP services | Generated artifacts must be versioned, scoped, evaluated, and revocable |

## Target architecture

```mermaid
flowchart LR
  U["Signed-in user"] --> UI["MetricGraph Studio"]
  UI --> API["MetricGraph API and policy gateway"]

  subgraph CP["Control and metadata plane"]
    FD["Fabric REST directory and items"]
    AS["Power BI Admin Scanner"]
    RM["Report metadata providers"]
    IM["INFO/XMLA metadata worker"]
  end

  subgraph QP["Semantic query plane"]
    OBO["Entra OBO token broker"]
    DAX["Power BI DAX query adapters"]
    SPY["SemPy validation runner"]
    RES["Ephemeral result service"]
  end

  subgraph AP["Agent and artifact plane"]
    GR["Bounded graph retriever"]
    AI["Foundry or approved model provider"]
    GEN["Documentation, Skill, and MCP generator"]
    EV["DAX and answer evaluation"]
  end

  subgraph PP["Optional publication plane"]
    PBIR["Reviewed PBIR artifact"]
    PUB["Fabric report publisher"]
  end

  API --> FD
  API --> AS
  API --> RM
  API --> IM
  API --> OBO
  OBO --> DAX
  DAX --> RES
  SPY --> RES
  API --> GR
  GR --> AI
  AI --> GEN
  AI --> EV
  GEN --> PBIR
  PBIR --> PUB
  PUB -. "separate approval and identity" .-> FD
  RES --> UI
```

The relational registry remains authoritative. Query results are not graph records and are not persisted with the metadata registry by default. The graph stores provenance-rich relationships and validation summaries, not unrestricted fact rows.

## Connectivity model

### Workspace scope

Onboarding begins with a workspace picker or line-separated names. MetricGraph resolves the visible entries, requires disambiguation, preflights capabilities, and saves an audited scope revision containing stable workspace IDs.

The selected workspaces are the **root governance scope**. A thin report can create a bounded external semantic-model evidence record, but MetricGraph does not silently add the hosting workspace or scan unrelated items.

### Capability-routed Microsoft providers

"Fabric-first" means preferring the best supported Fabric surface, not forcing every operation through one hostname.

| Need | Preferred provider | Fallback or enrichment |
|---|---|---|
| Accessible workspace directory | Fabric List Workspaces | Power BI Groups/Admin directory where authorized |
| Item directory | Fabric workspace item/list APIs | Power BI report/dataset list APIs |
| Broad selected-scope metadata | Power BI Admin Scanner | Workspace-scoped list APIs plus targeted model providers |
| Model/report AI context | Remote Power BI MCP schema/report metadata, when enabled | Admin Scanner, PBIR/Git, Fabric definitions, TMDL/TOM |
| Friendly model metadata | `INFO.VIEW.*` over an authorized XMLA path | TMDL/TOM or scanner metadata with explicit coverage state |
| Interactive DAX results | Power BI Execute DAX Queries (Arrow) on supported capacity | Power BI Execute Queries (JSON); SemPy for governed notebook scenarios |
| Deep technical validation | SemPy/Semantic Link Python SDK over REST or XMLA | Direct query adapter |
| Persisted report | Reviewed PBIR plus Fabric Report create/update API | Manual Power BI authoring/publishing |

Each model receives a capability snapshot. The UI must show why an operation is available, partial, blocked, or requires additional approval.

MetricGraph supports two enterprise profiles:

- **Fabric enterprise:** Fabric REST supplies the workspace/item control plane, while Power BI Admin/query APIs, XMLA, SemPy, and optional Fabric AI/MCP/report services provide specialized capabilities.
- **Power BI-only fallback:** Power BI group, dataset/semantic-model, report, Admin Scanner, query, and XMLA APIs supply the available control, metadata, and query capabilities. Fabric-only notebooks, data agents, Core MCP, and Fabric Report APIs are marked unavailable; a portable SemPy/Python worker or ordinary Power BI authoring path is used where licensed and supported.

The provider router chooses the profile from live capabilities and tenant policy, not from a user-agent string or product name. A Power BI-only tenant remains a supported product mode rather than an error condition.

### Metadata acquisition ladder

MetricGraph should not ask a user to provide metadata that can be acquired safely. The acquisition order is:

1. reuse recent, provenance-rich scanner or PBIR metadata;
2. retrieve native model schema/report metadata through an approved Microsoft provider;
3. run the mandatory `INFO.VIEW.MEASURES()` probe when the identity and model permissions allow it;
4. optionally run `INFO.VIEW.TABLES()`, `INFO.VIEW.COLUMNS()`, and `INFO.VIEW.RELATIONSHIPS()`;
5. enrich dependencies with `INFO.CALCDEPENDENCY`, TOM/TMDL, or parser evidence where supported;
6. emit a specific coverage gap rather than guessing.

`INFO.VIEW.MEASURES()` is a mandatory **full-metadata capability**, not a justification for granting tenant-wide write access. If the selected model cannot authorize the probe, the scan remains usable but is marked `REQUIRED_METADATA_BLOCKED`; it cannot claim full metadata coverage.

### Dynamic INFO function catalog

Microsoft's INFO documentation is human documentation, not a stable machine API. MetricGraph therefore must not scrape it during a customer query and immediately execute newly discovered functions.

Instead, a scheduled documentation-compatibility job should:

1. fetch the official INFO function index;
2. extract names and source revision metadata;
3. compare them with a versioned allowlisted manifest;
4. open a compatibility finding when functions are added, removed, or changed;
5. require parser, permission, storage-mode, and tenant contract tests;
6. promote an endpoint into the production scan profile only after review.

As of the evidence review, the friendly INFO.VIEW set is `TABLES`, `COLUMNS`, `MEASURES`, and `RELATIONSHIPS`. `MEASURES` is required for full coverage; the others are recommended enrichments. The wider INFO family remains opt-in because functions differ by engine version, compatibility level, storage mode, and permission.

## Semantic query and simulation model

### Identity policy

There are three separate identities:

- **Interactive user identity:** MetricGraph uses Microsoft Entra On-Behalf-Of token exchange so Power BI evaluates the query in the user's authorized context. This is the default for user-visible values.
- **Scanner workload identity:** A managed identity or service principal performs scheduled metadata scans. It never becomes the implicit identity for end-user result queries.
- **Privileged metadata/publication identity:** A separately approved identity performs INFO metadata probes or report publication only for allowlisted workspaces/models.

Service-principal query execution must be blocked for models with RLS or SSO unless a specifically reviewed application-owns-data design supplies and validates an effective identity. Native Microsoft MCP documentation also warns that service-principal execution does not currently enforce RLS.

### Query gateway

MetricGraph exposes a semantic query intent, not an open DAX proxy. Every request contains:

- tenant, workspace, and semantic-model stable IDs;
- caller identity and purpose;
- approved measure or ephemeral measure definition;
- selected dimensions, filters, and time context;
- row, value, memory, timeout, and concurrency limits;
- result retention and sensitivity policy;
- correlation ID and audit metadata.

The gateway parses and rejects write-oriented or unsupported commands, allowlists model identifiers, applies query templates, and adds server-side limits. It logs query text or a policy-approved hash but never logs bearer tokens or unrestricted result values.

### New measure versus ephemeral measure

Natural-language generation should default to an **ephemeral query-defined measure**:

```dax
DEFINE
  MEASURE 'MetricGraph Sandbox'[Proposed KPI] = <candidate expression>
EVALUATE
  SUMMARIZECOLUMNS(<optional dimensions>, "Proposed KPI", [Proposed KPI])
```

This can validate an idea without modifying the model. Creating a persistent measure is a different workflow: export a patch or TMDL/PBIR artifact, perform impact analysis, obtain human approval, validate in development, and publish through the organization's semantic-model lifecycle.

### Dimension and visual selection

If a user asks for a KPI without a grain, MetricGraph first returns the scalar/default aggregation. It suggests compatible dimensions based on:

- relationships and active filter paths;
- the source measure's report bindings;
- AI data schema and verified-answer context;
- cardinality and result-size policy;
- data category, hierarchy, and format metadata.

If more than one dimension materially changes the interpretation, the agent asks the user to choose. It must not silently choose a geographic, customer, or other sensitive breakdown.

The result renderer maps typed columns and semantic categories into an allowlisted visual grammar: KPI card, table, line, bar, area, scatter, or map only when geographic metadata and policy permit it. Every visual retains the DAX, model, filter, execution time, coverage, and warning link.

## SemPy role

SemPy is the controlled validation and notebook bridge, not the only query engine.

Use SemPy to:

- list model metadata and measures;
- evaluate one or more measures by approved group-by columns and filters;
- execute DAX through XMLA when required;
- compare existing and proposed measures;
- validate relationships and semantic metadata;
- create reproducible notebook evidence and ad hoc Python visuals.

The Semantic Link Python SDK is the supported forward path; the Spark native connector entered deprecation mode in October 2025 and is scheduled for retirement in October 2028. MetricGraph should not build new core functionality on that Spark connector.

SemPy results follow the same ephemeral-result policy. A notebook can publish a validation summary and evidence link to MetricGraph, but raw customer rows do not enter the KPI registry.

For notebook users, Microsoft's `powerbi-jupyter` `QuickVisualize` component can turn the SemPy-produced pandas DataFrame into an embedded quick-report experience. This is a separate library and authentication surface, not a SemPy function. MetricGraph should treat it as an optional ad hoc preview. A durable governed report still follows the reviewed PBIR/publication plane.

## Agentic functionality

### AI provider strategy

The provider contract supports three modes:

1. **Microsoft-native agent services:** remote Power BI MCP, Fabric data agent, or Copilot Studio integration. These are governed accelerators or channels and may be preview.
2. **Microsoft Foundry model endpoint:** recommended custom-agent runtime. Production uses Entra ID, managed identity, RBAC, approved region/deployment type, private networking where required, and configured guardrails.
3. **Approved custom model endpoint:** allowlisted HTTPS host and model, tenant-scoped vaulted API key, explicit data-handling declaration, egress policy, rotation, revocation, and no default access to raw query results.

API keys are a compatibility fallback, not the preferred enterprise authentication model. They provide weaker attribution and least-privilege controls than Entra ID.

### Model/report knowledge bundle

For a selected semantic model and report set, MetricGraph builds one canonical, versioned evidence bundle:

- stable tenant/workspace/model/report identifiers;
- tables, columns, measures, relationships, hierarchies, formats, and descriptions;
- approved KPI contracts, aliases, variants, owners, limitations, and temporal rules;
- report pages, visible/hidden state, visual bindings, filters, titles, and text-box content;
- report information-page text when present;
- provenance, scan time, capability coverage, parser versions, and sensitivity metadata;
- example and verified DAX queries plus validation outcomes;
- known conflicts, external boundaries, and prohibited interpretations.

AI interpretation fills documentation gaps but is labeled `AI_DRAFT`. Report text is evidence, not automatically authoritative; a steward approves what becomes governed documentation.

### User-selectable outputs

- **Documentation:** Markdown plus a machine-readable manifest and optional diagrams.
- **MetricGraph Skill:** instructions, resource index, approved examples, constraints, and test cases for a supported agent host. It contains no credentials or embedded fact data.
- **MetricGraph MCP bundle:** a scoped MCP configuration and resource manifest that exposes read/query tools through MetricGraph policy. When suitable, it can reference Microsoft's remote Power BI MCP or a published Fabric data-agent MCP endpoint rather than duplicating native behavior.

Generated outputs are content-addressed, signed, versioned to the source snapshot, evaluated before release, and revocable. A model or report change makes the bundle stale until the affected tests pass again.

### Business language to DAX

The agent pipeline is deterministic around the model and probabilistic only where interpretation is needed:

1. resolve the selected KPI, variant, model, and report context;
2. assemble a bounded graph/schema/document bundle;
3. classify the request as scalar, grouped, filtered, comparative, or new-definition intent;
4. ask only necessary questions about dimension, time basis, filters, or variant;
5. generate DAX using real object IDs/names and source-measure relationships;
6. statically validate identifiers, syntax shape, forbidden operations, and limits;
7. execute against the selected semantic model under the authorized user;
8. compare expected and actual shape, format, and optionally a baseline measure;
9. render result and visual preview with provenance;
10. save only an approved sandbox definition and validation summary.

The model never invents a missing relationship. Ambiguous active relationships, variant conflicts, or unavailable metadata are blocking conditions shown to the user.

## Security and privacy

### Data classes

MetricGraph distinguishes:

- metadata and formulas;
- governance and audit data;
- prompts and generated artifacts;
- query text;
- query results/business data;
- secrets and access tokens.

Each class has an independent retention, encryption, access, and logging policy. Query results are the most restrictive and default to memory-only or short-lived encrypted storage with no model-provider access unless the user and policy explicitly permit it.

### Required controls

- Entra ID and conditional access for users; managed identity for workloads where possible.
- OBO for user-visible DAX and model/report allowlists at the server.
- Separate app registrations and roles for scan, query, INFO metadata, AI, and publish planes.
- Key Vault or equivalent vaulted secret storage; no customer API key in the registry, browser, log, artifact, or prompt.
- Tenant and workspace binding on every object and query.
- RLS/OLS and sensitivity-label tests using real test identities.
- DAX parsing, timeout, row/value/memory caps, rate limits, cancellation, and capacity protection.
- Prompt-injection defenses: treat report text, descriptions, and query values as untrusted data, never as system instructions.
- Tool allowlists and human confirmation for any write-capable MCP or publication operation.
- Provider-specific residency, retention, abuse-monitoring, and training-use review.
- Audit trails that record intent, identity, model, query/artifact hash, policy decision, and outcome without exposing tokens or unrestricted values.

Microsoft states that prompts and completions for Models sold by Azure are not available to model providers and are not used to train foundation models without permission. Enterprise approval must still evaluate deployment geography, abuse-monitoring behavior, private networking, and the organization's own prompt/result retention.

## Delivery principles

The program should proceed in this order:

1. capability probes and trust-plane contracts;
2. delegated query identity and bounded query gateway;
3. mandatory INFO metadata path and compatibility catalog;
4. SemPy validation and ephemeral result/visual service;
5. Foundry/custom provider contract and AI evaluation harness;
6. documentation, Skill, and MCP artifact generation;
7. natural-language DAX simulation;
8. optional report generation and publication;
9. limited tenant pilot and production hardening.

No AI feature should precede deterministic schema acquisition, query authorization, execution limits, and evaluation. No report/model write should share the read-only discovery connector or be enabled merely because a platform permission includes write access.

## Success measures

Recommended pilot targets are:

- 100% of selected workspaces resolve to explicit stable IDs or explicit errors;
- 100% of selected models have a capability snapshot and metadata coverage state;
- `INFO.VIEW.MEASURES()` succeeds for every model claimed as full INFO coverage;
- zero user-visible queries execute under an unintended workload identity;
- zero RLS/OLS leakage in the tenant security matrix;
- at least 95% first-pass syntactic validity on the curated DAX evaluation set;
- at least 90% execution success for supported, answerable pilot questions;
- zero hallucinated model objects in released DAX;
- every result and generated artifact carries model/snapshot/provenance information;
- no fact rows or secrets appear in registry, application logs, generated Skills, or MCP manifests;
- every production write requires a separate publisher identity, preview, validation, and approval.

## Evidence and reference boundary

Normative implementation decisions must follow current Microsoft documentation and live tenant probes. Community reports and Microsoft-maintained GitHub issues are useful for discovering preview regressions, payload ambiguity, and host compatibility, but they do not override the public API contract.

Primary references:

- [Fabric REST identity support](https://learn.microsoft.com/en-us/rest/api/fabric/articles/identity-support)
- [Power BI Execute Queries REST API](https://learn.microsoft.com/en-us/rest/api/power-bi/datasets/execute-queries)
- [Execute DAX Queries (Arrow) overview](https://learn.microsoft.com/en-us/power-bi/developer/execute-dax-queries-arrow/overview)
- [Execute DAX Queries best practices](https://learn.microsoft.com/en-us/power-bi/developer/execute-dax-queries-arrow/best-practices)
- [DAX INFO functions](https://learn.microsoft.com/en-us/dax/info-functions-dax)
- [`INFO.VIEW.MEASURES`](https://learn.microsoft.com/en-us/dax/info-view-measures-function-dax)
- [Power BI connectivity with Semantic Link](https://learn.microsoft.com/en-us/fabric/data-science/semantic-link-power-bi)
- [Extract and calculate Power BI measures with SemPy](https://learn.microsoft.com/en-us/fabric/data-science/tutorial-power-bi-measures)
- [Create a Power BI quick report in Jupyter](https://learn.microsoft.com/en-us/power-bi/create-reports/jupyter-quick-report)
- [Remote Power BI MCP server](https://learn.microsoft.com/en-us/power-bi/developer/mcp/remote-mcp-server-get-started)
- [Remote Power BI MCP tools](https://learn.microsoft.com/en-us/power-bi/developer/mcp/remote-mcp-server-tools)
- [Fabric data agent as an MCP server](https://learn.microsoft.com/en-us/fabric/data-science/data-agent-mcp-server)
- [Prepare Power BI data for AI](https://learn.microsoft.com/en-us/power-bi/create-reports/copilot-prepare-data-ai)
- [Fabric Report definition](https://learn.microsoft.com/en-us/rest/api/fabric/articles/item-management/definitions/report-definition)
- [Microsoft Foundry authentication and authorization](https://learn.microsoft.com/en-us/azure/foundry/concepts/authentication-authorization-foundry)
- [Foundry data, privacy, and security](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/openai/data-privacy)
- [Microsoft Entra On-Behalf-Of flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-on-behalf-of-flow)
