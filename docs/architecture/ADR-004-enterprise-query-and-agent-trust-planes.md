# ADR-004: Enterprise query and agent trust planes

## Status

Proposed for the enterprise connectivity and agentic execution increment.

## Context

MetricGraph's delivered connector is metadata-only and read-only. The next product goal adds DAX execution, SemPy validation, AI model providers, generated documentation/Skill/MCP artifacts, and optional report generation.

These operations have different data exposure and permission characteristics:

- background metadata scanning can use a bounded workload identity but should not expose fact rows;
- user-visible DAX must preserve the caller's Power BI authorization and RLS/OLS context;
- `INFO.VIEW.MEASURES()` is not supported by the ordinary Power BI Execute Queries REST API and needs a more privileged XMLA-capable path;
- SemPy can retrieve business data and consumes Fabric/Power BI compute;
- AI providers can receive metadata, DAX, prompts, or results depending on policy;
- report or semantic-model publication is a write operation even when it begins from a read-only discovery flow;
- Microsoft's remote Power BI MCP and Fabric data-agent MCP surfaces are useful but currently preview.

Using one identity and one connector for all operations would create a confused-deputy risk, weaken row-level security, and make least privilege impossible to explain.

## Decision

### Separate four trust planes

MetricGraph separates:

1. **control and metadata plane** for selected-scope inventory and evidence;
2. **semantic query plane** for bounded DAX and ephemeral result values;
3. **agent and artifact plane** for bounded context, AI inference, and generated outputs;
4. **publication plane** for optional persistent report/model changes.

Each plane has separate provider interfaces, identity policy, authorization, feature flags, audit events, data classification, and kill switch.

### Use delegated identity for interactive query

The API uses Microsoft Entra On-Behalf-Of flow for user-visible DAX. Background service-principal or managed-identity execution is not substituted automatically. Models using RLS, OLS, SSO, or other user-context controls must pass an identity-specific contract test before queries are enabled.

### Keep scanner and INFO identities separate

Power BI Admin Scanner remains the preferred broad read-only metadata source. A selected-model XMLA/SemPy metadata capability runs `INFO.VIEW.MEASURES()` when separately authorized. Failure of the INFO probe lowers coverage; it does not broaden the scanner's permissions or abort all inventory.

### Use a reviewed INFO allowlist

The current friendly INFO.VIEW baseline is:

- `INFO.VIEW.MEASURES()` — mandatory for full INFO coverage;
- `INFO.VIEW.TABLES()` — recommended;
- `INFO.VIEW.COLUMNS()` — recommended;
- `INFO.VIEW.RELATIONSHIPS()` — recommended.

A scheduled documentation monitor detects changes in Microsoft's INFO index. New or changed functions require human review and compatibility tests before execution.

### Prefer ephemeral DAX definitions

AI-generated measures use query-scoped `DEFINE MEASURE` by default. Persistent model changes require the publication plane, impact analysis, explicit approval, and development/test validation.

### Treat native MCP as replaceable providers

MetricGraph can use the preview remote Power BI MCP for model schema, report metadata, DAX generation, and execution, or reference a published Fabric data-agent MCP endpoint. These providers remain feature-flagged and contract-tested. MetricGraph preserves direct REST/XMLA/PBIR adapters and does not make a preview MCP endpoint the system of record.

### Keep results out of the registry

Query results use short-lived, tenant/user-bound result leases. The registry stores query metadata, policy decisions, result schema/count/hash, validation summary, and evidence references. It does not store unrestricted business rows by default.

### Gate report publication

Ad hoc visuals are rendered in MetricGraph or a notebook. A persisted Power BI report requires a validated PBIR artifact and a separate publisher identity. Publication is disabled until a test-workspace gate and recovery procedure pass.

## Consequences

### Positive

- Power BI user security remains meaningful for interactive results;
- permissions and data flows can be reviewed independently;
- an AI or preview-provider outage does not block metadata governance;
- INFO permission requirements do not force the broad scanner to become write-capable;
- Sandbox simulations can run without modifying production content;
- artifact and report publication can be introduced gradually and revoked independently.

### Negative

- enterprise setup needs several app roles or identities instead of one credential;
- the UI and operations model must explain capability/identity selection;
- cross-plane workflows need explicit handoff records;
- live validation requires RLS/OLS, capacity, and provider-specific test models;
- preview MCP and Copilot behavior requires ongoing compatibility testing.

## Rejected alternatives

### Use one service principal for scanning and all DAX

Rejected because it can bypass user-context security and creates an overprivileged data proxy.

### Require INFO permissions tenant-wide

Rejected because full metadata convenience does not justify broad write/admin access. Coverage must be allowed to remain partial.

### Scrape Microsoft Learn at runtime and execute every listed function

Rejected because documentation is not a machine execution contract, INFO functions vary by engine properties, and an unreviewed new function could expose sensitive metadata or break parsers.

### Let the AI write measures directly

Rejected because generated DAX must be validated, compared, impact-assessed, and governed before a persistent model change.

### Make Power BI remote MCP the only connector

Rejected because it is preview, tenant-controlled, stateless, and subject to tool/schema changes. It is valuable as an adapter and benchmark.

### Call a Copilot experience as a generic model endpoint

Rejected because Microsoft Copilot experiences are product channels or specialized generators. Microsoft Foundry or an approved custom inference endpoint supplies the general agent runtime.

## Follow-up

- execute the phases in [`../implementation/ENTERPRISE_CONNECTIVITY_AGENTIC_EXECUTION_PLAN.md`](../implementation/ENTERPRISE_CONNECTIVITY_AGENTIC_EXECUTION_PLAN.md);
- extend the threat model and administrator prerequisites before any live query;
- resolve the ADR after Phase 0 tenant probes confirm or amend the provider and identity choices.

