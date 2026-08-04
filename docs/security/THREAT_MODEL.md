# MetricGraph threat model

## Assets and trust boundaries

Protected assets are Entra credentials/tokens, Fabric tenant metadata, KPI definitions, approval decisions, audit history, and workspace scope. Browser traffic crosses into the MetricGraph API; the API crosses into PostgreSQL and Microsoft APIs; the worker claims database-leased jobs and calls the same provider boundary. The graph is a derived projection and is never authoritative.

## Primary threats and controls

| Threat | Control |
|---|---|
| Credential disclosure | Environment/managed identity only; `.env` ignored; log redaction; secret scan; no browser-side tenant credentials. |
| Over-broad tenant discovery | Explicit stable workspace-ID scope, administrator-only changes, audited scans, maximum 100 IDs per scanner batch, bounded external evidence. |
| Metadata exfiltration | Entra authentication, application roles, same-origin/CORS allowlist, metadata-only persistence, no fact rows, least-privilege provider flags. |
| Forged approval or review | JWT signature/issuer/audience verification in enterprise mode, role checks, actor/timestamp/rationale audit records, immutable approved contracts. |
| Ambiguous active KPI rule | Effective/system time, overlap validation, explicit precedence, fail-closed resolution. |
| Malicious imported metadata | Zod request validation, bounded strings/counts, safe PBIR paths, JSON/size limits, no imported markup execution, parameterized SQL. |
| SSRF or arbitrary Microsoft endpoint calls | Provider-owned fixed official endpoints; callers supply IDs, not arbitrary URLs; continuation URIs are accepted only from Microsoft API responses. |
| Job duplication/races | PostgreSQL `FOR UPDATE SKIP LOCKED`, leases, attempts, terminal states, watermarks, and idempotent repository boundaries. |
| Misleading incomplete evidence | Coverage state and limitations accompany classifications/edges; absent visual usage never becomes negative KPI evidence. |
| Dependency compromise | Lockfile, local-first build/tests, zero-high `npm audit` gate, SBOM generation, minimal runtime image recommendation. |

## Assumptions and residual risks

- Tenant administrators correctly configure a bounded read-only scanner identity and do not grant unnecessary API permissions.
- Optional Fabric definition APIs currently require item read/write permission. They remain disabled unless explicitly approved; enabling them weakens least privilege even though MetricGraph performs no write call.
- Development auth is unsafe for shared or Internet-accessible deployment and must never be enabled there.
- The initial relational implementation does not encrypt individual metadata fields; production relies on database/storage encryption, TLS, backups, and platform access controls.
- A live Fabric tenant smoke test was not possible in the implementation environment. Provider correctness is supported by official contracts, mocks, and synthetic E2E evidence, not claimed tenant proof.
