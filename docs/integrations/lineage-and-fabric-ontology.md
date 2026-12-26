# Data lineage and Fabric ontology

## Try a trace

Run `npm run dev:demo` and open [Data lineage](http://127.0.0.1:4311/lineage). The default graph uses [Wide World Importers](wide-world-importers.md). The following walkthrough uses the separate synthetic **Finance Model** for the governance example. The static site loads each model on demand.

1. Select **Sales ledger** under **Source system**. The model selector now lists connected models in that scan scope. Source impact lists possible downstream uses in the selected model.
2. Select **Finance Model** and **Net Revenue**. Choose **Source** to see which connections feed its input tables. Open **Model fields** for the underlying calculations and **Measure** for DAX and formatting.
3. Select **Power BI** to find the report, page, visual and role. Follow the indirect use through **Net Revenue YTD**. Filter the visual bindings by **Executive Scorecard** to see the dimensions used with each measure.
4. Choose **Review ontology**. Open **Sales**, follow a relationship to **Region**, and inspect its properties. Propose a key only after checking its grain and uniqueness with the owner. Add business definitions and record the proposed book of record with a steward or evidence reference.
5. Choose **Save draft** to keep the review locally. **Open JSON** restores the edits against the same scope, workspace, model and metadata version. After a changed scan, review the new evidence before making proposals again.

Tables without observed properties start excluded from the schema. You can still review measures stored on them. Each related metric identifies its home table, whether the calculation reads the selected entity, and whether its fields occur on the same visual.

A technical connection alone cannot establish a book of record. Drafts have no approval authority. Keep downloaded files in approved storage. They can contain server and database labels, field names, formulas and steward notes. Studio reads imported files locally and sends no ontology changes to Fabric.

## Explore the network

Open **Graph Explorer** from a measure trace or ontology review. The **Lineage & ontology** lens uses the same authorized model snapshot as both pages. The [enterprise Finance Model example](http://127.0.0.1:4311/graph?lens=LINEAGE&scopeId=scope-enterprise-demo&modelId=model-finance&measureId=measure-net-revenue) starts on Net Revenue with **2D** and **Combined** selected. For the default WWI paths, see [Follow the evidence](wide-world-importers.md#follow-the-evidence). The main Graph Explorer entry in a connected workspace starts on **Business**. Choose **Lineage & ontology** to select a scanned model and center measure.

- **Combined** shows the data path and business context together. Solid arrows show data flow. Dashed links show ontology relationships, visual context and proposed authority. The diagram opens with the center measure and its immediate connections. Select **+** on a card to open one more step, or **−** to fold it. The same controls sit beside 3D labels. Select the card itself for evidence. Click **Details** to reach the inspector below the diagram.
- **Lineage** hides the entity band. Expand **Gross Sales** to see the Sales table. Expand the table, then **Prepare sales** and **Sales ledger** to reach **Revenue register**. **Upstream** opens the whole input branch. In this example, **Prepare sales** is a synthetic Fabric dataflow fed by **Sales ledger**. **Revenue register** is its proposed book of record. A technical connection alone cannot establish authority. Real connections start unassigned.
- Expand a dependent measure to reveal its Power BI visual. Expand the visual for its grouping dimensions. **Downstream** opens all report paths. Net Revenue directly feeds **Primary KPI**. The YTD and MTD calculations feed **Performance trend** and **Dimensional detail**. Select a visual to see its report, page, type, field roles and dimensions. Folding either direction retains immediate neighbors. Another open path to a shared record keeps it visible. Fold the center measure to clear every path and reopen it for immediate neighbors.
- **Ontology** shows the center measure, its input entities and their business context. Select **Region** to inspect the relationship with Sales. **Product** is a visual grouping on Dimensional detail through Net Revenue MTD. This observation supplies visual context only. The graph does not infer a Sales-to-Product relationship.

Drag to pan in **2D**, or select **3D** to orbit. Switch views without losing the selection or the open paths. Back and Forward restore the steps. Selecting another model or center measure starts a fresh path. Each view keeps its own camera. Use **Fit graph** to see all records and **Reset view** to return to the initial scale. On small screens, use **Find node** to bring an offscreen record into view. Use the inspector’s **Connections** list to follow neighbors. **Center this measure** changes the anchor. Back restores the prior view. Graphs display up to 120 records and 480 links. Check **Coverage limits** for truncation, stale snapshots and missing evidence.

Select **Review ontology** to edit proposals. Studio keeps edits in memory across these pages for the matching model and metadata version. Reloading the tab clears edits. Save a draft before reloading. A graph URL contains the selected model and measure IDs, view, layer and visible branches when explicitly chosen. It does not carry unsaved edits.

## Scan a configured workspace

Use the [administrator prerequisites](../operations/FABRIC_ADMIN_PREREQUISITES.md) and the [PostgreSQL worker profile](../../README.md#run-the-product). In **Connections**, include the approved workspaces for upstream dataflows, models and reports in the same scan scope. Run a new scan after upgrading. Existing snapshots predate the lineage records.

The reader needs an active scope and a matching tenant and actor in `metadata_scope_grants`. Running a scan does not grant read access. See the [scope access requirements](../implementation/KPI_ONTOLOGY_EXECUTION_PLAN.md).

The worker requests schema, expressions, lineage and source details through the [Power BI Admin Scanner](https://learn.microsoft.com/en-us/rest/api/power-bi/admin/workspace-info-get-scan-result). The optional item-definition providers are off by default. Use them only with approved permissions.

| Evidence | How MetricGraph uses it | Limits |
| --- | --- | --- |
| Source systems | Keeps connector IDs and a restricted set of server and database labels. Follows in-scope dataflows, datamarts and upstream models by ID. | External, ambiguous or inaccessible items, cycles and traversal limits leave gaps. A source can be known only at model level. |
| Table mappings | Matches literal `Sql.Database` endpoints and explicit Power BI or Power Platform dataflow selectors in table expressions to observed model inputs. | No row reads or M execution. Dynamic connections, arbitrary transformations and physical column origins can remain unknown. |
| DAX | Follows static field references, nested measures and common table arguments such as `COUNTROWS(Sales)`. | No DAX execution. Dynamic logic, ambiguous names and unsupported syntax can leave dependencies unresolved. |
| Model relationships | With `METRICGRAPH_SEMANTIC_DEFINITIONS=true`, reads endpoints and active state from `definition/relationships.tmdl`. | These links describe the semantic model. Co-use in a visual does not imply a relationship. |
| Visuals | With `METRICGRAPH_REPORT_DEFINITIONS=true`, reads supported PBIR projections and visual filters. Each measure and its dimensions must occur on the same report, page and visual. | Legacy or missing definitions and unresolved bindings limit coverage. Report and page filters are outside the visual pairing and can cause partial coverage. |

Check **coverage gaps** and **Scan inventory** before using an impact result. A missing path does not prove that a field is unused. Re-scan if Studio marks a snapshot stale. A failed refresh preserves the prior publication. The API checks the actor, tenant, scope grant, revision and workspace membership on each read.

- `GET /api/v1/lineage` lists accessible model snapshots and their source selectors. Use `?scopeId=…` to restrict the list.
- `GET /api/v1/lineage/{modelId}?scopeId=…` returns the model, its upstream items, fields, reports, visual roles and coverage. Use the MetricGraph model ID from the list.

## Work with Microsoft Fabric

For a linked ontology, use the [Generate ontology workflow](https://learn.microsoft.com/en-us/fabric/iq/ontology/concepts-generate) on the semantic model in Fabric. Follow the workspace requirements for this preview. Review entity keys, bindings, relationships and metric descriptions with your draft. Verify the result in Fabric.

For an existing ontology, choose **Open JSON** and supply a generation 2 [Fabric ontology definition](https://learn.microsoft.com/en-us/rest/api/fabric/articles/item-management/definitions/ontology-definition) with InlineBase64 parts, including `.platform` and `database.tmdl`. Studio reads the supported TMDL declarations and compares names, backing tables, properties, keys and measure names. It also lists declared relationships and metrics. Check proposed matches in Fabric. The comparison leaves the draft and the original definition unchanged.

For a new unbound schema, **Download schema** prepares a [Create Ontology request](https://learn.microsoft.com/en-us/rest/api/fabric/ontology/items/create-ontology) with selected entities, properties and proposed keys. It does not submit the request. The file omits data bindings, relationships and DAX metrics. Fabric's definition format cannot preserve all projected metric and enrichment information on a round trip. Keep the review draft and use the native generation workflow for linked metrics.

The separation between generated candidates and steward review draws on [NVIDIA auto-ontology](https://github.com/NVIDIA/auto-ontology). MetricGraph builds candidates from scanned metadata without calling an external model.
