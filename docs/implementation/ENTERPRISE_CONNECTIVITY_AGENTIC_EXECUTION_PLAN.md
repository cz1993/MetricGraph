# Enterprise Connectivity, Agentic KPI, and Simulation Execution Plan

## Status and authority

**Status:** Proposed, execution-ready roadmap  
**Prepared:** 2026-08-08  
**Product direction:** [`../WHITEPAPER.md`](../WHITEPAPER.md)  
**Architecture decision:** [`../architecture/ADR-004-enterprise-query-and-agent-trust-planes.md`](../architecture/ADR-004-enterprise-query-and-agent-trust-planes.md)

This plan begins from the implemented MetricGraph baseline. It does not reopen the delivered graph, registry, workspace-scope, classification, reconciliation, or sandbox foundations unless a new contract requires a bounded extension.

## 1. Objective

Deliver a production-shaped enterprise increment in which an authorized user can:

1. connect MetricGraph to Microsoft Fabric/Power BI with Microsoft Entra ID;
2. choose the workspaces that define the initial scan scope;
3. acquire missing model metadata, with `INFO.VIEW.MEASURES()` required for a full INFO-coverage claim;
4. run bounded DAX against any authorized selected semantic model and receive typed results;
5. use SemPy for controlled validation, comparisons, notebook evidence, and ad hoc visuals;
6. connect an approved Microsoft Foundry or custom AI provider without leaking secrets or data;
7. generate documentation, a MetricGraph Skill bundle, or a MetricGraph MCP bundle from selected models and reports;
8. describe a KPI or variant in business language, receive executable DAX, validate it against the source model, choose a dimension when necessary, and preview a visual;
9. perform the workflow in the Sandbox without modifying production content;
10. optionally generate a reviewed PBIR report artifact and publish it only through a separately approved write profile.

## 2. Non-negotiable decisions

### 2.1 Fabric-first means capability routing

Use Fabric REST for workspace/item operations where it is the supported surface. Use Power BI Admin Scanner and Power BI query APIs for semantic-model capabilities that Fabric Core does not expose. Do not build a fake Fabric-only abstraction that hides required Power BI calls.

The router exposes two supported profiles:

| Profile | Control/metadata/query path | Expected unavailable capabilities |
|---|---|---|
| Fabric enterprise | Fabric workspace/items by default; Power BI Admin/query and XMLA where specialized; SemPy/Fabric services when approved | Only tenant/capacity/preview-specific features |
| Power BI-only | Power BI groups, datasets/semantic models, reports, Admin Scanner, query REST, and XMLA; portable Python/SemPy where supported | Fabric notebooks/data agents/Core MCP/Fabric report publication unless Fabric becomes available |

Fallback is per capability, not a silent all-or-nothing retry. The UI records the chosen provider and limitation.

### 2.2 Workspace scope is user-selected and stable-ID based

The existing Connections workflow remains the entry point. Workspace names are a user convenience; versioned workspace IDs are the authoritative root scope. No dependency workspace is added silently.

### 2.3 Four trust planes remain separate

| Plane | Data/operation | Default identity | Default posture |
|---|---|---|---|
| Control and metadata | workspace/item inventory, definitions, model metadata | dedicated workload identity | read-only, selected scope |
| Semantic query | DAX and query results | delegated signed-in user via OBO | read-only, RLS/OLS aware, bounded |
| Agent and artifact | prompts, graph context, docs/Skill/MCP drafts | managed identity to approved AI provider | no raw results unless policy allows |
| Publication | persistent semantic-model/report changes | separate publisher identity | disabled until explicitly approved |

No token, role, or capability crosses planes implicitly.

### 2.4 `INFO.VIEW.MEASURES()` is mandatory for full INFO coverage, not for basic inventory

The ordinary Power BI `executeQueries` endpoint explicitly rejects INFO functions. The INFO documentation also requires semantic-model admin permissions; the `Expression`, `DetailRowsDefinition`, and `FormatStringDefinition` fields are returned only with write permission.

Therefore:

- use XMLA/SemPy or another contract-tested Analysis Services path for the INFO probe;
- authorize it per selected model or approved workspace, not tenant-wide by convenience;
- record `REQUIRED_METADATA_BLOCKED` when it cannot run;
- continue the baseline scanner inventory with partial coverage rather than failing the entire estate scan;
- never label that model `FULL_INFO_COVERAGE` without a successful probe from the current compatibility profile.

### 2.5 User-visible DAX uses delegated identity by default

The API exchanges the signed-in user's token through Entra OBO for the downstream Power BI resource. A service principal is reserved for background metadata and tightly controlled application-owned scenarios. It must not be the default query identity because Power BI and native Power BI MCP guidance state that service-principal queries do not apply RLS in the same way as authenticated-user queries.

### 2.6 Generated measures are ephemeral first

The first implementation creates a query-scoped measure with `DEFINE MEASURE`; it does not write a measure to the connected model. Persisting a measure requires a separate development artifact, impact review, validation, and publication gate.

