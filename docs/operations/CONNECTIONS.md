# Connect MetricGraph to Microsoft and your AI client

Open **Manage → Connections**. Choose a method to see the identity, destination and exclusions in **What gets shared**. **Inspect permissions and limits** shows configured capabilities. Confirm real coverage after a scan. A successful directory lookup alone cannot establish access to report definitions.

## Choose the right connection

| Task | Identity and destination | Boundary |
| --- | --- | --- |
| Sign in to Studio | Your Microsoft work account uses Entra ID. Studio sends a delegated access token to the MetricGraph API. | The scanner has its own identity. Signing in starts no scan. |
| Select workspaces by name or CLI export | An administrator selects names. The server checks the scanner’s Fabric directory and compares stable IDs. | The browser parses the CLI export locally. No shell access, terminal session, password or CLI token is required by Studio. |
| Scan and save metadata | The configured workload identity reads Fabric and Power BI. The registry stores scoped metadata and audit records. | Names, DAX, lineage and report definitions can be sensitive. The scan requests no fact rows and publishes no changes. |
| Use your own AI | A local Model Context Protocol (MCP) process returns selected metadata to your client. The client may forward results to its provider. | Separate opt-in for one current model and an optional comparison model in the same scope. All tools are read-only. Names and bindings may reveal business information. |
| Configure drafting in Studio | The optional [AI provider](AI_AGENT_PROVIDER_SETUP.md) runs through the server. | Independent from the MCP connector. Enabling either leaves the other unchanged. |

For a local walkthrough, run `npm run dev:demo`. The sample account, workspace checks and WWI Finance preview need no tenant credentials. The static build also uses sample responses. Neither demo issues live device codes or MCP grants. Starting your own AI client separately is a real action subject to its own privacy policy.

### Use two MCP servers with one client

The AI client chooses the server for each task. Connect each server independently. MetricGraph does not proxy the Microsoft connection, forward grants between servers or run DAX. A client may combine the responses in its own context. Review the client’s provider, retention settings and allowed destinations before sharing either source.

