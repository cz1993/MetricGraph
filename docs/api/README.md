# MetricGraph API

The development server publishes interactive Swagger UI at `/documentation` and the generated contract at [`openapi.json`](openapi.json).

Major route groups:

- `/api/v1/overview`, `/kpis`, `/measures`: business catalog and evidence.
- `/api/v1/review-cases`, `/approvals`, `/sandbox`: human governance workflows.
- `/api/v1/connections/fabric/*`, `/scopes`, `/scans`: stable-ID onboarding and scan jobs.
- `/api/v1/graph/:focusNodeId`: bounded lens/depth/direction graph views.

Development authentication accepts `x-metricgraph-role` only when `METRICGRAPH_AUTH_MODE=development`. Enterprise mode requires a signed Entra bearer token with the configured audience and one or more MetricGraph application roles.

Errors use a stable shape with `error` and a safe `message`; validation errors add `details`. Server errors never return provider secrets or raw tenant diagnostics.

Regenerate after route/schema changes:

```bash
npm run openapi:generate
```