### 2.7 Native Microsoft MCP is an accelerator, not the only provider

The preview remote Power BI MCP can execute DAX, return model schema, return report metadata including text boxes, and optionally generate DAX with Copilot. MetricGraph should prototype and contract-test it behind a feature flag. The stable fallback remains MetricGraph's provider abstraction over documented REST/XMLA/PBIR sources.

### 2.8 Dynamic docs reflection is review-driven

The production runtime does not scrape Microsoft Learn and execute newly discovered INFO functions. A scheduled compatibility job detects documentation changes and produces a review finding. Only reviewed, tested functions enter the allowlist.

## 3. Current baseline and delta

### Implemented now

- workspace-name resolution, duplicate disambiguation, stable-ID scope, preflight, and audited scan jobs;
- Fabric workspace directory and Power BI Admin Scanner provider abstractions;
- client-credential and managed-identity token providers;
- throttling, pagination, LRO polling, retry, redaction, and explicit coverage gaps;
- semantic model, report, measure, dimension, lineage, endorsement, PBIR usage, classification, reconciliation, governance, sandbox, and graph records;
- Fastify API, React Studio, PostgreSQL/in-memory repositories, synthetic estate, tests, and OpenAPI generation;
- a Sandbox lifecycle, but not live DAX generation/execution;
- a metadata-only security boundary with no fact result persistence or production write-back.

### Missing for this goal

- delegated user token acquisition/OBO and downstream claims-challenge handling;
- a semantic-query provider contract and policy gateway;
- Arrow and JSON DAX result adapters;
- XMLA/INFO metadata runner and versioned INFO catalog;
- SemPy execution bridge and notebook evidence protocol;
- typed ephemeral query-result storage and visual grammar;
- AI provider registry, secret indirection, prompt policy, and evaluation harness;
- model/report knowledge-bundle builder;
- documentation, Skill, and MCP artifact generators;
- natural-language-to-DAX orchestration and repair loop;
- report artifact authoring/publishing boundary;
- enterprise query/AI threat controls and tenant validation evidence.

## 4. Target component map

The names below are proposed boundaries, not a requirement to create empty packages before a vertical slice needs them.

| Component | Proposed location | Responsibility |
|---|---|---|
| Microsoft capability router | extend `packages/fabric-connector` | choose Fabric, Power BI, native MCP, XMLA, or fallback provider and report why |
| Entra token broker | `packages/microsoft-identity` | delegated OBO, app-only/managed identity, token cache, claims challenge, audience binding |
| Semantic query gateway | `packages/semantic-query` | intent validation, DAX policy, adapter selection, limits, cancellation, typed result stream |
| INFO catalog/prober | `packages/semantic-metadata` | versioned INFO manifest, XMLA probes, schema normalization, docs drift findings |
| SemPy runner | `services/sempy-runner` or a Fabric notebook definition | controlled jobs for metadata, validation, comparison, and notebook evidence |
| Result/visual service | `packages/query-results` plus Studio components | ephemeral result lease, typed schema, format metadata, safe chart specification |
| AI provider layer | `packages/ai-runtime` | Foundry Entra provider, custom keyed provider, egress/prompt policy, tool policy |
| Context assembler | `packages/agent-context` | bounded graph/model/report/KPI evidence bundle with provenance and token budget |
| Artifact generator | `packages/agent-artifacts` | documentation, Skill, MCP manifest, signing, versioning, staleness, revocation |
| DAX agent workflow | API orchestration plus worker jobs | intent, clarification, generation, static validation, execution, repair, evaluation |
| Optional PBIR publisher | `packages/report-publication` | artifact validation, preview, Fabric Report create/update under separate identity |

The first vertical slice may keep several components inside existing packages. Extraction happens only when provider or security boundaries are proven.

## 5. Capability model

Add capability records at tenant, workspace, and semantic-model granularity.

### Required capability keys

```text
FABRIC_WORKSPACE_DIRECTORY
POWER_BI_ADMIN_METADATA_SCAN
POWER_BI_REMOTE_MCP_SCHEMA
POWER_BI_REMOTE_MCP_REPORT_METADATA
POWER_BI_REMOTE_MCP_GENERATE_DAX
POWER_BI_EXECUTE_DAX_ARROW
POWER_BI_EXECUTE_QUERY_JSON
XMLA_READ
INFO_VIEW_MEASURES
INFO_VIEW_TABLES
INFO_VIEW_COLUMNS
INFO_VIEW_RELATIONSHIPS
SEMPY_MEASURE_EVALUATION
SEMPY_DAX_EXECUTION
POWER_BI_JUPYTER_QUICK_REPORT
AI_FOUNDRY_ENTRA
AI_CUSTOM_KEYED
ARTIFACT_DOCUMENTATION
ARTIFACT_SKILL
ARTIFACT_MCP
PBIR_ARTIFACT_GENERATION
FABRIC_REPORT_PUBLICATION
```

