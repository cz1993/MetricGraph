# Fabric administrator prerequisites

MetricGraph’s initial Microsoft integration reads metadata only. Create a dedicated service principal or managed identity and constrain its access to the approved development workspaces.

Use [Enterprise connections](CONNECTIONS.md) to configure the Studio sign-in, browser redirect, API audience, metadata grants and any optional device or MCP access. The following settings cover the scanner and the separate query identity.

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
METRICGRAPH_ENTRA_API_CLIENT_ID=<MetricGraph API application ID>
METRICGRAPH_QUERY_OBO_CLIENT_ID=<confidential middle-tier application ID>
METRICGRAPH_QUERY_OBO_CLIENT_SECRET=<secret injection; never browser or database>
METRICGRAPH_QUERY_TOKEN_CACHE_PARTITIONS=500
```

## Official references

- [List workspaces](https://learn.microsoft.com/en-us/rest/api/fabric/core/workspaces/list-workspaces)
- [Run metadata scanning](https://learn.microsoft.com/en-us/fabric/governance/metadata-scanning-run)
- [Configure metadata scanning](https://learn.microsoft.com/en-us/fabric/admin/metadata-scanning-setup)
- [Fabric long-running operations](https://learn.microsoft.com/en-us/rest/api/fabric/articles/long-running-operation)
- [Get report definition](https://learn.microsoft.com/en-us/rest/api/fabric/report/items/get-report-definition)
- [Get semantic model definition](https://learn.microsoft.com/en-us/rest/api/fabric/semanticmodel/items/get-semantic-model-definition)

After configuration, run a read-only smoke test against one non-production workspace, inspect audit/coverage output, confirm no fact rows exist, and only then expand the approved scope.

## Planned enterprise query and agent profiles

The capabilities below belong to the proposed [enterprise execution plan](../implementation/ENTERPRISE_CONNECTIVITY_AGENTIC_EXECUTION_PLAN.md). They are not supported by the current environment variables and must not be enabled by broadening the scanner identity.

| Profile | Identity and minimum intent | Important boundary |
|---|---|---|
| Interactive DAX | Signed-in user, exchanged by Entra On-Behalf-Of, with Build/Read and tenant settings required by the chosen Power BI query API | Default for user-visible values so Power BI applies the user's security context |
| Background scanner | Existing managed identity or service principal | Metadata only; never substituted for interactive queries |
| INFO metadata | Separately approved user/workload identity with the model-admin/write rights required to return `INFO.VIEW.MEASURES()` expressions on selected models | Failure produces partial coverage; do not grant tenant-wide write access for convenience |
| SemPy validation | Fabric notebook user/identity or portable worker with access to the selected model and approved runtime | May retrieve business data and consume capacity; raw rows do not enter the registry |
| AI provider | Managed identity with least-privilege Foundry RBAC, or an approved custom-provider key retrieved from a vault | Model provider receives only data classes allowed by policy |
| Report publisher | Separate development/test publisher identity with explicit report-item write access | Disabled by default and never reused for discovery/query |

### Additional tenant decisions

Before the first non-production probe, administrators must decide and record:

1. whether **Dataset Execute Queries REST API** is enabled and for which groups;
2. whether XMLA endpoints are enabled on the relevant capacities/workspaces;
3. whether the preview **Power BI MCP server endpoint** may be used;
4. which test models cover non-RLS, RLS, OLS, SSO, and relevant storage modes;
5. which selected models can authorize the mandatory INFO probe;
6. the approved Foundry project/deployment/region/network policy and whether API keys are forbidden;
7. result TTL, download, logging, sensitivity-label, and prompt/result egress policy;
8. whether report generation stops at an offline PBIR artifact or can publish to a named test workspace.

Run identity-specific smoke tests. A successful service-principal query is not evidence that delegated-user RLS is correct, and a successful scanner response is not evidence that `INFO.VIEW.MEASURES()` or SemPy is authorized.

The OBO broker accepts only user assertions and the fixed delegated Power BI scope `https://analysis.windows.net/powerbi/api/.default`. It partitions its bounded transient MSAL cache by tenant, user, and scope, does not persist assertions or downstream tokens, and returns claims challenges for interactive remediation without logging provider details. Production deployments that add an external token cache must use encrypted server-side storage with the same partition boundary.

Additional official references:

- [Power BI Execute Queries REST API](https://learn.microsoft.com/en-us/rest/api/power-bi/datasets/execute-queries)
- [Execute DAX Queries (Arrow) overview](https://learn.microsoft.com/en-us/power-bi/developer/execute-dax-queries-arrow/overview)
- [DAX INFO functions](https://learn.microsoft.com/en-us/dax/info-functions-dax)
- [Power BI connectivity with Semantic Link](https://learn.microsoft.com/en-us/fabric/data-science/semantic-link-power-bi)
- [Remote Power BI MCP server](https://learn.microsoft.com/en-us/power-bi/developer/mcp/remote-mcp-server-get-started)
- [Microsoft Foundry authentication and authorization](https://learn.microsoft.com/en-us/azure/foundry/concepts/authentication-authorization-foundry)
- [Microsoft Entra On-Behalf-Of flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-on-behalf-of-flow)
