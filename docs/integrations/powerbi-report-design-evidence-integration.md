# Power BI report-design evidence integration

## Purpose

MetricGraph can now turn a descriptive request into an optimized, draft-only Power BI report
blueprint grounded in one confirmed semantic model. The planner checks the approved registry binding first. It accepts three optional upstream evidence sources.

| Source | Evidence used by MetricGraph | Upstream version inspected |
| --- | --- | --- |
| `pbi-audit` | measure formulas, direct visual usage, DAX-only helper usage, unused measures, and existing page names | PyPI `0.2.0`; Git commit `d74c67862dd10aa50fcb8bab3c19402dc4281507` |
| `fabric-schema-drift-detective` | typed schema/measure drift, severity, rename confidence, workspace, and downstream impact | PyPI `0.1.2`; Git commit `344b04d0f601ee298716241950c95a017c604373` |
| `powerbi-ontology-extractor` | ontology entities/properties, relationships, and DAX-derived business rules | Git commit `9204b7ae9a0b1f87846b298b136f253a049f56f1` |

All three projects were MIT-licensed at the inspected versions. They remain optional Python-side
producers; MetricGraph does not install or execute them inside its Node.js API process.

## Implemented flow

```text
PBIP/PBIX/Fabric sources
  -> optional upstream Python analysis
  -> bounded JSON evidence
  -> MetricGraph contract validation and key normalization
  -> confirmed semantic-model inventory
  -> effective contract, reviewed implementation and supported regional filter path
  -> deterministic layout of validated fields
  -> draft-only report blueprint
  -> public-schema validation and draft PBIP/PBIR archive
  -> Power BI Desktop review before any future publication adapter
```

The planning API endpoint is `POST /api/v1/agent/report/preview`; the artifact endpoint is
`POST /api/v1/agent/report/pbir`. Studio exposes both under **KPI Management → Report Designer**.
The plan contains report pages, proposed visuals, referenced measure/dimension IDs, optimization
rationale, evidence providers, validation issues, and an explicit publication boundary. Users can
download the plan as `.metricgraph-report-plan.json` or render it into a `.pbip.zip` archive.

The PBIP archive contains the project entry point, report `.platform` metadata, a live read-only
`definition.pbir` connection to the confirmed Fabric semantic model, report/version/page metadata,
and one schema-backed `visual.json` per planned visual. KPI cards, line charts, bar charts, matrices,
and slicers map governed fields into the appropriate PBIR query roles. File names, layout, hashes,
and ZIP timestamps are deterministic for the same request and estate snapshot.

### Governed preview and export

Submit a confirmed model, an effective business date and a request for one KPI. Include
`businessContext` when a variant could change the definition. A regional breakdown can use
`CUSTOMER_REGION` or `SHIPMENT_DESTINATION`. For example, this request exercises the synthetic
positive control.

```json
{
  "semanticModelId": "model-finance",
  "confirmedModel": true,
  "effectiveDate": "2026-08-04",
  "description": "Show Gross Sales by region.",
  "regionRole": "CUSTOMER_REGION"
}
```

A `RECOMMEND` response identifies the approved definition, binding, measure and supporting
references. A `CLARIFY` or `WITHHOLD` response blocks downloads. Return the same request with
the response's `previewRevision` to the PBIR endpoint. The server reloads the authorized evidence,
recomputes the plan and rejects a mismatch. The revision check protects against changes during
review. It does not grant access or approve publication.

Only a matching, reviewed implementation can supply a measure. Critical drift excludes affected
fields. An audit entry for direct visual use can inform the layout score after selection. Imported
ontology entities, relationships and rules are untrusted suggestions. They cannot authorize a
mapping or increase the score. Unsupported time axes and unsupported breakdowns are withheld.
See the [execution record](../implementation/KPI_ONTOLOGY_EXECUTION_PLAN.md) for synthetic results,
scope requirements and recovery.

## Evidence envelope

The optional `integrationEvidence` object accepts the following top-level fields:

```json
{
  "pbiAudit": [
    {
      "name": "Net Revenue",
      "table": "Finance",
      "formula": "SUM(Sales[Gross Sales]) - [Returns]",
      "status": "USED (Visual + DAX)",
      "pages": ["Executive Summary", "Revenue Trend"],
      "callers": [],
      "callsOthers": ["Returns"]
    }
  ],
  "schemaDrift": [
    {
      "layer": "semantic_model",
      "driftType": "measure_change",
      "severity": "critical",
      "table": "Finance",
      "column": "Net Revenue",
      "oldValue": "old expression",
      "newValue": "new expression",
      "downstreamImpact": ["reports:Executive Summary"],
      "confidence": 1,
      "workspace": "Finance"
    }
  ],
  "ontology": {
    "ontologyItem": "Finance_v1",
    "version": "1",
    "source": "Finance.pbix",
    "entities": [
      {
        "name": "Finance",
        "properties": [
          { "name": "Date", "type": "date" },
          { "name": "Region", "type": "string" }
        ]
      }
    ],
    "relationships": [],
    "businessRules": [
      { "name": "Net Revenue", "entity": "Finance", "source": "DAX: Net Revenue" }
    ]
  }
}
```

The API also normalizes the native Schema Drift Detective names `drift_type`, `old`, `new`, and
`downstream_impact`, plus the native `pbi-audit` name `calls_others`, before schema validation. This
normalization changes keys only; malformed or oversized evidence still fails closed.

## Producing evidence

`pbi-audit` exposes its result list from `pbi_audit.cli.run_audit(...)` and its lower-level
`load_all_measures`, `load_visual_refs`, `build_dax_dependencies`, and `compute_results` functions.
Use the returned dictionaries as the `pbiAudit` array after renaming `calls_others` to
`callsOthers`, or rely on MetricGraph's key normalizer.

Fabric Schema Drift Detective exposes `DriftRecord.to_dict()`. Serialize a bounded list of those
dictionaries as `schemaDrift`; MetricGraph accepts its native snake_case names.

PowerBI Ontology Extractor's `FabricIQExporter.export()` result maps directly to the `ontology`
object fields used by MetricGraph. Only the bounded entity, relationship, and business-rule fields
defined by the contract are accepted.

## Safety and current limitations

- Evidence is untrusted input. It is size-bounded and schema-validated before planning.
- Model confirmation is mandatory. An unknown or out-of-scope model fails closed.
- Critical drift is a blocking selection signal, not an automatic repair instruction.
- The optimizer is deterministic and evidence-backed; it does not query fact rows or infer live
  metric values.
- No Python package runs in the API trust boundary, so Python dependencies, credentials, and source
  connections remain outside MetricGraph.
- Each PBIR JSON file pins an explicit Microsoft public-schema URL. The connected API fetches those
  versioned schemas, restricts references to Microsoft's Fabric schema namespace, and fails closed
  before returning an archive if validation fails. Unit tests use the deterministic structural
  validator without external network access.
- The artifact response includes an entry manifest, per-file hashes, an archive SHA-256, the schema
  URLs used, and an audit event. Its base64 payload is not persisted by MetricGraph.
- Automated evidence ingestion, evidence persistence/versioning, live semantic query validation,
  visual rendering QA, and report publication remain follow-up phases.

## PBIR compatibility boundary

Microsoft's current [PBIP report-folder documentation](https://learn.microsoft.com/en-us/power-bi/developer/projects/projects-report)
defines PBIR as a public, schema-backed report format that external applications may modify. The
MetricGraph renderer follows that folder model and does not mix PBIR-Legacy files into the
definition. It currently pins PBIP properties `1.0.0`, platform properties `2.0.0`, report
definition properties `2.0.0`, report `3.1.0`, page `2.0.0`, visual container `2.4.0`, and the
published pages/version metadata schemas.

Microsoft also publishes a preview [Power BI Report Authoring skill](https://learn.microsoft.com/en-us/power-bi/developer/agentic/power-bi-report-authoring-skill-overview)
for natural-language creation, modification, and validation of PBIR definitions. A later phase may
evaluate that first-party skill behind the existing MetricGraph blueprint and review gate.

PBIR and PBIP are still preview formats. The generated archive has passed the published JSON
schemas, but this development environment is macOS and cannot perform the final Power BI Desktop
open/render/save test. MetricGraph therefore labels it a **draft PBIP project**, requires Desktop
review, and does not claim that a schema-valid archive has been visually or semantically rendered.