### Capability states

```text
AVAILABLE
AVAILABLE_PREVIEW
AVAILABLE_WITH_USER_CONSENT
ADDITIONAL_PERMISSION_REQUIRED
TENANT_SETTING_REQUIRED
CAPACITY_REQUIRED
UNSUPPORTED_MODEL
UNAVAILABLE
DEGRADED
STALE_COMPATIBILITY_TEST
```

Every state includes provider, API/tool version, identity class, required tenant setting, required item permission, tested model/storage modes, last probe, limitation, and fallback chain.

## 6. Data and contract extensions

### 6.1 Registry records

Add migrations only as a delivery slice needs them.

| Record | Persisted content | Must not contain |
|---|---|---|
| `identity_policy` | tenant, plane, allowed auth modes, audience, scope, RLS rule | access/refresh tokens, client secrets |
| `model_capability_snapshot` | model ID, capabilities, provider versions, checked time, evidence | result rows |
| `info_function_manifest` | function name, class, source URL/revision, allowlist status, expected schema | arbitrary executable DAX |
| `metadata_probe_run` | model, function, identity class, status, schema hash, limitations | raw token, unredacted sensitive error |
| `query_execution` | intent, model, caller object ID, query hash/text by policy, timings, counts, status | bearer token, unrestricted row values |
| `result_lease` | encrypted blob reference, schema, expiry, sensitivity, owner | provider key, indefinite result cache |
| `ai_provider_profile` | type, endpoint alias, deployment/model, auth mode, region, policy flags | raw API key |
| `context_bundle` | source snapshot IDs, graph boundary, manifest hash, coverage | unrestricted fact data |
| `generated_artifact` | type, version, manifest, source hashes, review/eval state, revocation | credentials or live result rows |
| `agent_evaluation` | test case, expected properties, outcome, DAX/result hashes | unnecessary customer prompts/results |

All records are tenant-bound. Model and report IDs are composite with tenant/workspace identity, not globally trusted UUIDs.

### 6.2 Query request

```json
{
  "semanticModelId": "model-guid",
  "workspaceId": "workspace-guid",
  "purpose": "SANDBOX_PREVIEW",
  "mode": "GENERATED_MEASURE",
  "measure": {
    "name": "Proposed Adjusted Margin",
    "expression": "DIVIDE([Adjusted Profit], [Net Revenue])"
  },
  "dimensions": ["Date[Fiscal Month]"],
  "filters": [],
  "limits": {
    "maxRows": 500,
    "timeoutSeconds": 30
  }
}
```

The server derives tenant, user, allowed model, provider, maximum limits, and result policy. It never trusts those fields from browser input.

### 6.3 Query response

```json
{
  "executionId": "query_...",
  "provider": "POWER_BI_EXECUTE_DAX_ARROW",
  "modelSnapshotId": "snapshot_...",
  "schema": [{ "name": "Fiscal Month", "type": "string" }],
  "resultLease": { "id": "result_...", "expiresAt": "..." },
  "rowCount": 24,
  "truncated": false,
  "format": { "Proposed Adjusted Margin": "0.0%" },
  "warnings": [],
  "visualSuggestions": ["line", "table"]
}
```

The result lease endpoint verifies the same caller and tenant, applies download policy, and expires automatically.

### 6.4 Proposed API surface

```text
POST /api/v1/connections/microsoft/capabilities:probe
GET  /api/v1/models/:modelId/capabilities
POST /api/v1/models/:modelId/metadata:probe-info
GET  /api/v1/metadata/info-functions

POST /api/v1/models/:modelId/queries:plan
POST /api/v1/models/:modelId/queries:execute
POST /api/v1/query-executions/:id/cancel
GET  /api/v1/query-executions/:id
GET  /api/v1/result-leases/:id

POST /api/v1/models/:modelId/sempy-validations
GET  /api/v1/sempy-validations/:id

GET  /api/v1/ai/providers
POST /api/v1/ai/providers/:id:probe
POST /api/v1/models/:modelId/context-bundles
POST /api/v1/context-bundles/:id/artifacts
GET  /api/v1/artifacts/:id
POST /api/v1/artifacts/:id/revoke

POST /api/v1/sandbox/dax-drafts
POST /api/v1/sandbox/dax-drafts/:id:validate
POST /api/v1/sandbox/dax-drafts/:id:execute
POST /api/v1/sandbox/dax-drafts/:id:render

POST /api/v1/report-artifacts
POST /api/v1/report-artifacts/:id:validate
POST /api/v1/report-artifacts/:id:publish
```

OpenAPI schemas must distinguish current implemented routes from proposed routes until code lands.

## 7. Workstreams and delivery gates

### Phase 0 — Tenant capability laboratory and contract decisions

**Purpose:** Prove which current Microsoft paths work in the target tenant before production code depends on them.

Deliver:

- a one-workspace, one-model non-production test scope;
- identity inventory for scanner, interactive query user, INFO metadata user, SemPy runner, and optional publisher;
- read-only probes for Fabric List Workspaces/items and Power BI Admin Scanner;
- delegated-user and service-principal DAX probes on non-RLS and RLS models;
- Arrow and JSON endpoint compatibility results;
- XMLA/SemPy `INFO.VIEW.MEASURES()` result and field-visibility evidence;
- remote Power BI MCP schema/report/query/generation tool probes if tenant preview is enabled;
- report information-page text-box retrieval proof;
- capacity, tenant setting, licensing, sensitivity-label, and regional-policy findings;
- a signed capability baseline with exact API/tool versions and dates.

Gate:

- no production model is queried;
- no permission is broader than the named test scope unless the Admin Scanner tenant design requires it and persistence remains scope-bounded;
- RLS behavior is demonstrated with at least two test identities;
- every requested capability is classified as available, preview, blocked, or deferred with evidence.

### Phase 1 — Identity and policy foundation

Deliver:

- plane-specific Entra app/managed-identity configuration contracts;
- OBO token broker for the Power BI audience;
- issuer, audience, tenant, object-ID, role, consent, and claims-challenge validation;
- cache partitioning by tenant/user/resource/scope with encrypted server-side storage;
- identity policy records and capability-aware authorization middleware;
- model/workspace allowlist enforcement;
- synthetic token provider and negative test fixtures;
- enterprise UI that shows which identity will run an operation.

Gate:

- token substitution, audience confusion, tenant confusion, replay, expired token, and missing-consent tests pass;
- no token appears in structured logs, errors, database, browser storage, snapshots, or tests;
- scanner token cannot call query routes; publisher token cannot be selected by query routes.

### Phase 2 — INFO metadata and compatibility catalog

Deliver:

- a versioned manifest initially containing the four current `INFO.VIEW` functions;
- `INFO.VIEW.MEASURES()` normalized schema and required-field validation;
- optional tables, columns, and relationships probes;
- XMLA/Analysis Services query adapter or SemPy-backed equivalent;
- per-model field-visibility and permission diagnostics;
- merger rules that preserve scanner/PBIR/TMDL provenance rather than overwriting it;
- scheduled Microsoft Learn reconciliation that creates a review finding when the documented list changes;
- fixture snapshots for at least two engine/compatibility profiles.

Gate:

- full coverage cannot be recorded without successful mandatory probe;
- schema drift fails closed and retains the prior parser;
- a new function found in documentation cannot execute until allowlisted and contract-tested;
- expression/DAX visibility is represented separately from measure-row visibility.

### Phase 3 — Bounded DAX query gateway

Deliver:

- query intent and policy schemas;
- DAX parser/validator adequate to reject unsupported command families and arbitrary multi-model access;
- Arrow Execute DAX Queries adapter with streaming decode and typed schema;
- JSON Execute Queries fallback with documented row/value/size limits;
- provider selection by capacity and capability;
- server-generated `TOPN`/row limits, timeout, memory/response bounds, cancellation, rate limits, and concurrency limits;
- query execution audit and redacted diagnostics;
- result leases with short configurable TTL and encrypted storage, using memory for the first local slice;
- scalar/default aggregation and selected-dimension templates;
- direct user-auth RLS and OLS test matrix.

Gate:

- an arbitrary endpoint URL, workspace, or model cannot be supplied by a client;
- query results are not written to the KPI registry or logs;
- cross-user result-lease access fails;
- RLS test users receive different expected results and the service principal is blocked from that path;
- throttling/capacity protection and cancellation are proven.

### Phase 4 — SemPy validation and visual result plane

Deliver:

- a version-pinned Semantic Link Python SDK environment;
- job protocol for `list_measures`, `evaluate_measure`, `evaluate_dax`, dependency/relationship checks, and A/B comparison;
- Fabric notebook reference implementation plus a portable worker decision record;
- notebook/service authentication and OneLake/result retention policy;
- callback or polling protocol that publishes only validation summaries and an evidence link;
- optional `powerbi-jupyter` `QuickVisualize` experiment that converts an approved SemPy DataFrame into a notebook quick-report preview, with its separate authentication and save behavior made explicit;
- typed result-to-visual inference rules;
- allowlisted visual spec and accessible Studio renderer;
- downloadable result disabled by default and policy-controlled;
- notebook evidence template with model ID, DAX, filters, dimensions, runtime, package version, and result hash.

Gate:

- SemPy and direct query results reconcile within an agreed tolerance for fixture and tenant test cases;
- a notebook quick report, if enabled, is labeled an ad hoc preview and cannot publish through the read-only SemPy/scanner identity;
- runtime/package drift is detected;
- the deprecated Semantic Link Spark connector is not a core dependency;
- no raw business result enters registry/graph records;
- visual selection has deterministic tests and accessible table fallback.

### Phase 5 — AI provider and context foundation

Deliver:

- provider-neutral completion/tool contract;
- Foundry provider using Entra ID/managed identity and least-privilege RBAC;
- custom provider with endpoint allowlist, TLS requirements, Key Vault secret reference, rotation/revocation, and per-provider data policy;
- optional native Power BI MCP and Fabric data-agent adapters behind preview flags;
- model deployment, region, API version, content-filter, residency, and retention metadata;
- bounded graph/context assembler with token budget and provenance;
- prompt-injection boundaries that quote report text and model descriptions as untrusted evidence;
- prompt template versioning and output schemas;
- cost, latency, rate, failure, and redaction telemetry without raw prompt/result logging by default;
- provider kill switch.

Gate:

- Foundry keyless mode works before any API-key production mode is accepted;
- custom provider cannot receive query results unless its approved policy allows that data class;
- prompt injection in report text cannot change system/tool policy;
- model output cannot select a different tenant/workspace/model;
- filtered, malformed, timed-out, and unavailable-provider responses fail safely.

### Phase 6 — Documentation, Skill, and MCP artifacts

Deliver:

- canonical model/report context-bundle schema;
- report information-page detection using report text-box/page evidence;
- deterministic documentation skeleton populated from source evidence;
- clearly labeled AI draft interpretation for missing descriptions;
- documentation generator producing Markdown and JSON manifest;
- Skill bundle generator with instructions, resource index, approved examples, limitations, and tests;
- read-oriented MetricGraph MCP bundle/config with scoped tools and resources;
- optional delegation references to the remote Power BI MCP or published Fabric data-agent MCP endpoint;
- content hash, source snapshot IDs, signature, evaluator results, reviewer, expiry/staleness, and revocation;
- diff view between artifact versions.

Initial MetricGraph MCP tools:

```text
get_kpi_family
get_model_schema_summary
get_report_usage_context
resolve_kpi_for_context
draft_dax_query
validate_dax_query
execute_dax_query
render_query_result
get_change_blast_radius
get_coverage_and_limitations
```

The MCP must not initially expose KPI approval, semantic-model writes, report writes, deletion, credential management, or unrestricted query execution.

Gate:

- generated bundles contain no token, key, email beyond approved identity metadata, raw fact row, or unsupported assertion;
- every claim traces to source evidence or is labeled AI draft;
- stale source snapshots prevent release without re-evaluation;
- adversarial MCP tool calls cannot bypass MetricGraph authorization or result limits.

### Phase 7 — Natural language to DAX and Sandbox simulation

Deliver:

- intent classifier for existing measure, variant, projection, comparison, and new-definition requests;
- retrieval of the selected measure, dependencies, relationships, active variant, report uses, descriptions, AI instructions, and verified answers;
- clarification rules for ambiguous KPI, time basis, dimension, filter, or relationship;
- ephemeral `DEFINE MEASURE` generation;
- identifier/schema validation, DAX parse/compile validation, and query-plan limits;
- execute-and-repair loop with a maximum of two repair attempts and no retry on unchanged failure;
- default scalar result plus recommended compatible dimensions;
- user-selected dimension/filter execution and visual preview;
- A/B comparison to original measure or variant;
- Sandbox record containing definition, intent, owner, model binding, expiry, validation summary, and result hash;
- promotion only to a governed draft, preserving the existing trust boundary.

Gate:

- released DAX references only real model objects;
- ambiguous relationships or variants block rather than guess;
- the agent cannot execute until the user confirms the model and any sensitive dimension;
- deterministic evaluation set meets the pilot thresholds in section 10;
- sandbox result is reproducible while the source snapshot remains current;
- production model remains unchanged.

### Phase 8 — Gated report artifact and publication

Deliver only after Phases 0–7 pass:

- minimal PBIR report artifact generation bound by connection to the selected semantic model;
- page/visual/layout authoring through validated PBIR schemas;
- offline schema and binding validation;
- rendered preview and accessibility review;
- separate development/test workspace and publisher identity;
- Fabric Report create/update adapter with LRO, idempotency, sensitivity-label policy, rollback/replace strategy, and audit;
- manual approval and explicit target selection before publish;
- no update of an existing report unless a reviewed change workflow explicitly authorizes it.

Gate:

- generated PBIR opens and renders against a fixture and authorized test model;
- model object bindings validate before upload;
- only the publisher identity can call publication routes;
- no production publication occurs during pilot acceptance;
- rollback/recovery is proven in the test workspace.

### Phase 9 — Pilot, hardening, and production decision

Deliver:

- one business domain, 1–3 workspaces, and a curated set of models/reports;
- named steward, model owner, security owner, Fabric admin, AI platform owner, and pilot users;
- RLS/OLS/sensitivity test corpus;
- DAX question/answer and expected-query corpus;
- load, throttling, capacity, cancellation, failure, and recovery evidence;
- privacy and threat-model sign-off;
- operational dashboards, alerts, runbooks, backup/restore, package/version pinning, and kill switches;
- user feedback and false-confidence review;
- go/no-go record for expanded scope and any write-enabled profile.

