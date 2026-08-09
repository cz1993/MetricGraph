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

The enterprise identity foundation now enforces separate scan/query/AI/publish identity classes, tenant/scope binding, a delegated-user-only semantic-query policy, a fixed downstream Power BI scope, redacted OBO failures, and a disabled-by-default publication plane. The AI drafting framework is also disabled by default: it uses server-only credentials, HTTPS endpoint allowlists, bounded semantic context, versioned instructions, a single drafting tool, prompt-injection checks, structured output, and DAX validation before any preview. Pasted DAX uses the same validation path without an AI provider. Current preview values are synthetic and ephemeral; live DAX/SemPy execution, result leases, generated artifacts, and report publication are not yet supported runtime capabilities. Their remaining gates are defined in the [enterprise execution plan](docs/implementation/ENTERPRISE_CONNECTIVITY_AGENTIC_EXECUTION_PLAN.md) and [ADR-004](docs/architecture/ADR-004-enterprise-query-and-agent-trust-planes.md).

Before deployment, run `npm audit --audit-level=high`, `npm run verify:secrets`, `npm run check`, and `npm run test:e2e`. Rotate any credential that may have entered a terminal capture or untrusted system, even if it was not committed.

See [docs/security/THREAT_MODEL.md](docs/security/THREAT_MODEL.md) for trust boundaries and assumptions.
