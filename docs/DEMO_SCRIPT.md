# MetricGraph demo script

## Wide World Importers

1. Run `npm run dev:demo` and open [Revenue demo](http://127.0.0.1:4311/revenue). Ask why Sales reports $848,514.50 more Net Revenue than Finance for the same invoices.
2. Select May 2016 and Southwest. Preview the rebate change. Reset and open the Work Queue conflict to compare the DAX side by side.
3. Return to Revenue demo. Show the invoice checks in Reconciliation and the separate synthetic register under Data pipeline.
4. Open Graph Explorer and follow [the invoice and report paths](integrations/wide-world-importers.md#follow-the-evidence). Open the ontology review to discuss which sources a steward should approve.

## Review access before connecting

1. In [Connections](http://127.0.0.1:4311/connections), compare Microsoft SSO and device login. Show the identity policy and the separate scanner. The demo issues no Microsoft code.
2. Choose **Fabric CLI** or **Power BI** and select **Use sample JSON**. Select only Corporate Finance. Check its stable ID and run the preflight. Change the selection to show that the previous review clears.
3. Open [Your AI · MCP](http://127.0.0.1:4311/connections?method=mcp). Preview Net Revenue, select **report_usage** and show the Power BI visuals. Explain that the client can forward results to its own provider. No AI call or grant is needed for the preview.

## Enterprise governance

1. Run `npm run dev:demo` and open Overview. Point out separate estate, work, evidence-coverage, and governance-health signals. Trace one governance score to its numerator, denominator, and priority action.
2. Open Connections. Show that Fabric and optional AI model connectivity share the infrastructure settings area while retaining separate trust boundaries. Resolve the three default Fabric names, explicitly select `Regional Sales …4441`, run preflight, and start the scan. Watch it reach `COMPLETED_WITH_GAPS`; explain why partial visual evidence is not negative KPI evidence.
3. Open KPI Management, then KPI Catalog, and select Net Revenue. Read the business definition, owner, effective period, implementation health, variants, and projections before opening technical evidence.
4. Switch to Work Queue. Compare the two formulas and record one exact-implementation decision with rationale. Emphasize that a classifier raised the case but a human decided it.
5. Switch to Draft & Simulate. Show the optional AI connection status, then use Paste DAX to validate a mature query without a key. Continue to Sandbox and show the trust banner, production-consumption warning, expiry, and promotion. Promotion creates a draft and inherits no certification or approval.
6. Open [the enterprise Finance Model](http://127.0.0.1:4311/graph?lens=LINEAGE&scopeId=scope-enterprise-demo&modelId=model-finance&measureId=measure-net-revenue) to explore the separate governance example. Expand **Gross Sales** through **Sales ledger**. Fold that path and inspect **Performance trend** through **Net Revenue YTD**.

Close by stating that the Fabric provider is configuration-ready and read-only, while live tenant validation remains pending authorized credentials.