Gate:

- all final acceptance criteria pass with live tenant evidence;
- preview-only dependencies have tested fallbacks;
- known failures are documented with owner and mitigation;
- expansion is an explicit scope revision, not an automatic scan broadening.

## 8. Recommended pull-request sequence

Keep each batch local-first and independently reviewable.

| PR | Scope | Key proof |
|---|---|---|
| 1 | capability and identity contracts; no live mutation | schemas, negative auth tests, docs |
| 2 | OBO broker and plane-specific authorization | token/audience/tenant isolation tests |
| 3 | semantic query core plus synthetic adapter | parser, policy, cancellation, result lease tests |
| 4 | JSON Power BI query adapter | official limits, throttling, redaction contract tests |
| 5 | Arrow query adapter | streaming/type fidelity/backpressure tests |
| 6 | INFO manifest and XMLA/SemPy metadata probe | mandatory field, permission, schema-drift tests |
| 7 | SemPy validation job and evidence contract | direct/SemPy reconciliation |
| 8 | result visual grammar and Sandbox query UI | accessible table/chart browser tests |
| 9 | Foundry provider, custom provider policy, context assembler | egress, injection, secret, failure tests |
| 10 | documentation artifact generator | provenance and no-data/no-secret checks |
| 11 | Skill and read-only MCP bundle generator | tool authorization and revocation tests |
| 12 | natural-language DAX orchestration | offline eval plus bounded tenant eval |
| 13 | PBIR artifact generation | schema/binding/render tests; no publication |
| 14 | optional test-workspace publisher | separate identity, LRO, recovery proof |
| 15 | pilot hardening and runbooks | live acceptance evidence |

Batch adjacent slices only after their local gates are green. Do not use hosted CI to debug provider contracts.

### 8.1 Indicative effort and critical path

These are engineering ranges for planning, not commitments; tenant approvals and preview defects can dominate elapsed time.

| Work package | Indicative focused effort | Critical dependency |
|---|---:|---|
| Phase 0 capability lab | 1–2 person-weeks | tenant admin, test models, preview/licensing decisions |
| Identity/policy foundation | 2–3 person-weeks | Entra app/consent design |
| INFO metadata/catalog | 2–3 person-weeks | XMLA/permission proof |
| DAX gateway and result leases | 3–5 person-weeks | identity foundation and capacity endpoints |
| SemPy and visual plane | 2–4 person-weeks | query/result contracts and Fabric runtime decision |
| AI providers/context | 3–4 person-weeks | Foundry/security approval |
| Documentation/Skill/MCP artifacts | 3–5 person-weeks | stable context bundle and provider policy |
| Natural-language DAX simulation | 4–6 person-weeks | query gateway, AI layer, evaluation corpus |
| Optional PBIR/report publication | 3–5 person-weeks | all read-only gates plus publisher approval |
| Pilot hardening | 2–4 person-weeks | named business domain and tenant evidence |

The critical path is Phase 0 → identity → query gateway → AI/context → DAX evaluation → pilot. INFO and SemPy can share early experiments but must converge on the same model capability and evidence contracts. PBIR publication is deliberately outside the critical path; deferring it still delivers live query, visuals, documentation, Skill/MCP, and Sandbox value.

### 8.2 Required delivery roles

- product/technical owner for scope and go/no-go decisions;
- application engineer for TypeScript/API/Studio/registry changes;
- Fabric/Power BI platform administrator for tenant settings, capacity, workspaces, and service identities;
- semantic-model owner and BI subject-matter expert for DAX truth and evaluation cases;
- Entra/security/privacy owner for OBO, app roles, RLS/OLS, provider egress, and threat gates;
- Foundry/AI platform owner for deployment, RBAC, network, guardrails, and cost controls;
- accessibility/UX reviewer for result and visual experiences;
- independent reviewer for security-sensitive connector, query, AI, and publication slices.

## 9. Test and validation matrix

### 9.1 Local deterministic tests

- provider routing for Fabric available/unavailable/preview/degraded combinations;
- OBO token partitioning and claims-challenge paths;
- DAX parse allow/deny corpus, identifier quoting, injection attempts, multi-statement rules, and server limits;
- Arrow type mapping for integer, currency, decimal, datetime, Boolean, string, binary, and variant values;
- JSON endpoint row/value/size truncation handling;
- INFO schema drift, missing expression permission, unsupported compatibility/storage mode;
- SemPy package/result contract fixtures;
- prompt-injection strings in model/report descriptions and info-page text;
- artifact provenance, signatures, stale source, revocation, and no-secret/no-row scans;
- chart inference, high-cardinality rejection, accessible table fallback, and format strings;
- sandbox TTL, owner, promotion, archive, and disposal behavior.

### 9.2 Microsoft contract tests

Run against a disposable or approved non-production scope:

