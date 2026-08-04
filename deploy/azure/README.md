# Azure deployment profile

Deploy the built Studio as static assets behind the same origin or an approved CORS origin, run API/worker as separate Node.js 22 services, and use Azure Database for PostgreSQL. Recommended platform controls are managed identity, Key Vault references, private networking, TLS-only ingress, health probes on `/healthz`, centralized redacted logs, database backups, and independent worker scaling.

This repository intentionally does not embed subscription/resource names or run an infrastructure deployment. Validate the chosen App Service, Container Apps, or AKS profile in the target tenant before production use.
