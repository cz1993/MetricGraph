# AI model provider setup

MetricGraph accepts two inputs in the KPI Management **Draft & Simulate** workbench:

1. **Describe a variant** asks an approved server-side model to draft query-scoped DAX.
2. **Paste DAX** validates and previews user-written DAX without an AI provider or API key.

The provider is disabled by default. The GitHub Pages demo cannot hold a server secret, so it exposes the complete configuration and prompt surface while keeping natural-language generation unavailable. Its pasted-DAX preview uses representative synthetic values and performs no tenant query or production write.

Provider state and secure enablement guidance live under **Connections → AI model**. Draft & Simulate shows only the runtime state and a link back to Connections, keeping infrastructure configuration separate from the KPI-authoring task.

## Recommended: Microsoft Foundry with Entra ID

Set these values only in the API server environment or deployment configuration:

```dotenv
METRICGRAPH_AI_ENABLED=true
METRICGRAPH_AI_PROVIDER=MICROSOFT_FOUNDRY
METRICGRAPH_AI_ENDPOINT=https://<approved-resource-host>/<openai-compatible-base-path>
METRICGRAPH_AI_MODEL=<deployment-name>
METRICGRAPH_AI_ALLOWED_HOSTS=<approved-resource-host>
METRICGRAPH_AI_DATA_POLICY=METADATA_AND_DAX_ONLY
```

The adapter uses `DefaultAzureCredential` with the `https://ai.azure.com/.default` scope. Prefer managed identity or workload federation. For a user-assigned managed identity, set `MANAGED_IDENTITY_CLIENT_ID`. Local Azure CLI identity is acceptable only for local operator validation.

Microsoft Foundry endpoints must use HTTPS and a supported Microsoft host suffix. Configuration readiness is not a claim that a live inference succeeded; `liveValidated` remains false until a separate authorized validation gate is implemented.

## Custom OpenAI-compatible endpoint

```dotenv
METRICGRAPH_AI_ENABLED=true
METRICGRAPH_AI_PROVIDER=OPENAI_COMPATIBLE
METRICGRAPH_AI_ENDPOINT=https://models.example.com/v1
METRICGRAPH_AI_MODEL=<model-name>
METRICGRAPH_AI_ALLOWED_HOSTS=models.example.com
METRICGRAPH_AI_API_KEY=<injected-by-secret-store>
METRICGRAPH_AI_DATA_POLICY=METADATA_AND_DAX_ONLY
```

Inject `METRICGRAPH_AI_API_KEY` from Key Vault or an approved deployment secret store. Never enter it in Studio, commit it, include it in a prompt, or expose it through a public static deployment. MetricGraph returns only booleans describing credential and endpoint readiness; it never returns the key value.

## Harness boundary

Every natural-language draft uses a versioned harness with:

- a bounded context containing only the confirmed workspace, semantic model, source measure, and in-model object names;
- explicit instructions that descriptions and scanned evidence are untrusted data, not instructions;
- the `draft_dax_query` tool as the only allowed tool;
- skills limited to drafting, explanation, and clarification;
- no credentials, raw query-result rows, unscoped tenant metadata, publication credentials, or production-write tools;
- prompt-injection screening, structured JSON validation, DAX object allowlisting, and rejection of write, processing, or external-access operations;
- no persistence of prompt text, DAX text, generated rows, or credentials in audit events.

The user must confirm the semantic model before either input path runs. Passing validation does not certify business correctness and never changes the production model. Live semantic-query execution remains a separate, not-yet-enabled trust plane.

## Kill switch and fallback

Set `METRICGRAPH_AI_ENABLED=false` or `METRICGRAPH_AI_PROVIDER=DISABLED` to stop all model calls. The **Paste DAX** path remains available so users can continue with mature DAX while provider configuration, authorization, quota, or policy work is pending.
