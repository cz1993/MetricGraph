# Local portal runbook

Run Studio locally with the synthetic enterprise estate and the Wide World Importers aggregate snapshot. After installation the demo needs no PostgreSQL, Microsoft Fabric credentials or cloud access.

## Demo estate

The local fixture is generated deterministically on startup and contains:

- 8 workspaces, including a deliberate duplicate display name for workspace-resolution testing
- 243 semantic models with certified, promoted, and unendorsed examples
- 645 reports, 1,289 pages and 3,884 visuals with complete, partial, and unavailable evidence
- 10,571 observed measures across governed, candidate, conflicting, replicated, placeholder, projection, helper, and unresolved states
- 619 KPI concepts with contracts and implementation bindings, one additional governed pilot KPI, 120 variants and 24 sandbox metrics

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

Run the demo from the repository root.

```bash
npm run dev:demo
```

Wait for the API, worker, and Studio processes to report that they are ready, then open:

- Portal: [http://127.0.0.1:4311](http://127.0.0.1:4311)
- API health: [http://127.0.0.1:4310/healthz](http://127.0.0.1:4310/healthz)
- OpenAPI UI: [http://127.0.0.1:4310/documentation](http://127.0.0.1:4310/documentation)

Open [Net Revenue](http://127.0.0.1:4311/revenue) for the sample reconciliation. [Graph Explorer](http://127.0.0.1:4311/graph) starts in 2D with the Finance measure at the center. Choose **3D** to orbit the same records or **Business** for a bounded sample of the estate.

## Smoke check

In another terminal:

```bash
curl --fail --silent http://127.0.0.1:4310/healthz
curl --fail --silent http://127.0.0.1:4310/api/v1/overview
```

Expected health status is `ok`. A fresh demo reports 8 workspaces, 243 semantic models, 645 reports, 10,571 measures and 620 KPIs including the pilot.

## Stop or restart

Press `Ctrl-C` in the terminal running `npm run dev:demo`. The `concurrently -k` launcher stops all three child processes. Run the launch command again to recreate the same deterministic in-memory estate.

If port `4310` or `4311` is already occupied, identify the existing process before stopping it:

```bash
lsof -nP -iTCP:4310 -sTCP:LISTEN
lsof -nP -iTCP:4311 -sTCP:LISTEN
```

Do not use the demo profile for persistence testing: its registry is intentionally reset on restart. Use the PostgreSQL-backed profile in `deploy/local/README.md` for persistent worker validation.
