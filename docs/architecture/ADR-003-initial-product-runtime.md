# ADR-003: Initial product runtime and portability

## Status

Accepted.

## Decision

MetricGraph uses a TypeScript npm-workspace monorepo: React/Vite/Fluent UI for Studio, Fastify for the API, PostgreSQL for the authoritative registry and leased jobs, replaceable Fabric providers, and a rebuildable relational graph projection. The synthetic provider and in-memory repository make the full product runnable with one command; PostgreSQL is the persistent enterprise profile.

The portable web application is the product. Azure/container and Fabric App hosting are deployment profiles. Preview Fabric Graph and Fabric Apps are capability boundaries rather than mandatory runtime dependencies.

The Studio uses a small same-origin History API router instead of a third-party routing framework. The required route surface is deliberately bounded, and this removes a dependency family with unresolved high-severity advisories while preserving deep links and browser navigation.

## Consequences

- Business records and governance workflows remain available when graph rendering or optional Fabric definitions are unavailable.
- Tenant capability changes remain localized to providers and flags.
- Production deployment must supply PostgreSQL, TLS, Entra configuration, secret injection, and observability.
- The Fabric hosting package remains unvalidated until an authorized compatible workspace is available.
