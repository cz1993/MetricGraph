# MetricGraph threat model

## Assets and trust boundaries

Protected assets are Entra credentials/tokens, Fabric tenant metadata, KPI definitions, approval decisions, audit history, and workspace scope. Browser traffic crosses into the MetricGraph API; the API crosses into PostgreSQL and Microsoft APIs; the worker claims database-leased jobs and calls the same provider boundary. The graph is a derived projection and is never authoritative.

The implemented runtime is metadata-only. The planned enterprise increment adds more sensitive assets: DAX query text, ephemeral business-data results, SemPy notebook evidence, prompts/completions, AI provider configuration, generated documentation/Skill/MCP artifacts, and optional PBIR publication. These capabilities must use separate metadata, semantic-query, agent/artifact, and publication trust planes as defined by [ADR-004](../architecture/ADR-004-enterprise-query-and-agent-trust-planes.md). They are not enabled merely by configuring the current connector.

## Connections and customer-managed AI

[Enterprise connections](../operations/CONNECTIONS.md) documents identity boundaries, proxy requirements, data sharing and recovery. The local MCP connector can send visible metadata to a client outside MetricGraph. Sending those results to an AI provider is governed by that client. The Studio preview makes no inference request. A metadata label can itself contain sensitive information or instructions. Treat labels as untrusted input and review client retention before issuing access.

## Primary threats and controls

| Threat | Control |
|---|---|
| Credential disclosure | Scanner secrets stay server-side. Studio keeps delegated access in memory. The redirect bridge isolates the response. The API redacts credentials and omits raw request URLs. |
| Device phishing or replay | Explicit opt-in, exact origin, Microsoft login link, browser-bound handle, expiry, start limits and one-use retrieval. Users must verify the requested app and tenant. |
| Misleading CLI export | Strict projected JSON, local selection and exact ID matching. The server rechecks workspace membership before saving. |
| Unauthorized MCP disclosure | Explicit administrator review, short-lived bearer grant, HTTPS, a current authorized snapshot on each read, allowlisted metadata and owner revocation. A stolen grant remains usable until it expires or is invalidated. |
| Over-broad tenant discovery | Explicit stable workspace-ID scope, administrator-only changes, audited scans, maximum 100 IDs per scanner batch, bounded external evidence. |
| Metadata exfiltration | Entra authentication, application roles, same-origin/CORS allowlist, metadata-only persistence, no fact rows, least-privilege provider flags. |
| Forged approval or review | JWT signature/issuer/audience verification in enterprise mode, role checks, actor/timestamp/rationale audit records, immutable approved contracts. |
| Ambiguous active KPI rule | Effective/system time, overlap validation, explicit precedence, fail-closed resolution. |
| Malicious imported metadata | Zod request validation, bounded strings/counts, safe PBIR paths, JSON/size limits, no imported markup execution, parameterized SQL. |
| SSRF or arbitrary Microsoft endpoint calls | Provider-owned fixed official endpoints; callers supply IDs, not arbitrary URLs; continuation URIs are accepted only from Microsoft API responses. |
| Job duplication/races | PostgreSQL `FOR UPDATE SKIP LOCKED`, leases, attempts, terminal states, watermarks, and idempotent repository boundaries. |
| Misleading incomplete evidence | Coverage state and limitations accompany classifications/edges; absent visual usage never becomes negative KPI evidence. |
| Dependency compromise | Lockfile, local-first build/tests, zero-high `npm audit` gate, SBOM generation, minimal runtime image recommendation. |

## Planned query and agent threats

These controls are release gates for the enterprise capabilities. The identity-policy foundation, fixed delegated Power BI scope, saved-scope capability probe, and scanner/query/AI/publisher identity separation are implemented locally; live tenant identity and RLS/OLS proof plus all query/result/AI/publication controls remain gated.

| Threat | Required control |
|---|---|
| Scanner identity becomes an unrestricted data proxy | Separate app roles/identities; user-visible DAX uses Entra OBO; query routes reject scanner tokens. |
| Service-principal query bypasses RLS | Block application identity for user-visible or RLS/SSO models by default; prove behavior with distinct tenant test users. |
| Cross-tenant/workspace/model substitution | Bind every model ID to tenant, workspace, saved scope, caller, and capability snapshot; never accept an arbitrary endpoint. |
| DAX injection or resource exhaustion | Parse/allowlist query shapes; query-scoped measures only; server row/value/memory/time limits; concurrency, cancellation, and rate controls. |
| Result leakage through persistence or telemetry | Tenant/user-bound short-lived encrypted result leases; no result values in registry, graph, logs, traces, errors, or screenshots by default. |
| Result replay by another user | Opaque lease IDs, same-caller authorization, short TTL, single-purpose download policy, revocation, and audit. |
| INFO metadata overreach | Separate selected-model identity; record partial coverage when blocked; do not broaden the scanner or require tenant-wide write permission. |
| Documentation drift causes unsafe INFO execution | Versioned reviewed allowlist; documentation monitoring creates a finding; schema/permission/storage-mode contract tests before enablement. |
| Prompt injection from report text or model descriptions | Treat all source content as quoted untrusted evidence; system/tool policy is immutable; validate structured model output. |
| AI chooses a different model or sensitive dimension | Server fixes tenant/model from authorization; sensitive dimensions require explicit selection; agent arguments are policy-validated. |
| Metadata/result leaves the approved compliance boundary | Per-provider data-class and residency policy, endpoint/egress allowlist, private networking where required, and provider kill switch. |
| Custom API key disclosure | Store only a Key Vault/equivalent reference; managed-identity retrieval; rotation/revocation; never return key to browser or prompt. |
| MCP tool escalation or confused deputy | Read-oriented initial tool allowlist; MetricGraph authorization on every call; human confirmation and separate identity for writes. |
| Generated artifact becomes stale or falsely authoritative | Source snapshot hashes, provenance, AI-draft labels, evaluator/reviewer state, expiry, staleness, signature, and revocation. |
| AI writes a production measure | Default to ephemeral `DEFINE MEASURE`; persistent changes require a separate governed publication workflow. |
| Generated report overwrites trusted content | PBIR schema/binding/render validation, new test item by default, separate publisher identity, explicit target approval, and recovery proof. |

## Assumptions and residual risks

- Tenant administrators correctly configure a bounded read-only scanner identity and do not grant unnecessary API permissions.
- Optional Fabric definition APIs currently require item read/write permission. They remain disabled unless explicitly approved; enabling them weakens least privilege even though MetricGraph performs no write call.
- Development auth is unsafe for shared or Internet-accessible deployment and must never be enabled there.
- The initial relational implementation does not encrypt individual metadata fields; production relies on database/storage encryption, TLS, backups, and platform access controls.
- A live Fabric tenant smoke test was not possible in the implementation environment. Provider correctness is supported by official contracts, mocks, and synthetic E2E evidence, not claimed tenant proof.
- No planned query or agent capability is production-ready until the live identity, RLS/OLS, sensitivity, provider-residency, capacity, and failure matrix in the [enterprise execution plan](../implementation/ENTERPRISE_CONNECTIVITY_AGENTIC_EXECUTION_PLAN.md) passes.
