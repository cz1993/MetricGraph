# Local profile

`npm run dev:demo` starts Studio, API, and the fixture-mode worker with the deterministic in-memory registry. `docker-compose.yml` adds PostgreSQL 17 on local port `54329`. After setting `DATABASE_URL` through an ignored environment file, run `npm run db:migrate` and `METRICGRAPH_DEMO_MODE=false npm run dev` to use the shared persistent API/worker registry.

The Compose file contains a local-only password and must not be reused outside a developer machine. Set `DATABASE_URL`, run `npm run db:migrate`, and stop with `docker compose -f deploy/local/docker-compose.yml down`.
