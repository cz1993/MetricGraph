# Security policy

Report suspected vulnerabilities privately to the repository owner. Do not include credentials, tenant metadata, customer identifiers, or exploit details in a public issue.

Supported security posture for the initial product:

- metadata-only, read-only Fabric and Power BI access;
- explicit workspace-ID scope and bounded external evidence;
- Entra bearer-token validation for enterprise mode and clearly labeled local-development auth;
- server-side credentials only, with tokens/secrets/connection strings redacted from logs;
- role checks for steward, owner, reviewer, approver, and administrator actions;
- immutable approval/audit evidence and fail-closed temporal governance;
- no business fact-row persistence or production semantic-model/report write-back.

Planned DAX, SemPy, AI, generated-artifact, and report-publication capabilities are not part of the current supported runtime. Their required posture is defined in the [enterprise execution plan](docs/implementation/ENTERPRISE_CONNECTIVITY_AGENTIC_EXECUTION_PLAN.md) and [ADR-004](docs/architecture/ADR-004-enterprise-query-and-agent-trust-planes.md): delegated-user query identity, short-lived result leases, separate scan/query/AI/publish identities, vaulted provider secrets, bounded DAX, provider egress policy, prompt-injection controls, and a disabled-by-default publication plane.

Before deployment, run `npm audit --audit-level=high`, `npm run verify:secrets`, `npm run check`, and `npm run test:e2e`. Rotate any credential that may have entered a terminal capture or untrusted system, even if it was not committed.

See [docs/security/THREAT_MODEL.md](docs/security/THREAT_MODEL.md) for trust boundaries and assumptions.