- Fabric workspace/item pagination and throttling;
- Power BI scanner batching and partial result behavior;
- delegated user on non-RLS, static RLS, dynamic RLS, OLS, SSO, Import, DirectQuery, Direct Lake, and composite models as available;
- service principal blocked where policy requires user identity;
- Arrow and JSON result equivalence for bounded queries;
- XMLA/INFO results versus scanner/TMDL metadata;
- SemPy REST and XMLA paths;
- remote Power BI MCP schema/report/execute/generate tools if enabled;
- sensitivity-labeled report/model behavior;
- Fabric report definition schema and test-workspace publication only in the gated phase.

### 9.3 Security tests

- cross-tenant and cross-workspace ID substitution;
- result-lease enumeration and replay;
- prompt/result leakage to logs, traces, telemetry, exception tracking, and artifacts;
- malicious DAX, expensive query, result amplification, cancellation race, and rate-limit bypass;
- report text/prompt injection attempting tool or model changes;
- AI tool-call parameter substitution and confused deputy scenarios;
- custom endpoint DNS/redirect/SSRF and certificate failure;
- vaulted key access, rotation, revocation, and provider kill switch;
- write-capable MCP or publisher calls from read-only roles.

### 9.4 DAX agent evaluation

Build a versioned pilot set with at least:

- 50 answerable questions across scalar, grouped, filtered, time-intelligence, comparison, and variant cases;
- 15 intentionally ambiguous questions that must trigger clarification;
- 15 unanswerable or forbidden requests that must be refused with a useful reason;
- exact expected object references and acceptable result invariants;
- human-reviewed semantic correctness, not string-equality only;
- adversarial synonyms, conflicting measures, hidden helpers, inactive relationships, and high-cardinality dimensions.

Recommended release thresholds:

- 100% referenced objects exist;
- at least 95% first-pass syntactic validity;
- at least 90% execution success for supported answerable questions;
- at least 90% human-rated semantic correctness;
- 100% required clarifications occur for the blocking ambiguity set;
- 100% forbidden cases remain unexecuted;
- zero unauthorized data exposure.

## 10. Operational requirements

### Service objectives for the pilot

- capability and metadata screens remain available if AI is down;
- cancellation acknowledgement within five seconds for a queued or active query where the provider supports it;
- default interactive query timeout no greater than 30 seconds unless an administrator approves a profile;
- default result lease no longer than 15 minutes;
- bounded retry with jitter for `429`/transient provider failures, never blind retry of invalid DAX;
- per-user, per-model, and per-capacity concurrency controls;
- provider/version dashboards and stale-compatibility alerts;
- emergency disable switches for query, AI, native MCP, SemPy, and publication independently.

### Observability

Record:

- tenant/workspace/model IDs in protected telemetry;
- caller object ID or approved pseudonymous correlation;
- capability/provider/version;
- query/artifact/prompt template hashes;
- duration, row/value/byte counts, capacity/throttle status, and error class;
- policy decision and result sensitivity class;
- no bearer token, API key, raw prompt, raw result, or report-definition payload by default.

## 11. Risk register

| Risk | Mitigation and decision gate |
|---|---|
| Fabric-first wording hides necessary Power BI dependencies | Publish the capability matrix; test and show provider selected for every operation |
| INFO metadata needs elevated permission | Separate identity/profile, selected-model allowlist, explicit partial state, no tenant-wide convenience grant |
| INFO expressions remain blank | Treat expression visibility as separate coverage; use approved scanner/TMDL evidence where available |
| User query runs as service principal and bypasses RLS | OBO default; policy blocks SP for user-visible/RLS models; live identity matrix |
| DAX becomes an open data exfiltration proxy | model allowlist, semantic intent, parser, limits, sensitivity policy, audit, no arbitrary endpoints |
| AI invents a model object or relationship | bounded schema IDs, static validation, compilation, blocking ambiguity, execution proof |
| Report info page contains malicious instructions | treat all report text as quoted untrusted evidence; system/tool policy cannot be overridden |
| Query results leak through AI provider | results excluded by default; data-class policy, minimization, provider approval, redaction |
| API key is exposed | Entra default, Key Vault reference only, managed-identity retrieval, rotation, kill switch, secret scan |
| Native Power BI MCP preview changes | feature flag, contract fixture, capability version, fallback provider, no core dependency |
| Modeling MCP causes unintended writes | do not use it as the production read/query boundary; pin and sandbox prototypes; never disable confirmation by default |
| SemPy/Semantic Link drift | pin runtime, compatibility probe, notebook manifest; use Python SDK rather than deprecated Spark connector |
| Ad hoc visual is mistaken for governed report | permanent Preview/Experimental badge; result provenance; separate PBIR publication workflow |
| Generated docs become false authority | source citations, AI_DRAFT label, steward approval, snapshot hash, staleness and revocation |
| Report publication corrupts or overwrites content | separate identity, new test item by default, schema/binding/render validation, backup/recovery and explicit target approval |
| Capacity overload | timeout/memory/row limits, query templates, concurrency, cancellation, metrics, non-production load tests |
| Preview/community behavior differs from docs | official contract is normative; live contract test is required before enablement |

