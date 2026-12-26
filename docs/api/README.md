# MetricGraph API

The development server publishes interactive Swagger UI at `/documentation` and the generated contract at [`openapi.json`](openapi.json).

## Major route groups

- `/api/v1/auth/options` and `/api/v1/auth/device/{start,poll,cancel}` handle sign-in discovery and optional browser-bound device login.
- `/api/v1/connections/mcp`, its preview and grant routes, and the grant-only `POST /api/v1/mcp/read` implement [local MCP connections](../operations/CONNECTIONS.md#connect-an-mcp-client).

- `/api/v1/overview`, `/kpis`, `/measures`: business catalog and evidence.
- `/api/v1/review-cases`, `/approvals`, `/sandbox`: human governance workflows.
- `/api/v1/connections/fabric/*`, `/scopes`, `/scans`: stable-ID onboarding and scan jobs.
- `/api/v1/graph/:focusNodeId`: bounded lens/depth/direction graph views.

Development authentication accepts `x-metricgraph-role` only when `METRICGRAPH_AUTH_MODE=development`. Protected Studio routes require a signed, delegated Entra API token with the configured audience and `access_as_user` scope in enterprise mode. Role-protected routes check the assigned application roles separately.

Errors use a stable shape with `error` and a safe `message`; validation errors add `details`. Server errors never return provider secrets or raw tenant diagnostics.

Regenerate after route/schema changes:

```bash
npm run openapi:generate
```