| Question or action | Provider | Evidence or limit |
| --- | --- | --- |
| What was Finance Net Revenue in May? | [Microsoft Fabric IQ MCP](https://learn.microsoft.com/en-us/fabric/iq/connectors/fabric-iq-mcp) | Discover the model, inspect its schema and query a permitted aggregate. Each query targets one semantic model. |
| Why do the two implementations differ? | MetricGraph MCP, then Fabric IQ for amounts if authorized | Compare dependencies and retrieve evidence paths. Reconcile separately queried totals in the client only when date, territory, currency, grain and snapshot context agree. |
| Which visuals would be affected? Who approved this implementation? | MetricGraph MCP | Scanned bindings, dependency paths and governance records with coverage limits. Approval IDs can be shared. Actor identities are excluded. |
| Edit a model, change a Fabric item or manage a Fabric ontology | Microsoft tooling outside this demo | MetricGraph exposes no such operation. Use the relevant [Microsoft Power BI MCP](https://learn.microsoft.com/en-us/power-bi/developer/mcp/mcp-servers-overview), [Fabric server](https://learn.microsoft.com/en-us/rest/api/fabric/articles/mcp-servers/fabric-mcp-servers-list) or [ontology tooling](https://learn.microsoft.com/en-us/fabric/iq/ontology/how-to-use-ontology-mcp-server) under separate authorization. |

**Compatibility check.** At setup and after provider updates, inspect each server’s runtime `tools/list` and input schemas in the client. Compare new Microsoft capabilities against the questions above. Keep native discovery, querying and authoring on the Microsoft side. Route only metric evidence tasks to `mg_` tools. If the scopes overlap, disable the redundant client route until its evidence and permission boundaries are reviewed. Run `npm test -- tools/mcp apps/studio/src/connections/revenue-questions.test.ts` to check the local allowlist and example routing. These tests do not contact a tenant.

### Simulate an MCP session

The [Net Revenue walkthrough](../DEMO_SCRIPT.md#let-a-simulated-ai-trace-net-revenue) accepts typed questions and follow-ups. A limited local interpreter uses the last verified answer for context. Unsupported questions receive guidance. No prompt goes to an AI provider or API.

Select either provider or both. MetricGraph begins with WWI Finance metadata. Approve Sales metadata only when requested. Fabric IQ uses a public WWI fixture with simulated adjustments. The browser simulates `GetSemanticModelSchema` and `ExecuteQuery` for each requested model and projects only the selected aggregates into the activity log. It runs no DAX. The client verifies dependencies and reconciles the sample in integer cents. Each entry shows its provider, model and payload. The example has no verified board approval or earlier scan for drift.

The local app reads the demo preview and WWI summary endpoints. The static site uses packaged fixtures. Demo permissions illustrate consent and do not protect the public sample files. Graph Explorer opens separately under Studio access. Comparison links carry only sample identifiers, snapshot time and validated filters.

The original 15-minute deadline stays fixed when access expands. Revoke one provider to keep using the other, or revoke the whole session. A permission change cancels a pending answer. Previous answers stay visible until reset or exit. These controls have no effect on a separately launched client or live grant.


## Configure an enterprise installation

1. Use the PostgreSQL worker profile with migrations applied, `DATABASE_URL` injected, `METRICGRAPH_DEMO_MODE=false` and `METRICGRAPH_AUTH_MODE=entra`. Keep development authentication on an isolated synthetic installation. Production rejects it.
2. Serve Studio and `/api/v1/` from the same HTTPS origin. Set `METRICGRAPH_STUDIO_ORIGIN` to that exact origin without a trailing slash. The API listens on loopback. Set `METRICGRAPH_TRUST_LOCAL_PROXY=true` only behind a trusted local TLS proxy which **replaces** client-supplied forwarding headers. Restrict direct access to the API. Exclude authorization headers, cookies, grant headers, request bodies, response bodies and authentication URL parameters from proxy logs and telemetry.
3. Set `AZURE_TENANT_ID` and `METRICGRAPH_ENTRA_API_CLIENT_ID` to your single tenant and API application IDs. Expose the delegated scope `api://<API application ID>/access_as_user`. Configure the API to accept version 2 access tokens. Define the application roles you use and assign them to approved users or groups. Workspace selection, scans and live MCP grant creation require `Administrator`. The API verifies issuer, audience, signature, tenant, user object ID, delegated scope and expiry. See [Microsoft access tokens](https://learn.microsoft.com/en-us/entra/identity-platform/access-tokens).
4. Register Studio as a single-page application with the exact redirect URI `https://<studio-host>/redirect.html` under the deployed Studio base path. Grant the delegated API permission and set `METRICGRAPH_ENTRA_STUDIO_CLIENT_ID`. Serve the dedicated bridge document directly, without a router fallback, analytics or a Cross-Origin-Opener-Policy header on that document. See [Microsoft’s redirect bridge guidance](https://learn.microsoft.com/en-us/entra/msal/javascript/browser/redirect-bridge).
5. Enable device login only if organizational policy permits it. Register a public client with device flow enabled and the delegated API permission. Set `METRICGRAPH_ENTRA_DEVICE_CLIENT_ID` and `METRICGRAPH_DEVICE_LOGIN_ENABLED=true`. No client secret belongs in this flow. Use the same API process for start, polling and cancellation. See [Microsoft device authorization](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-device-code).
6. Configure the scanner separately following [Fabric administrator prerequisites](FABRIC_ADMIN_PREREQUISITES.md). Use `METRICGRAPH_FABRIC_PROVIDER=fabric` for live discovery. Keep optional definitions off until their broader permissions are approved. Microsoft requires read and write permissions for [report definitions](https://learn.microsoft.com/en-us/rest/api/fabric/report/items/get-report-definition) and [semantic model definitions](https://learn.microsoft.com/en-us/rest/api/fabric/semanticmodel/items/get-semantic-model-definition). MetricGraph only reads these definitions.
7. Follow [workspace onboarding](WORKSPACE_SCOPE_ONBOARDING.md). A registry administrator must separately provision the approved tenant, actor object ID and scope in `metadata_scope_grants`. No grant is created by signing in or scanning. The scope list and MCP eligibility reflect these grants. See [scope requirements](../integrations/lineage-and-fabric-ontology.md).

**Session behavior.** Microsoft SSO opens a Microsoft popup and can reuse an existing Microsoft session. With device login, only use the code you requested in Studio. Check the app and tenant at Microsoft. Never use a code sent by another person. The API binds your request to a short-lived HttpOnly, SameSite browser cookie and an opaque handle. It expires the request within ten minutes. Cancel in Studio to discard it sooner.

Studio holds the API access token in tab memory and verifies it against the API before showing the application. Signing out, reloading or reaching token expiry ends local access and clears unsaved tab state. Microsoft may retain its own session. Revoke any active MCP grants separately. See [MSAL browser storage](https://learn.microsoft.com/en-us/entra/msal/javascript/browser/caching).

## Import a workspace list

Sign in to Studio first. Run the commands on a trusted device with the intended tenant selected. Import only the JSON output from the second command. Use a smaller selection if the list exceeds 1,000 entries or 500 KB. Treat exported names and IDs as internal metadata.

### Fabric CLI

```sh
fab auth login
fab api workspaces -q "value[].{id:id,displayName:displayName}"
```

The [Fabric CLI API command](https://microsoft.github.io/fabric-cli/commands/api/) projects the returned workspaces to two fields. Check for additional pages if the export is incomplete.

### Power BI PowerShell 7

```powershell
Connect-PowerBIServiceAccount
Get-PowerBIWorkspace -All | Select-Object Id, Name | ConvertTo-Json -AsArray
```

Use the [Power BI management module](https://learn.microsoft.com/en-us/powershell/module/microsoftpowerbimgmt.workspaces/get-powerbiworkspace). Select **Review JSON locally** or choose a file. Nothing is selected by default. **Check selected workspaces** sends the selected names to MetricGraph. The browser requires an exact ID match in the results. Review the IDs and coverage before starting the scan. A changed selection needs another preflight.

## Connect an MCP client

1. In a trusted checkout with Node.js 22+ and npm 11+, run `npm ci` with development dependencies. The client starts a local [stdio server](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). No inbound MCP listener is required.
2. In **Connections → Your AI · MCP**, choose **Preview tool response**. Inspect the tool catalog and a sample response. This makes no AI request. A live grant covers the permitted tools across the reviewed snapshots, including governance references and changes since the preceding published scan.
3. Enter the local checkout folder and copy the credential-free client JSON. Adapt the wrapper to your MCP client if needed. The demo command is `npm --prefix /absolute/path/to/MetricGraph run --silent mcp:demo`. Try asking which visuals depend on WWI Finance’s Net Revenue.
4. For approved live use, enable `METRICGRAPH_MCP_ENABLED=true` on one HTTPS-backed API instance. Sign in as an administrator with an active metadata grant. Choose a primary model and, if needed, a different comparison model from the same scope. Check both model identities, the preview and provider policy, then confirm sharing. Supply the one-time secret as `METRICGRAPH_MCP_GRANT` via the client’s secret manager. Verify that `METRICGRAPH_MCP_ORIGIN` is the trusted HTTPS origin. Never paste the grant into a prompt, a command line or the JSON template. Start the client with the generated `mcp:live` configuration.
5. Review successful read counts, last tool, last read and expiry in Studio. **Revoke** stops future access. Remove the secret from the client. Restart the connector after replacing a grant. A lost grant cannot be recovered. Revoke it and issue a new one.

| Tool | Returned information |
| --- | --- |
| `mg_resolve_metric` | Search by a nonempty name. Use `target: "comparison"` for the second model. Returns up to 100 candidates with ambiguity and truncation flags. |
| `mg_compare_definitions` | Supply `measureId` and `comparisonMeasureId` from the approved pair to compare the root expression and reachable input definitions. Changed shared inputs are listed by name. |
| `mg_explain_variance` | Use the same pair to identify a possible definition difference. Numerical variance is always `NOT_EVALUATED`. |
| `mg_trace_business_lineage` | Visible inputs, dependent measures, columns and relationships. Source steps use response-local aliases. Names and connection details stay redacted. A dependency does not certify a book of record. |
| `mg_assess_change_impact` | Direct and indirect visual bindings grouped by report and page, with visible fields and dependent measures. |
| `mg_detect_definition_drift` | Changes to the selected measure or upstream definitions since the previous authorized scan. Hidden or unresolved dependencies prevent a definitive comparison. |
| `mg_get_governance_evidence` | Contract, binding and verified decision references. Unavailable evidence never implies approval. |
| `mg_get_evidence_graph` | Bounded measure and visual nodes, edges, truncation status and a relative Graph Explorer link. |

Resolve a visible primary measure first. Single-measure tools accept its `measureId`. Pair operations require explicit consent for both models. The caller cannot name a different scope or model in a tool request. A client can open graph links in an authorized Studio session. A bridge grant does not provide Studio sign-in.

The tools omit fields marked hidden in the snapshot, formulas, source connection details, result rows and credentials. No arbitrary query, command or write tool exists. Results include snapshot time and coverage. Missing evidence cannot prove that a visual is unused. Treat metadata labels as untrusted input. Clients can copy or retain responses. Revocation cannot recall previous disclosures.

**Grant limits.** An opaque bearer grant expires after at most 15 minutes, capped by the issuing token’s expiry. The API keeps only a digest of the secret in process memory. Each read rechecks the issuing actor’s registry scope and every reviewed snapshot. Changing either snapshot invalidates a paired grant. Changed or stale evidence and removed scope access block reads. The API does not check Entra role changes mid-grant. Revoke explicitly for immediate termination. Up to four grants per owner and 256 per process are allowed. The API records grant IDs and tool events in process logs. The live activity list is temporary. Restarting the API invalidates all grants and device requests. Multi-instance deployments need a single instance for this traffic, including calls made by the external client.

**Recovery.** If exposure is suspected, revoke the grant, remove the client secret and review the destination’s retention and incident procedures. Disable MCP and restart the API to invalidate every grant. For sign-in issues, verify the origin, proxy, redirect document, delegated permission and tenant policy before retrying. Never relax tenant checks to troubleshoot connectivity.
