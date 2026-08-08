# Local portal runbook

This runbook launches the complete MetricGraph portal against the deterministic enterprise demo estate. It does not require PostgreSQL, Microsoft Fabric credentials, or cloud access.

## Demo estate

The local fixture is generated deterministically on startup and contains:

- 8 workspaces, including a deliberate duplicate display name for workspace-resolution testing
- 240 semantic models with certified, promoted, and unendorsed examples
- 640 reports, 1,280 pages, and 3,840 visuals with complete, partial, and unavailable evidence
- 10,500 observed measures across governed, candidate, conflicting, replicated, placeholder, projection, helper, and unresolved states
- 600 KPI concepts and contracts, 600 implementation bindings, 120 variants, and 24 sandbox metrics

## Prerequisites

From the repository root, verify Node.js 22 or newer and npm 11 or newer:

```bash
node --version
npm --version
```

Install dependencies when `node_modules` is absent or the lockfile changed:

```bash
npm install
```

## Launch

From `/Users/cz/workspaces/cz1993/MetricGraph`:

```bash
npm run dev:demo
```

Wait for the API, worker, and Studio processes to report that they are ready, then open:

- Portal: [http://127.0.0.1:4311](http://127.0.0.1:4311)
- API health: [http://127.0.0.1:4310/healthz](http://127.0.0.1:4310/healthz)
- OpenAPI UI: [http://127.0.0.1:4310/documentation](http://127.0.0.1:4310/documentation)

The 3D Graph Explorer is available at [http://127.0.0.1:4311/graph](http://127.0.0.1:4311/graph). Its enterprise overview returns a bounded, representative node sample while the full 10,500-measure fixture remains available to catalog, classification, reconciliation, governance, and regression workflows.

## Smoke check

In another terminal:

```bash
curl --fail --silent http://127.0.0.1:4310/healthz
curl --fail --silent http://127.0.0.1:4310/api/v1/overview
```

Expected health status is `ok`. The overview estate should report 8 workspaces, 240 semantic models, 640 reports, 10,500 measures, and 600 KPIs.

## Stop or restart

Press `Ctrl-C` in the terminal running `npm run dev:demo`. The `concurrently -k` launcher stops all three child processes. Run the launch command again to recreate the same deterministic in-memory estate.

If port `4310` or `4311` is already occupied, identify the existing process before stopping it:

```bash
lsof -nP -iTCP:4310 -sTCP:LISTEN
lsof -nP -iTCP:4311 -sTCP:LISTEN
```

Do not use the demo profile for persistence testing: its registry is intentionally reset on restart. Use the PostgreSQL-backed profile in `deploy/local/README.md` for persistent worker validation.
