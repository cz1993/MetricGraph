# Wide World Importers revenue demo

Run `npm run dev:demo` and open [Revenue demo](http://127.0.0.1:4311/revenue). The checked-in snapshot works without SQL Server, Python, Power BI Desktop or a Fabric tenant. It contains totals by month and customer territory, model metadata, reconciliation results and Power BI report bindings. Source rows stay outside Studio.

## Why the reports disagree

Finance and Sales use the same 70,510 invoices and 228,265 invoice lines from January 2013 through May 2016. Both use USD and invoice dates. The Sales definition deliberately omits post-invoice rebates.

| Component | USD | Evidence |
| --- | ---: | --- |
| Gross sales excluding tax | 172,261,341.20 | Invoice extended prices less tax, checked against the ledger and reference warehouse |
| Returns | −3,194,019.50 | Simulated returns, since this release has no credit notes |
| Discounts | −681,072.10 | Simulated post-invoice discounts |
| Sales Net Revenue | 168,386,249.60 | Gross sales less returns and discounts |
| Rebates | −848,514.50 | Simulated customer rebates |
| Finance Net Revenue | 167,537,735.10 | Sales Net Revenue less rebates |

Choose **May 2016** and **Southwest**. Finance shows $632,889.00 and Sales shows $635,367.28. Select **Apply rebates to Sales** to see the $2,478.28 difference disappear. This changes only the preview. **Reset** returns to the full sample. **Review conflict** compares the two DAX definitions for the full period. Usage counts come from report definitions. Audience and activity estimates are illustrative.

### Follow the evidence

1. Select **Explore graph**. The default combined 2D view starts with Net Revenue and its immediate connections. Amounts in the graph cover all dates and territories.
2. Expand **Gross Sales**, **GrossAmount**, **Sales table**, **Gold · Sales**, **Prepare invoices** and **Sales.Invoices**. Inspect **WWI invoice register**. Expand **Rebates** to find its separate register. **Upstream** opens all input paths.
3. Inspect **Revenue by territory** for its grouping field. Expand **Net Revenue YTD** for **Cumulative revenue**. Select **Inspect report binding** to see the page, visual type, measures and grouping fields. Switch to **3D** to keep exploring the same paths.
4. Expand **Sales** or **Adjustments** in the ontology. Follow the shared customer, product and date relationships. **Review ontology** opens the editable proposal. Proposed keys come from the dimensional tables. The books of record, ontology and KPI contracts still require steward review.
5. Open **Reconciliation** for the 28 full-sample checks. The ledger and reference warehouse check the invoice calculation independently. They do not feed the Net Revenue formula. Open **Data pipeline** for row counts, actual table dependencies and source checksums.

## Rebuild the pipeline

Use the [repository prerequisites](../../README.md#run-the-product), Python 3.10 or later and SQLite 3.37 or later. Run these commands at the repository root.

```bash
npm run wwi:build
npm run wwi:test
npm run wwi:build -- --check
```

The first build downloads the two Standard BACPAC archives from [Microsoft’s Wide World Importers v1.0 release](https://github.com/microsoft/sql-server-samples/releases/tag/wide-world-importers-v1.0). The [Microsoft sample license](../../tools/wwi/LICENSE-WWI.txt) travels with the package. The loader verifies the pinned SHA-256 checksums before reading the archives. If a file fails verification, replace that file with a fresh copy of the same release. The build also retrieves Microsoft’s JSON schemas for validation.

With both archives cached, `npm run wwi:build -- --offline --check` runs locally and records external schema validation as skipped. The `--check` option rebuilds local outputs and fails if they differ from the tracked snapshot. Run the build without `--check` to update the snapshot after an intentional change. When local outputs exist, the tests verify the ZIP manifest, check every visual fits its page, and independently recalculate all 369 month and territory combinations from the CSV partitions. The source integration tests run when both archives are cached. Run `npm run demo:build` to regenerate the static site.

### Data model and controls

- [Ingestion](../../tools/wwi/ingest.py) reads selected columns from 18 operational tables and the reference warehouse's Fact.Sale table. It uses a transaction and retains integer cents, business dates and native quantities. The sample excludes contact details and labels salespeople by ID.
- [SQL transformations](../../tools/wwi/transform.sql) join invoice and order lines to their headers and prepare ledger entries. Invoiced prices already include original pricing deals. The separate simulated register applies full returns to positive lines with IDs divisible by 53 when there are no source credits. For nonreturned lines it applies a 2% discount on invoice numbers divisible by 5 and a 1.5% rebate on customer IDs divisible by 3. Each deduction uses the original ex-tax amount and rounds half up per line.
- Seven facts cover invoice lines, adjustments, customer transactions, order lines, purchase lines, stock movements and current inventory. Eight dimensions cover Calendar, Product, Customer, Geography, Account, Posting, Seller and Supplier. Customer represents the buyer. Account represents the billed party. Territory comes from the customer's delivery city.
- [Reconciliation](../../tools/wwi/pipeline.py) checks keys, row counts, order values, stock movements, postings and warehouse totals. It compares invoice value, account, tax and date per ledger entry. The warehouse comparison includes quantity and profit. A failed check stops publication of the snapshot.
- The pipeline creates [three semantic models](../../packages/test-fixtures/src/wwi/metrics.ts) with 71 DAX measures. It exports five Power BI projects and reads 44 visual definitions back through MetricGraph's PBIR parser. The demo uses SQL for amounts. The parser verifies field references and records the observed visual roles. It cannot verify DAX results or visual rendering.

## Open the Power BI projects

Extract `artifacts/wwi/MetricGraph-WWI-PowerBI.zip` into `C:\MetricGraph` so that `C:\MetricGraph\data\Sales.csv` exists. Alternatively, set the model's **DataFolder** parameter to the extracted data directory. Open `WWI-Finance-Revenue-review.pbip` in Power BI Desktop and refresh. Compare its Net Revenue card to `WWI-Sales-Sales-performance.pbip`. The other three projects cover finance controls, stock and procurement.

The ZIP includes the TMDL models, PBIR reports, 15 CSV partitions, a file checksum manifest and `lineage.json`. The generator records Desktop refresh and DAX execution as pending. It publishes nothing to Fabric or Power BI. Use the generated files in a separate working directory if editing them in Desktop. A rebuild replaces generated files under `artifacts/wwi/PowerBI`.

For local inspection, `artifacts/wwi/warehouse.sqlite` contains the source projections, dimensional tables and the `revenue` view. The build stores its controls and dependency list in `artifacts/wwi/pipeline.json`. Only the [aggregate snapshot](../../packages/test-fixtures/src/wwi/snapshot.json) goes into the demo repository.
