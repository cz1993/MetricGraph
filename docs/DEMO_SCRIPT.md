# MetricGraph demo script

Use the [public demo](https://cz1993.github.io/MetricGraph/) for the walkthrough. You can also run `npm run dev:demo` and open [Revenue demo](http://127.0.0.1:4311/revenue) locally. The public demo uses precomputed sample totals and synthetic metadata. It runs in the browser without a tenant, credentials or an AI service.

## Wide World Importers

1. Open [Net Revenue](https://cz1993.github.io/MetricGraph/#/revenue). Ask why Sales reports $848,514.50 more Net Revenue than Finance for the same invoices.
2. Select [May 2016 and Southwest](https://cz1993.github.io/MetricGraph/#/revenue?period=2016-05&territory=Southwest). Preview the rebate change. Reset and open the Work Queue conflict to compare the DAX side by side.
3. Return to Revenue demo. Show the invoice checks in Reconciliation and the separate synthetic register under Data pipeline.
4. Open [Graph Explorer](https://cz1993.github.io/MetricGraph/#/graph) and follow [the invoice and report paths](integrations/wide-world-importers.md#follow-the-evidence). Open the ontology review to discuss which sources a steward should approve.

## Review access before connecting

1. In [Connections](https://cz1993.github.io/MetricGraph/#/connections), compare Microsoft SSO and device login. Show the identity policy and the separate scanner. The demo issues no Microsoft code.
2. Choose **Fabric CLI** or **Power BI** and select **Use sample JSON**. Select only Corporate Finance. Check its stable ID and run the preflight. Change the selection to show that the previous review clears.

## Let a simulated AI trace Net Revenue

1. Open [Your AI · MCP](https://cz1993.github.io/MetricGraph/#/connections?method=mcp). Point out MetricGraph and Microsoft Fabric IQ on either side of the AI client. Review the eight evidence tools. **Preview tool response** shows the raw sample before consent.
2. Select **MetricGraph MCP** only and choose **Grant demo access**. The simulation gives one client read-only access for 15 minutes. No key, Microsoft sign-in or AI service is involved.
3. Type your own question and press Enter, or select **Ask my AI** to try “Which Power BI visuals depend on Net Revenue?” The **Revenue** page of **Revenue review** has four matches.

| Visual | How it uses Net Revenue |
| --- | --- |
| Net revenue KPI | Direct |
| Revenue by territory | Direct |
| Cumulative revenue | Through Net Revenue YTD |
| Monthly results | Through Net Revenue MTD and Revenue YoY % |

4. Ask “Which are indirect?” Use **Verify in Graph Explorer** to inspect the downstream paths in a separate tab.
5. Ask “Why is Net Revenue different between Finance and Sales?” Choose **Allow comparison** to add WWI Sales metadata and simulated Microsoft Fabric IQ totals for the rest of the same 15 minutes. **Keep Finance only** leaves the existing access unchanged.
6. Read the two provider labels. MetricGraph verifies the extra dependency on Rebates. Fabric IQ simulates one query per model. Check the full sample. Sales reports $168,386,249.60. Finance deducts $848,514.50 in simulated post-invoice rebates and reports $167,537,735.10.
7. Ask “What about May 2016?” and then “And Southwest?” Choose **Compare in Graph Explorer**. Select **WWI Finance**, **WWI Sales** and **Rebates** to see each calculation. The graph retains the selected month and territory. The $2,478.28 gap matches the rebate amount. **Reconcile totals** opens the same selection in the revenue demo.
8. Return to the chat. Ask “What if Sales deducted rebates?” This previews the effect without editing either model. Ask “Show me the evidence” for links to the two definitions and the rebate source.
9. Select **Review activity**. Inspect `mg_explain_variance`, `mg_get_evidence_graph` and each model’s simulated `ExecuteQuery` response. Revoke **Fabric IQ** only.
10. Ask “Is either definition approved for board reporting?” Then ask “When did the definitions diverge?” Finance is in review. Sales has no verified approval record. MetricGraph reports the missing baseline without querying totals.
11. Ask “What was Finance Net Revenue in May 2016?” The client requests Fabric IQ access again. Choose **Keep metadata only**. Choose **Revoke access**, then **Try asking again**. The client keeps earlier answers. The next request is blocked and the successful read count stays unchanged.
12. **Reset demo** clears the simulated grant, chat and activity. Leaving this view also clears the simulation. The optional local MCP configuration below the walkthrough is independent.

## Enterprise governance

1. Run `npm run dev:demo` and open Overview. Point out separate estate, work, evidence-coverage, and governance-health signals. Trace one governance score to its numerator, denominator, and priority action.
2. Open Connections. Show that Fabric and optional AI model connectivity share the infrastructure settings area while retaining separate trust boundaries. Resolve the three default Fabric names, explicitly select `Regional Sales …4441`, run preflight, and start the scan. Watch it reach `COMPLETED_WITH_GAPS`; explain why partial visual evidence is not negative KPI evidence.
3. Open KPI Management, then KPI Catalog, and select Net Revenue. Read the business definition, owner, effective period, implementation health, variants, and projections before opening technical evidence.
4. Switch to Work Queue. Compare the two formulas and record one exact-implementation decision with rationale. Emphasize that a classifier raised the case but a human decided it.
5. Switch to Draft & Simulate. Show the optional AI connection status, then use Paste DAX to validate a mature query without a key. Continue to Sandbox and show the trust banner, production-consumption warning, expiry, and promotion. Promotion creates a draft and inherits no certification or approval.
6. Open [the enterprise Finance Model](https://cz1993.github.io/MetricGraph/#/graph?lens=LINEAGE&scopeId=scope-enterprise-demo&modelId=model-finance&measureId=measure-net-revenue) to explore the separate governance example. Expand **Gross Sales** through **Sales ledger**. Fold that path and inspect **Performance trend** through **Net Revenue YTD**.

Close by stating that the Fabric provider is configuration-ready and read-only, while live tenant validation remains pending authorized credentials.