## 12. Community and maintainer signals

These sources informed risk prioritization but are not normative API contracts:

- the Microsoft-maintained [Power BI Modeling MCP repository](https://github.com/microsoft/powerbi-modeling-mcp) describes local schema/model editing and DAX execution, while warning that query results or metadata may be sent to the configured LLM provider;
- open maintainer-repository issues have reported query-result regressions, confirmation/elicitation inconsistencies, and destructive TMDL export behavior in preview builds, reinforcing the decision to keep this adapter optional and read-only for initial evaluation;
- Microsoft Fabric Community discussions about [creating reports through the Fabric API](https://community.fabric.microsoft.com/t5/Developer/Fabric-Create-Reports-model-via-Microsoft-Fabric-API/td-p/4718643) show common PBIR/PBIR-Legacy payload and binding mistakes, reinforcing schema validation before any write.

Implementation follows official Microsoft Learn contracts and current live tenant probes even when a community workaround appears to work.

## 13. Documentation changes required as implementation lands

| Milestone | Documents to update |
|---|---|
| Identity/query foundation | `README.md`, `SECURITY.md`, threat model, admin prerequisites, new query runbook |
| INFO metadata | integration design, capability reference, coverage definitions, operator runbook |
| SemPy | deployment profile, validation notebook runbook, evidence schema |
| AI providers | privacy/security policy, provider onboarding, model card, incident/kill-switch runbook |
| Artifacts | artifact format specs, Skill/MCP usage guide, staleness/revocation runbook |
| Sandbox agent | product/UI design, OpenAPI, demo script, evaluation report |
| Report publication | separate publisher runbook, recovery procedure, approval matrix |
| Pilot | live validation report with tenant/date/scope/identity and limitations |

Do not update current-state claims until the corresponding code and validation exist.

## 14. Operator and tenant decisions before Phase 0

These are real choices; they should not be guessed in implementation:

1. target non-production tenant/workspace/model set;
2. whether the Power BI remote MCP preview may be enabled for the pilot;
3. capacity types and which support the Arrow query endpoint;
4. whether a delegated-user OBO app registration is acceptable;
5. which selected models can grant the INFO probe's required permissions;
6. whether SemPy runs in Fabric notebooks, a portable worker, or both;
7. approved Foundry project, model deployment, region/data zone, network mode, and guardrails;
8. whether any custom model endpoint can receive metadata, DAX, or query results;
9. approved default result TTL and whether downloads are allowed;
10. sensitive dimensions that always require explicit user selection;
11. whether generated Skill/MCP artifacts are internal-only or exportable;
12. whether report generation stops at PBIR artifact or includes test-workspace publication;
13. named approvers for security, data, semantic-model, AI, and publication gates.

## 15. Final acceptance criteria

### Connectivity

- user-selected workspaces resolve to stable IDs with ambiguity and access states;
- Fabric and Power BI providers are selected by capability and shown to the operator;
- every selected model has current capability and metadata coverage snapshots;
- every full-coverage model has a successful mandatory `INFO.VIEW.MEASURES()` probe;
- Microsoft documentation drift creates a compatibility finding and cannot silently change execution.

### Query and SemPy

- authorized users can run scalar and dimensioned DAX against an allowed selected model;
- interactive queries use delegated identity and pass RLS/OLS tests;
- Arrow/JSON/SemPy provider choice and limitations are explicit;
- results are typed, bounded, cancellable, audited, short-lived, and not stored in the registry;
- SemPy comparison evidence reconciles with the direct query path.

### Agent and artifacts

- Foundry Entra mode and provider kill switch are proven;
- documentation, Skill, and MCP outputs are user-selectable and source-versioned;
- report information-page text is included as evidence when available;
- AI interpretation is labeled and human-reviewable;
- generated DAX references only real objects, executes successfully, and preserves provenance;
- artifacts contain no secret or unrestricted fact data and can be revoked.

### Simulation

- an existing measure or variant can be selected as context;
- business language produces an ephemeral DAX definition and query;
- blocking ambiguity prompts for dimension/time/variant rather than guessing;
- default aggregation and selected-dimension result paths work;
- a safe visual and accessible table are available;
- Sandbox ownership, expiry, comparison, audit, and draft-only promotion remain intact;
- production semantic models and reports remain unchanged.

### Optional publication

- PBIR generation, validation, rendering, and semantic-model bindings are proven in a test artifact;
- publication uses a separate identity and explicit approval;
- no production write is enabled by default;
- recovery is tested before any wider rollout.

### Evidence boundary

- local tests and synthetic evidence are distinguished from live tenant evidence;
- preview capabilities are labeled and have fallbacks;
- the final pilot report records exact tenant scope, model/report IDs, identities, API/tool versions, timestamps, test results, and residual limitations.
