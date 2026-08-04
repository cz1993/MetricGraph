# Fabric administrator prerequisites

MetricGraph’s initial Microsoft integration reads metadata only. Create a dedicated service principal or managed identity and constrain its access to the approved development workspaces.

## Required decisions

1. Approve the exact stable workspace-ID scope. Tenant-wide scanning is not the default.
2. For workspace directory access, grant the official Fabric workspace read permission and workspace access required by the selected identity.
3. For Power BI Admin Scanner use, enable the read-only service-principal Admin API tenant setting and the detailed metadata/DAX enhancement settings. Follow Microsoft’s guidance that the scanner app registration must not carry admin-consent-required Power BI permissions.
4. Keep report/semantic `getDefinition` providers disabled unless item read/write permission and sensitivity-policy implications are explicitly accepted. MetricGraph never uses the write capability, but the current API permission contract still requests it.
5. Supply credentials through managed identity or a secret store/environment injection. Never place values in source, screenshots, PR text, or client-side configuration.

## Environment

```text
METRICGRAPH_FABRIC_PROVIDER=fabric
METRICGRAPH_FABRIC_SCANNER_MODE=admin
AZURE_TENANT_ID=<secret injection>
AZURE_CLIENT_ID=<secret injection>
AZURE_CLIENT_SECRET=<secret injection, omit for managed identity>
METRICGRAPH_REPORT_DEFINITIONS=false
METRICGRAPH_SEMANTIC_DEFINITIONS=false
METRICGRAPH_AUTH_MODE=entra
```

## Official references

- [List workspaces](https://learn.microsoft.com/en-us/rest/api/fabric/core/workspaces/list-workspaces)
- [Run metadata scanning](https://learn.microsoft.com/en-us/fabric/governance/metadata-scanning-run)
- [Configure metadata scanning](https://learn.microsoft.com/en-us/fabric/admin/metadata-scanning-setup)
- [Fabric long-running operations](https://learn.microsoft.com/en-us/rest/api/fabric/articles/long-running-operation)
- [Get report definition](https://learn.microsoft.com/en-us/rest/api/fabric/report/items/get-report-definition)
- [Get semantic model definition](https://learn.microsoft.com/en-us/rest/api/fabric/semanticmodel/items/get-semantic-model-definition)

After configuration, run a read-only smoke test against one non-production workspace, inspect audit/coverage output, confirm no fact rows exist, and only then expand the approved scope.
