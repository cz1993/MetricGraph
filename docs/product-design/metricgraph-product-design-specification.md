# MetricGraph Product Design Specification

## KPI discovery, classification, variants, sandbox, and graph architecture

The canonical product direction for live semantic execution and agent-ready artifacts is the [MetricGraph white paper](../WHITEPAPER.md). Its execution sequence and security gates are defined in the [enterprise connectivity, agentic KPI, and simulation plan](../implementation/ENTERPRISE_CONNECTIVITY_AGENTIC_EXECUTION_PLAN.md). This specification remains authoritative for the KPI, graph, usage, variant, and sandbox domain model.

| Field | Value |
|---|---|
| Status | Initial product design |
| Relationship | Technical companion to the MetricGraph white paper |
| Product posture | Platform-neutral core with a Microsoft Fabric-first enterprise profile |
| Primary audience | Product, data governance, BI, analytics engineering, and platform teams |
| Date | August 2026 |

> **Core design decision:** MetricGraph does not equate a Power BI measure with a KPI. It inventories every measure, identifies which measures are presented to people, classifies their role, and promotes only human-approved business concepts into the canonical KPI registry.

**Related designs:**

- [`../ui-ux/metricgraph-ui-ux-design-specification.md`](../ui-ux/metricgraph-ui-ux-design-specification.md) defines the business-facing application, visual system, interaction model, and 3D force-directed Graph Explorer.
- [`../integrations/fabric-workspace-scope-and-scan-design.md`](../integrations/fabric-workspace-scope-and-scan-design.md) defines workspace-name scope onboarding, Fabric identity and permission modes, scanner orchestration, visual-usage enrichment, and recurring scans.

---

## 1. Purpose

This document converts the product direction in the white paper into an implementable design for four unresolved areas:

1. How MetricGraph distinguishes likely business KPIs from intermediate, technical, presentation, and unused measures.
2. How it represents time-based, dimensional, organizational, exceptional, and other legitimate KPI differences without creating an uncontrolled number of duplicate KPIs.
3. How it supports temporary, disposable, simulation, and A/B-test metrics without weakening the trusted KPI catalog.
4. What the word **Graph** means in MetricGraph, including the graph model, algorithms, storage pattern, APIs, and user experiences that depend on it.

The design is Power BI and Fabric-aware because that is the first enterprise environment. The domain model remains portable: the same concepts can later be populated from dbt, Looker, Tableau, SQL metric views, spreadsheets, or other semantic systems.

---

## 2. Executive design decisions

The following decisions are normative for the product unless a later architecture decision explicitly replaces them.

| Topic | Decision |
|---|---|
| Measure versus KPI | A measure is a technical calculation object. A KPI is a governed business concept. The relationship can be one-to-many in either direction and must be explicit. |
| Visual-use hypothesis | Direct use in a visible, primary quantitative visual role is a strong signal that a measure is a **presented metric candidate**. It is not sufficient evidence that the measure is a KPI. |
| Nonvisual measures | They remain in the technical inventory and dependency graph. By default, they are excluded from the business KPI review queue unless manually declared, externally consumed, or needed for impact analysis. |
| MTD, QTD, YTD, prior-year, rolling-window measures | These are normally **projections** of a base KPI, not separate canonical KPIs and not business variants. Calculation groups should be recognized where they replace duplicate measures. |
| Product, region, customer segment | These are normally **slices** of the same KPI. They become variants only when the business definition or calculation rule changes for that scope. |
| Logic changes between years | A rule that changes over valid time is normally an effective-dated **contract version**, not a variant. Concurrent definitions for different scopes are variants. |
| Department or team differences | They are variants only when the teams legitimately use different definitions. A different audience, owner, or report alone does not create a variant. |
| Exceptions | Exceptional logic is represented as a time-bounded override with justification, precedence, owner, and expiry. |
| Temporary and A/B metrics | They belong in a separately governed sandbox. They never inherit certification, are hidden from the default trusted catalog, and require an owner and expiry. |
| Graph architecture | MetricGraph uses a graph-first domain model. A transactional relational store remains the system of record; a replaceable graph projection supports traversal, classification, reconciliation, impact analysis, and AI retrieval. |
| Fabric deployment | The Fabric profile uses the MetricGraph web app for workflows, Fabric SQL Database for transactional records, and Fabric Graph for the graph projection when available and approved. |
| Fabric workspace scope | Users paste workspace names; MetricGraph resolves them to stable IDs, freezes a versioned scope, inventories every semantic model, report, and measure in scope, and then derives KPI candidates. Names are never the durable identity. |
| Existing tools | Measure Killer can provide where-used and dependency evidence; Tabular Editor and DAX Studio remain technical authoring and diagnostics tools. MetricGraph owns classification, business identity, variants, decisions, and lifecycle. |

![Classification funnel from measures to governed KPIs](../assets/classification-funnel.svg)

---

## 3. Domain boundary and terminology

### 3.1 Measure

A **measure** is an executable or evaluable calculation object in a technical platform. In Power BI, this usually means a model measure expressed in DAX, but the generalized product also allows SQL expressions, metric-view metrics, dbt metrics, LookML measures, spreadsheet formulas, and future implementation types.

A measure can be:

- displayed directly to a user;
- used as a numerator or denominator;
- used only by another measure;
- used for dynamic titles, colors, or conditional formatting;
- used as a target, threshold, ranking, or selector;
- unused but retained in a model;
- technically correct but semantically ambiguous;
- one of several implementations of the same business concept.

### 3.2 Presented metric

A **presented metric** is a quantitative result intentionally shown to a consumer in a business-facing experience. It can appear in a card, KPI visual, scorecard, chart, table, matrix, tooltip, exported table, agent response, API response, or another consumption surface.

A presented metric is not automatically a KPI. For example, a table can display hundreds of operational measures that are useful but not “key” indicators.

### 3.3 KPI candidate

A **KPI candidate** is a presented metric that has enough business and decision-oriented evidence to warrant governance review. Evidence can include:

- use in a card, KPI, gauge, scorecard, executive summary, or monitored objective;
- an explicit target, threshold, status, or desired direction;
- repeated use across reports or departments;
- a business description and named owner;
- a relationship to an objective, outcome, risk, or decision;
- manual declaration by a steward or business owner.

The classifier may recommend a KPI candidate, but it cannot make the business approval decision.

### 3.4 Canonical KPI

A **canonical KPI** is a business-owned, approved, versioned concept. It has a stable identity independent of any particular DAX formula, SQL view, semantic model, report, or vendor platform.

### 3.5 KPI family

A **KPI family** groups the canonical concept with its effective-dated versions, legitimate scoped variants, projections, targets, implementations, aliases, and historical mappings.

### 3.6 Implementation binding

An **implementation binding** states how closely an observed technical measure implements a specific KPI contract version or variant. Typical conformance states are:

- exact;
- equivalent under documented assumptions;
- approximate;
- conflicting;
- deprecated;
- unknown;
- pending validation.

### 3.7 Projection, slice, version, variant, and scenario

These terms deliberately separate different forms of variation that are often incorrectly modeled as duplicate KPIs.

| Construct | Meaning | Example |
|---|---|---|
| Projection | Reusable calculation perspective applied to the same KPI definition | Revenue YTD, Revenue rolling 12 months, Revenue versus prior year |
| Slice | Same KPI definition evaluated under ordinary filter context | Revenue for Ontario, Revenue for Product A |
| Contract version | The approved definition changes over valid time | From 2026 onward, rebates are deducted at shipment instead of settlement |
| Governed variant | A legitimate concurrent definition applies to a defined scope | Service division margin uses billable revenue; retail margin uses net sales |
| Sandbox scenario | Temporary hypothetical or experimental calculation | Proposed retention definition for an A/B test |

![KPI concept with versions, variants, projections, slices, and sandbox scenarios](../assets/kpi-variant-model.svg)

---

## 4. Evaluation of the visual-use hypothesis

### 4.1 The hypothesis

The proposed assumption is:

> A real KPI is used in a visual. If a measure is not used in a visual, it is not a KPI.

This is a strong and practical starting point, but it should be implemented as a **candidate-discovery rule**, not as an absolute truth rule.

### 4.2 Why the hypothesis is valuable

It substantially reduces the initial review population. Enterprise semantic models can contain thousands of measures, many of which are helper calculations or abandoned artifacts. Starting from measures that appear in consumed reports focuses governance effort on calculations that people actually see.

It also creates an evidence trail. MetricGraph can show the reviewer the exact report, page, visual, role, title, and context in which a measure appears. That is much more useful than presenting a flat list of DAX expressions.

### 4.3 Why direct visual use is not sufficient

Several measure types are used in visuals but are not KPIs:

- Dynamic title and subtitle measures.
- Conditional-formatting measures that return a color, flag, or label.
- Tooltip-only measures.
- Ranking, sorting, selection, and field-parameter helpers.
- Target, threshold, benchmark, and status measures that support a KPI but are not the KPI itself.
- MTD, QTD, YTD, prior-year, variance, and percentage-change projections of a base KPI.
- Operational metrics shown in tables that are useful but not key performance indicators.
- Visual calculations stored inside a visual rather than the semantic model.
- Measures placed on hidden pages or hidden visuals for navigation, bookmarks, or development purposes.

Therefore, the classifier must understand **how** a measure is used, not merely whether it occurs somewhere in a report definition.

### 4.4 Why lack of visual use is not definitive

A legitimate KPI can temporarily have no detected visual use because:

- it is approved but not yet deployed;
- it is used in Excel, a paginated report, an API, an embedded application, a Fabric data agent, or another consumer outside the scanned report scope;
- it is exposed through a calculation group, field parameter, or composite-model pattern that obscures a simple direct reference;
- the report definition is inaccessible because of permissions, encryption, unsupported format, or incomplete scan scope;
- it is a planned replacement for a deprecated KPI;
- it is consumed only through another measure;
- the report is outside the Fabric tenant or stored in source control but not deployed.

MetricGraph must display scan coverage and confidence so that “not detected” is never presented as “does not exist.”

### 4.5 Refined operational rule

The product should use the following rule:

> **Direct use in a visible, primary quantitative visual role promotes a measure into the Presented Metric Candidate queue. Additional decision, business, reuse, and governance evidence can promote it into the KPI Candidate queue. Human approval creates the canonical KPI.**

For the first pilot, a pragmatic scope reduction is acceptable:

- Start business review from measures directly displayed in in-scope Power BI visuals.
- Retain all other measures in the technical inventory and dependency graph.
- Allow stewards to manually nominate nonvisual measures.
- Add external-consumption adapters progressively.

This preserves the efficiency of the original idea without turning a useful heuristic into a false definition.

---

## 5. KPI discovery and measure-classification solution

### 5.1 Classification funnel

MetricGraph uses a staged funnel rather than a binary KPI/not-KPI label:

1. **All observed measures** - every measure discovered in the scanned semantic models.
2. **Referenced measures** - directly used in a consumer or transitively required by something that is used.
3. **Presented metric candidates** - directly bound to a visible, quantitative data role.
4. **KPI candidates** - presented metrics with business and decision-oriented evidence.
5. **Canonical KPIs** - approved and governed business concepts.

The technical inventory contains all five stages. The default business catalog contains only approved KPIs, with an optional view for candidates and experimental metrics.

### 5.2 Required metadata inputs

The Power BI and Fabric connector should combine several evidence sources.

| Evidence source | Primary use |
|---|---|
| Fabric/Power BI scanner APIs | Workspaces, reports, semantic models, ownership, endorsement, measures, DAX, and other subartifact metadata |
| Fabric Get Report Definition / PBIR / PBIR-Legacy | Pages, visuals, bindings, filters, roles, visibility, and report-to-model references |
| TMDL, TOM, XMLA, and `INFO.VIEW.MEASURES()` | Detailed measure definitions, hidden state, display folders, format strings, lineage tags, and model metadata |
| `DISCOVER_CALC_DEPENDENCY` and DAX parsing | Measure-to-measure and measure-to-column dependency edges |
| Measure Killer export or automation output | Existing where-used, visual, dependency, report, Excel, and paginated-report evidence when licensed and approved |
| Fabric activity and consumption metadata | Report/page use, recency, audience, and confidence that a visual is materially consumed |
| Manual declarations | Business owner nomination, exclusion, override, and known external consumption |

MetricGraph should not build a second tenant-wide where-used engine when Measure Killer already provides acceptable, exportable evidence. The connector contract supports both:

- **Specialist-tool adapter:** import a normalized usage graph from Measure Killer or another approved scanner.
- **First-party fallback:** derive the graph from Microsoft APIs, report definitions, XMLA/TOM, and source-control artifacts.

### 5.3 Usage observations

Every detected reference becomes a `UsageObservation`, not merely a Boolean flag.

Recommended fields include:

```yaml
usage_observation:
  id: usage_01J...
  measure_id: measure_01J...
  consumer_type: power_bi_visual
  workspace_id: ...
  report_id: ...
  page_id: ...
  visual_id: ...
  visual_type: cardVisual
  visual_role: Data
  usage_class: primary_quantitative
  page_visibility: visible
  visual_visibility: visible
  report_environment: production
  report_endorsement: certified
  observed_at: 2026-08-03T02:00:00Z
  provenance: fabric_report_definition
  confidence: 1.0
```

This structure allows a measure used in a card value to be treated differently from a measure used only to color the card background.

### 5.4 Visual-role taxonomy

The connector normalizes platform-specific role names into a stable product taxonomy.

| Normalized role | Examples | Classification effect |
|---|---|---|
| Primary quantitative | Card callout, KPI indicator, gauge value, chart Y value, matrix/table value | Strong presented-metric evidence |
| Secondary quantitative | Target, benchmark, reference line, error bar, trend value | Supporting metric evidence; often linked to a KPI |
| Comparative | Variance, prior-period result, percentage change | Likely projection or companion metric |
| Tooltip | Tooltip field only | Weak presentation evidence |
| Conditional presentation | Color, icon, label, data-bar, visibility rule | Helper/presentation evidence, not KPI evidence |
| Text and navigation | Dynamic title, subtitle, button label, URL | Helper/control evidence |
| Filter and selection | Visual/page/report filter, slicer label, field parameter selector | Control evidence |
| Hidden support | Hidden page, hidden visual, bookmark-only object | Low-confidence consumption evidence |
| External result | Excel pivot, paginated report, API, data agent response | Presented metric evidence outside interactive Power BI visuals |

The normalized taxonomy must be configuration-driven because visual types and role names evolve.

### 5.5 Classification classes

MetricGraph stores a classification with confidence and explanation. It does not discard the original measure.

| Classification | Meaning |
|---|---|
| Presented Metric Candidate | Directly shown in a primary quantitative role, but not yet determined to be a KPI |
| KPI Candidate | Likely decision-critical metric suitable for business review |
| KPI Projection | Time, comparison, rolling, variance, or other reusable perspective of a base KPI |
| KPI Target or Benchmark | Desired value, threshold, budget, plan, or external reference associated with a KPI |
| Component Measure | Numerator, denominator, base, or intermediate calculation used by another metric |
| Presentation Helper | Title, label, color, icon, tooltip helper, dynamic format, or visibility calculation |
| Technical Control | Selector, parameter, security, diagnostics, refresh, or orchestration-related measure |
| Unused or Orphaned | No detected direct or transitive use in the covered scope |
| Unknown | Evidence is incomplete or contradictory; human review is required |

A measure can have a primary classification and secondary tags. For example, `[Net Revenue YTD]` can be a `KPI Projection` and also a `Presented Metric Candidate` because it appears in a card.

### 5.6 Candidate scoring

The score is an explainable recommendation, not an approval decision. A configurable baseline can be expressed as:

```text
KPI candidate score =
    presentation evidence
  + decision evidence
  + business metadata
  + reuse and audience evidence
  + governance evidence
  - helper evidence
  - derivative/projection evidence
  - coverage uncertainty
```

Recommended feature groups are:

#### Presentation evidence

- Number of distinct visible visuals.
- Number of distinct reports and pages.
- Visual role: primary value versus tooltip or formatting.
- Visual type: card/KPI/gauge/scorecard versus general chart/table.
- Whether the page is visible and the report is published.
- Whether the report is consumed and current.

#### Decision evidence

- Explicit target, threshold, status, desired direction, or alert.
- Placement in an executive summary or monitored objective.
- Use in a recurring scorecard, performance review, or operational control.
- A linked business objective, risk, service-level agreement, or policy.

#### Business metadata

- Description quality.
- Named owner and steward.
- Business term or ontology link.
- Unit, grain, time basis, inclusion/exclusion metadata.
- Consistent naming and display folder.

#### Reuse and audience evidence

- Cross-report and cross-workspace reuse.
- Multiple stakeholder groups.
- Containing semantic-model endorsement.
- Report/page consumption.

#### Helper and derivative signals

- Returns text, Boolean, icon, or color values.
- Uses functions and patterns typical of selectors, titles, formatting, or status labels.
- Appears only in secondary roles.
- Is referenced by many measures but never presented directly.
- Name and expression indicate MTD, YTD, prior-year, rolling, variance, or percentage-change behavior.

Every recommendation must show a human-readable reason, such as:

> “Classified as KPI Projection with 91% confidence: displayed in four cards, depends on Base Revenue, contains a year-to-date transformation, and has no independent business definition.”

### 5.7 Classification rules for common cases

| Case | Recommended result |
|---|---|
| `[Revenue]` shown in an executive card and six reports | KPI candidate; request business definition and owner |
| `[Revenue YTD]` shown in a card and defined as YTD of `[Revenue]` | KPI projection of Revenue, not a separate KPI concept |
| `[Revenue Color]` used for card conditional formatting | Presentation helper linked to Revenue |
| `[Selected KPI]` implemented with `SWITCH` and field parameters | Technical control or selector; inspect returned measures separately |
| `[Gross Profit]` used only by `[Gross Margin %]` | Component measure; may also be a standalone metric if separately presented elsewhere |
| `[Customer Count]` shown in a detailed operations table | Presented metric candidate; not automatically a KPI |
| `[Retention Rate]` not in any scanned visual but manually declared by an owner | KPI candidate with manual provenance and coverage warning |
| Measure appears only on a hidden development page | Low-confidence usage; exclude from default KPI candidate queue |
| Visual calculation computes running sum on a visual | Observed visual-local metric; catalog as a local implementation artifact and recommend migration only if reusable/governed |

### 5.8 Human review and override

A steward can:

- accept or reject a classification;
- nominate a measure as a KPI candidate;
- mark a measure as helper, projection, component, or technical;
- link a projection to its base KPI;
- link a target to its KPI;
- record known external consumption;
- exclude development or test reports;
- merge candidate measures into a KPI family;
- request business clarification.

The original automated result remains in the audit history. Manual decisions are first-class graph edges with actor, reason, timestamp, and applicable scope.

### 5.9 Coverage and confidence

MetricGraph must display at least four coverage measures:

1. **Semantic-model coverage:** models successfully inventoried versus in scope.
2. **Report-definition coverage:** reports whose visual bindings were successfully inspected.
3. **External-consumer coverage:** Excel, paginated, API, embedded, and agent usage coverage.
4. **Dependency coverage:** measures whose expressions and dependencies were successfully parsed.

A measure can be labeled “not presented in covered reports,” but not “not used anywhere” unless coverage satisfies a configured threshold.

---

## 6. KPI family and variation model

### 6.1 Why a stronger model is required

Without explicit distinctions, the catalog will reproduce the same duplication it is intended to solve. For example, the following could mistakenly become six KPIs:

- Revenue;
- Revenue MTD;
- Revenue YTD;
- Revenue Ontario;
- Revenue Retail Division;
- Revenue under the 2025 accounting policy.

MetricGraph instead treats them as a stable KPI concept with projections, slices, variants, and versions.

### 6.2 Stable KPI concept

The concept answers the enduring business question. Example:

> “How much recognized revenue did the organization earn?”

Its identity should survive formula refactoring, platform migration, report redesign, and policy changes.

### 6.3 Contract version

A contract version is an immutable, effective-dated definition of the KPI. It contains:

- business definition;
- numerator and denominator;
- grain and aggregation behavior;
- time field and period rules;
- inclusions and exclusions;
- unit, currency, rounding, and conversion policy;
- owner, steward, and approvers;
- valid-from and valid-to dates;
- replacement and supersession relationships;
- approved test cases and known limitations.

**Use a new version when the business rule changes over time for the same scope.**

Example:

- Version A applies through December 31, 2025 and deducts rebates at settlement.
- Version B applies from January 1, 2026 and deducts rebates at shipment.

The historical dashboard can still evaluate the correct definition for each period, and MetricGraph can answer which definition applied at a past date.

### 6.4 Projection

A projection applies a reusable calculation perspective without changing the underlying business definition.

Recommended projection categories include:

- current period;
- MTD, QTD, YTD;
- rolling N days/months/quarters;
- prior period and prior year;
- variance and variance percentage;
- index or normalized value;
- target attainment;
- trend and moving average;
- currency or unit presentation when the conversion policy is unchanged.

A projection can be implemented by:

- a separate measure;
- a calculation-group item;
- a visual calculation;
- a query-time function;
- another platform-specific mechanism.

MetricGraph should prefer one governed projection definition mapped to many implementations. It should recognize calculation groups because they can reduce redundant MTD/YTD measures across a semantic model.

### 6.5 Context slice

A slice applies ordinary filter context to the same KPI definition. Examples include:

- Revenue for Ontario;
- Revenue for Product A;
- On-time delivery for customer segment X;
- Margin for a particular sales channel.

A slice should not be registered as a new variant merely because a report page or slicer selects a dimension value.

A dimension becomes part of a variant only when the rule changes. For example:

- Product A excludes warranty replacements, while other products include them.
- Region X uses a statutory revenue-recognition policy that differs from the enterprise rule.

### 6.6 Governed variant

A variant is a legitimate concurrent alternative definition for a defined scope. Each variant must state:

- parent KPI concept;
- variant type;
- scope predicate;
- business justification;
- changed clauses relative to the base contract;
- owner and approver;
- precedence;
- valid period;
- whether consolidation to the base KPI is permitted;
- implementation bindings and validation rules.

Recommended variant types are:

| Variant type | When to use | Example |
|---|---|---|
| Organizational | Different business units legitimately use different rules | Service division margin versus retail margin |
| Geographic | Legal, fiscal, or operational rules differ by location | Region-specific tax-inclusive revenue |
| Product or service | Product economics require different inclusion/exclusion logic | Subscription churn versus transactional customer churn |
| Customer or contract | Contractual definition differs for a customer class | SLA uptime excluding client-controlled outages |
| Regulatory or statutory | External regulation mandates a distinct calculation | Regulatory capital ratio versus management ratio |
| Channel or process | Operational channel changes the rule | Digital fulfillment time versus store pickup time |
| Fiscal calendar | Concurrent business units use different fiscal calendars | Corporate calendar versus acquired subsidiary calendar |
| Exception override | A narrowly defined exceptional case | Temporary exclusion during a system migration |

### 6.7 Stakeholder differences

A different stakeholder does not automatically create a variant.

- If Finance and Sales use the same formula but different labels, use aliases and audience metadata.
- If they use different formulas because they answer different questions, create separate KPI concepts.
- If they intentionally answer the same question with different scoped rules, create governed variants.

The reconciliation workbench should force the reviewer to state which case applies.

### 6.8 Exceptional and case-by-case variants

An exception override has stricter controls than a normal variant:

- mandatory reason and approving authority;
- narrow scope predicate;
- start and expiry dates;
- explicit precedence;
- linked incident, policy, contract, or change request;
- no automatic renewal;
- notification before expiry;
- usage monitoring after expiry;
- automatic conflict if an expired override remains in production.

Exceptions should not be used to hide unresolved disagreements. A high number of exceptions is a KPI-health signal.

### 6.9 Variant-resolution algorithm

Given a request context such as date, department, region, product, and scenario, the resolver performs these steps:

1. Select the KPI concept.
2. Find contract versions valid for the requested date.
3. Find variants whose scope predicates match the context.
4. Exclude sandbox scenarios unless explicitly requested.
5. Apply configured precedence and specificity rules.
6. Detect equal-precedence overlaps or missing definitions.
7. Return the selected contract, implementation choices, and an explanation path.

A recommended default precedence is:

```text
Explicit approved exception
  > regulatory or contractual variant
  > organizational variant
  > geographic/product/channel variant
  > base contract
```

The organization can configure this order. MetricGraph must fail closed when two active definitions have equal precedence for the same scope and period. It should not guess.

### 6.10 Variant integrity rules

The product should enforce the following constraints:

- A KPI concept must have one stable identity.
- An approved contract version is immutable.
- Two base versions cannot overlap for the same scope.
- Two variants with equal precedence cannot overlap unless explicitly declared compatible.
- A slice cannot change the formula.
- A projection cannot silently change inclusion/exclusion rules.
- An exception must expire.
- Every active variant must have an owner.
- Every implementation binding identifies the contract or variant it implements.
- A report can display several variants, but the variant context must be discoverable and explainable.

---

## 7. Sandbox for temporary, simulation, and A/B metrics

### 7.1 Product principle

Experimentation is necessary. The trusted catalog should not suppress it, but experimentation must not contaminate the definition of truth.

MetricGraph therefore provides a **Scenario and Experiment Sandbox** as a separate trust zone.

![Sandbox lifecycle](../assets/sandbox-lifecycle.svg)

### 7.2 Sandbox artifact types

| Type | Example |
|---|---|
| Temporary operational metric | A short-term metric for a migration or incident |
| Simulation metric | A proposed churn formula evaluated against historical data |
| A/B definition test | Compare two denominator rules and their effect on decisions |
| What-if scenario | Revenue under a proposed rebate policy |
| Prototype projection | Rolling 13-week metric before standardization |
| Research metric | Exploratory relationship with no production commitment |

The UI should usually call these **experimental metrics** rather than certified KPIs.

### 7.3 Required sandbox metadata

Every sandbox metric requires:

- owner;
- purpose and hypothesis;
- source KPI or “new concept” declaration;
- experiment type;
- audience and permitted consumers;
- formula or implementation binding;
- data-access classification;
- start date and expiry date;
- success or promotion criteria;
- disposal policy;
- link to reports, notebooks, semantic models, or test artifacts;
- warning that it is not approved for official reporting.

Recommended default TTL is configurable, such as 30, 60, or 90 days. A sandbox item without an owner or expiry cannot become active.

### 7.4 Trust and visibility controls

Sandbox metrics must:

- carry a permanent Experimental badge;
- be excluded from the default canonical KPI search;
- be excluded from governed data-agent grounding unless explicitly enabled;
- not inherit endorsement from a certified semantic model;
- not satisfy compliance or official-reporting requirements;
- be isolated by role and, when appropriate, workspace or semantic model;
- show an expiry warning in any MetricGraph deep link;
- retain provenance even after the implementation is disposed.

### 7.5 Promotion workflow

A useful experiment is not directly “certified.” It follows the standard path:

```text
Sandbox metric
  -> Promotion proposal
  -> Draft KPI or draft variant
  -> Reconciliation and business review
  -> Technical validation
  -> Approval
  -> Canonical contract version or governed variant
```

The graph retains `PROMOTED_TO` and `DERIVED_FROM` edges so future reviewers can understand the experiment that produced the approved definition.

### 7.6 Expiry behavior

At expiry, the product should:

1. notify the owner and consumers;
2. check whether the metric is still used in visuals, agents, or other consumers;
3. freeze new bindings or use unless extended;
4. require one of three outcomes: promote, archive, or dispose;
5. flag continued production use as a governance issue;
6. retain minimal audit metadata according to policy.

### 7.7 A/B comparison experience

For A/B definition tests, the UI should show:

- Formula A and Formula B.
- Changed clauses.
- Result differences by period and dimension.
- Affected reports and decisions.
- Statistical or practical significance where appropriate.
- Business comments and selected outcome.
- Whether either definition conflicts with an approved KPI.

SemPy notebooks or another evaluation engine can perform controlled comparisons. MetricGraph stores the test definition and evidence, not unrestricted copies of business-row data.

---

## 8. What “Graph” means in MetricGraph

### 8.1 Graph-first, not graph-themed

The project name is justified only if relationships are a first-class computational model rather than a decorative lineage diagram.

CodeGraph and codebase-memory tools index files, symbols, call edges, and dependencies so an agent or developer can answer structural questions and estimate the blast radius of a code change. MetricGraph applies the same idea to the metric estate:

| Code intelligence graph | MetricGraph equivalent |
|---|---|
| File, module, class, function | Semantic model, table, measure, KPI contract, visual |
| Calls or imports | Depends on, implements, displays, filters, projects |
| Symbol definition | Canonical KPI definition |
| Call path | KPI-to-measure-to-visual explanation path |
| Change blast radius | KPI or measure impact analysis |
| Duplicate code cluster | Duplicate or conflicting metric family |
| Central function | High-impact KPI or helper measure |
| Repository memory for an agent | Governed KPI context for users and AI agents |

MetricGraph’s graph connects business meaning, technical implementation, governance, time, and consumption.

### 8.2 Four connected graph layers

![MetricGraph knowledge graph layers](../assets/metricgraph-knowledge-graph.svg)

#### Business and governance graph

Contains KPI concepts, contract versions, variants, scopes, owners, approvals, objectives, policies, business terms, and experiments.

#### Calculation and implementation graph

Contains observed measures, calculation items, expressions, columns, tables, semantic models, implementation bindings, and technical validation evidence.

#### Consumption and usage graph

Contains reports, pages, visuals, visual roles, Excel consumers, paginated reports, data agents, APIs, and usage observations.

#### Temporal and provenance graph

Every node and edge carries provenance, confidence, observed time, and when relevant, valid-from and valid-to time. This makes the graph evidence-backed rather than speculative.

### 8.3 Core node types

| Node | Purpose |
|---|---|
| `KPIConcept` | Stable business identity |
| `KPIContractVersion` | Immutable effective-dated definition |
| `KPIVariant` | Concurrent legitimate scoped definition |
| `KPIProjection` | Reusable transformation such as YTD or variance |
| `Scope` | Department, region, product, contract, regulatory, or other applicability context |
| `ObservedMeasure` | Technical measure discovered from a platform |
| `ExpressionSnapshot` | Immutable normalized formula snapshot |
| `CalculationItem` | Calculation-group or equivalent transformation |
| `SemanticModel` | Technical model containing measures and relationships |
| `Report`, `Page`, `Visual` | Consumption hierarchy |
| `UsageObservation` | Evidence that a consumer references an object in a specific role |
| `Owner`, `Approval`, `Policy` | Governance actors and decisions |
| `SandboxExperiment` | Temporary metric or scenario |
| `ValidationEvidence` | Test result, reconciliation, benchmark, or review record |

### 8.4 Core edge types

| Edge | Meaning |
|---|---|
| `HAS_VERSION` | KPI concept has a contract version |
| `VARIANT_OF` | Scoped definition belongs to a KPI concept |
| `PROJECTS` | Projection transforms a KPI result |
| `IMPLEMENTS` | Observed measure implements a contract version or variant |
| `DEPENDS_ON` | Measure, calculation, or KPI depends on another object |
| `DISPLAYS` | Visual presents a measure in a normalized role |
| `BINDS_TO` | Report binds to a semantic model |
| `SCOPED_TO` | Definition applies to a scope |
| `VALID_DURING` | Definition or exception applies during a period |
| `OWNED_BY`, `APPROVED_BY` | Governance relationship |
| `ALIAS_OF` | Alternative business label |
| `CANDIDATE_SAME_AS` | Reconciliation engine suspects equivalence |
| `CONFLICTS_WITH` | Definitions or implementations are materially inconsistent |
| `SUPERSEDES` | New approved version replaces an earlier one |
| `DERIVED_FROM` | Metric, variant, or experiment originated from another object |
| `PROMOTED_TO` | Sandbox artifact became a governed draft or contract |
| `VALIDATED_BY` | Implementation is supported by evidence |

Each inferred edge stores confidence and evidence. Manually approved edges are distinguishable from parser-observed and AI-suggested edges.

### 8.5 Graph algorithms used by the product

#### 1. Reachability and blast radius

Traverse reverse dependency and usage edges to answer:

- Which measures, visuals, reports, agents, and owners can be affected by this change?
- Which implementation of this KPI has the largest downstream footprint?
- Is a deprecated measure still reachable from a production consumer?

#### 2. Shortest explanation path

Return a concise path such as:

```text
Net Revenue contract
  -> implemented by Finance Model.[Net Revenue]
  -> displayed in Executive Report / Summary / Revenue Card
  -> owned by Corporate Finance
```

This makes the catalog explainable to both business and technical users.

#### 3. Connected components and candidate families

Build a similarity graph between observed measures using:

- normalized name similarity;
- formula or abstract-syntax similarity;
- dependency-neighborhood overlap;
- visual-context similarity;
- scope, grain, unit, and time-basis similarity;
- shared targets or business terms.

Connected components or community-detection algorithms propose KPI families for review. The algorithm proposes; humans decide.

#### 4. Centrality and criticality

Weighted degree, PageRank-like measures, or betweenness can identify:

- measures used by many important reports;
- central helper measures whose change has broad impact;
- KPIs with the widest executive or departmental reach;
- risky single points of semantic dependency.

The score should weight endorsement, environment, usage recency, and audience rather than treating every visual equally.

#### 5. Topological ordering

The measure-dependency graph can produce a safe remediation or validation order. Base and component measures are addressed before downstream KPIs and visuals.

#### 6. Cycle and integrity detection

Strongly connected components and constraint checks identify invalid cycles, contradictory variant relationships, or recursive definition problems.

#### 7. Temporal resolution

Effective-dated nodes and edges allow the resolver to answer:

- Which KPI definition was valid for a given date?
- Which variant applied to this business context?
- When did the organization learn or approve the change?

The mature model should support both **valid time** and **system time** so historical governance decisions remain auditable.

#### 8. Graph-based retrieval for AI

An agent can request a bounded subgraph rather than ingesting an entire catalog. For example:

- the approved definition;
- the active variant for the user’s context;
- the certified implementation;
- the reports that demonstrate intended use;
- the shortest explanation path;
- known limitations and conflicts.

This is analogous to codebase-memory systems providing relevant symbols and call paths rather than reading an entire repository.

### 8.6 Graph-based classification features

The graph directly improves measure classification.

| Graph feature | Interpretation |
|---|---|
| Primary visual in-degree | Strong presented-metric evidence |
| Secondary-only visual in-degree | Supporting or helper evidence |
| Reverse dependency reach | Measures and visuals that rely on the object |
| Dependency depth | Base/component versus final outcome measure |
| Reuse across reports/models | Business importance and standardization opportunity |
| Neighborhood similarity | Candidate duplicate or variant family |
| Centrality | Change risk and remediation priority |
| Connection to target/objective/owner | KPI-oriented governance evidence |
| Sandbox-only neighborhood | Experimental rather than canonical status |

### 8.7 Transactional store and graph projection

MetricGraph should be **graph-first in its domain model but not graph-database-only in its persistence design**.

#### System of record

Fabric SQL Database in the Fabric profile, or PostgreSQL in the portable profile, stores:

- KPI contracts and immutable versions;
- approvals and workflow state;
- users, roles, and comments;
- connector configuration;
- audit records;
- outbox events;
- normalized inventory records.

This supports transactional integrity, row-level access, migrations, and ordinary application queries.

#### Graph projection

A graph projector converts authoritative records and connector evidence into nodes and edges. In the Fabric enterprise profile, the preferred graph runtime is Fabric Graph. The projection is reproducible and can be rebuilt if its schema or implementation changes.

The open-source core exposes a `GraphProvider` interface so alternative implementations can use a portable graph database, relational edge tables, or an in-memory graph for small deployments.

#### Consistency pattern

1. The application commits a registry or workflow transaction.
2. The same transaction writes an outbox event.
3. A projector consumes the event and updates the graph projection.
4. The projection records the source transaction and checkpoint.
5. UI queries show graph freshness and fall back to the system of record where needed.

This avoids dual-write corruption.

### 8.8 Fabric Graph role

Fabric Graph is well suited to the enterprise profile because relationship-heavy questions, multi-hop traversals, and GQL queries are native use cases. MetricGraph should still treat it as a replaceable capability:

- the canonical KPI identity and approval history do not depend on a graph-vendor identifier;
- graph data can be regenerated from source-of-record tables and observations;
- graph-schema evolution is managed by projection versions;
- a capability registry detects availability, permissions, and supported operations;
- the product can fall back to relational traversal or notebook-based analysis.

### 8.9 Graph API and MCP surface

The API should expose graph use cases rather than raw storage details.

Recommended read operations:

```text
get_kpi_family
explain_kpi_to_visual_path
get_measure_role_classification
find_candidate_duplicates
resolve_kpi_for_context
get_change_blast_radius
get_dependency_subgraph
get_sandbox_experiments
get_graph_coverage
```

A future MetricGraph MCP server can expose the same read-oriented operations to agents. Approval, certification, deletion, or production write-back should not be available through an unrestricted MCP call.

---

## 9. User experience

### 9.1 Measure classification inbox

The inbox prioritizes ambiguous and high-impact measures rather than listing every object equally.

Each row shows:

- measure name and source;
- recommended class and confidence;
- why it was classified;
- direct visual usage count;
- primary versus secondary role breakdown;
- downstream dependency count;
- sample report/page/visual;
- model and report endorsement;
- usage and scan freshness;
- candidate duplicate family;
- owner or missing-owner warning.

Actions include:

- Accept classification.
- Mark as KPI candidate.
- Link to existing KPI.
- Mark as projection, target, component, helper, or technical control.
- Exclude report/page as development content.
- Request business review.
- Open technical dependency tree in Measure Killer or another specialist tool.
- Open implementation in Fabric or Tabular Editor.

### 9.2 Visual evidence panel

The reviewer should see not only the DAX formula but also the context:

```text
Report: Executive Performance
Page: Corporate Summary
Visual: Revenue Card
Role: Primary value
Title: Net Revenue
Visible: Yes
Report environment: Production
Containing model: Certified
Last page view: Recent
```

This evidence helps distinguish a KPI from a helper measure more effectively than formula analysis alone.

### 9.3 KPI family page

The family page organizes:

- stable KPI identity;
- current contract and historical versions;
- variants by scope;
- projections such as YTD or prior year;
- targets and thresholds;
- implementation bindings;
- report and agent usage;
- owners, approvals, and glossary/ontology links;
- health and conflicts;
- sandbox experiments derived from the KPI.

### 9.4 Variant decision wizard

The wizard asks:

1. Does this measure answer the same business question?
2. Is the difference only a filter or dimension selection?
3. Is the difference only MTD/YTD/rolling/comparison logic?
4. Did the approved business rule change over time?
5. Does a concurrent scope require a different rule?
6. Is the calculation temporary or hypothetical?
7. Is it an exception with an expiry?

The answers recommend one of:

- alias;
- slice;
- projection;
- new contract version;
- governed variant;
- new KPI concept;
- sandbox scenario;
- exception override.

### 9.5 Context resolver

A user can enter or inherit context:

```text
Date: 2026-08-03
Department: Service Operations
Region: Canada
Product: Subscription
Scenario: Actual
```

MetricGraph returns the selected KPI contract, variant, projection, preferred implementation, and explanation. Any ambiguity is shown as a blocking conflict rather than silently resolved.

### 9.6 Sandbox workspace

The sandbox UI includes:

- active experiments;
- expiry countdown;
- A/B comparison results;
- reports and consumers using each experiment;
- promotion criteria;
- owner and audience;
- promote/archive/dispose actions;
- expired-but-still-used warnings.

### 9.7 Graph explorer

The graph explorer is task-oriented, not an unrestricted “hairball” visualization.

Preset views include:

- KPI family.
- Implementation lineage.
- Change blast radius.
- Visual usage.
- Duplicate cluster.
- Variant and scope map.
- Sandbox-to-promotion history.
- Owner and approval path.

Users can expand one or two hops, filter edge types, view provenance, and use the keyboard node finder to inspect any rendered entity without spatial navigation.

Graph coordinates orbit in 3D while hover tooltips and the selected-item inspector remain screen-facing and horizontally readable. Drag-to-orbit must not trigger a node selection when the pointer is released. The detailed behavior and accessibility contract are defined in the UI/UX specification.

---

## 10. Fabric and Power BI integration design

### 10.1 Workspace-defined scope and seamless onboarding

The enterprise onboarding contract is deliberately simple:

> A user supplies a list of Fabric workspace names. MetricGraph resolves the names, confirms access and capability, stores the corresponding workspace IDs as the durable root scope, and asynchronously inventories every accessible semantic model, report, and measure in that scope.

The user experience is name-first, but the integration is ID-based. MetricGraph must:

1. accept line-separated workspace names or workspace-picker selections;
2. resolve each name against the accessible Fabric workspace directory;
3. detect duplicates and require explicit disambiguation;
4. store stable workspace IDs, not names, as scope membership;
5. inventory all semantic models and reports in each resolved workspace;
6. retrieve all available semantic-model measures, DAX expressions, ownership, endorsement, and lineage metadata;
7. enrich report/page/visual usage through the best approved report-definition provider;
8. normalize the observations into the measure, dependency, and consumption graph;
9. classify candidate KPIs while preserving every technical measure in the inventory;
10. expose partial coverage, access failures, unsupported formats, and external-workspace dependencies rather than silently omitting them.

The initial implementation uses a tiered scan:

- **Tier 1 — broad read-only inventory:** Power BI Admin Scanner APIs for selected workspace IDs, plus Fabric item-list APIs as a scope and reconciliation check.
- **Tier 2 — visual-usage enrichment:** approved Git/PBIR artifacts, Measure Killer integration/export, Fabric report public definition access where separately permitted, or a future read-only Microsoft visual-metadata API.

This distinction is required because broad semantic-model scanning and visual-level report parsing have different permission and coverage characteristics. Missing Tier 2 evidence lowers classification confidence; it does not prove that a measure is not a KPI.

The governed scope remains strict by default. A report in scope that consumes an external semantic model, or an external report that consumes an in-scope model, creates an external-boundary observation. MetricGraph may read the one directly referenced semantic model as bounded external evidence when permission exists, but it does not scan unrelated items or add the hosting workspace to the governed scope. MetricGraph offers an explicit **Add dependency workspace** action for comprehensive governance and never expands root-scope membership automatically.

The complete connector contract, permission model, scan layers, incremental strategy, and acceptance criteria are defined in [`../integrations/fabric-workspace-scope-and-scan-design.md`](../integrations/fabric-workspace-scope-and-scan-design.md) and [`../architecture/ADR-002-tiered-fabric-workspace-scanning.md`](../architecture/ADR-002-tiered-fabric-workspace-scanning.md).

### 10.2 Ingestion flow

```text
Fabric scanner and catalog metadata
              +
Power BI report definitions (PBIR/PBIR-Legacy)
              +
TMDL / TOM / XMLA / dependency metadata
              +
Optional Measure Killer usage graph
              |
              v
Normalized observed-measure and usage inventory
              |
              v
Graph builder and classification engine
              |
              v
Review, reconciliation, KPI registry, variants, sandbox
              |
              v
Fabric Graph projection + web application experiences
```

### 10.3 Power BI report-definition parsing

PBIR organizes pages and visuals into documented JSON files. Visual bindings identify columns, measures, and role assignments. MetricGraph’s parser should:

- preserve the original definition snapshot;
- normalize visual types and roles;
- identify page and visual visibility;
- capture report, page, visual, field, and filter relationships;
- distinguish measure fields from columns and aggregations;
- parse visual-local calculations where possible;
- record unsupported custom-visual structures as coverage gaps;
- version its parsing schema and contract tests.

The Fabric Get Report Definition API can retrieve a report definition, but permissions and sensitivity-label limitations must be part of deployment planning. Source-control PBIP/PBIR artifacts can provide an alternative path.

### 10.4 Measure dependency extraction

The connector should combine:

- `DISCOVER_CALC_DEPENDENCY` where available;
- TMDL/TOM expressions and lineage tags;
- a DAX parser and normalized abstract syntax tree;
- calculation-group and field-parameter metadata;
- specialist-tool dependency exports.

Dependency provenance matters. A parser-derived edge and a manually approved business dependency are different facts.

### 10.5 Calculation groups

MetricGraph should recognize calculation groups and calculation items as projections. This allows the product to understand that one base measure can produce Current, MTD, QTD, YTD, prior-year, and variance outputs without requiring separate model measures.

The product does not automatically rewrite models. It can recommend consolidation and hand off implementation work to Tabular Editor, TMDL/PBIP, or the organization’s existing development process.

### 10.6 SemPy validation

Fabric notebooks and SemPy can evaluate measures and compare implementations under controlled test scenarios. MetricGraph stores:

- test definition;
- selected semantic model and measure;
- context and filters;
- expected and actual values;
- tolerance;
- result;
- runtime metadata;
- evidence link.

SemPy belongs to the planned semantic-query trust plane, not the broad metadata scanner. The Semantic Link Python SDK is the preferred forward path; new core behavior should not depend on the Semantic Link Spark native connector that entered deprecation mode in October 2025. Query results remain short-lived and outside the KPI registry; MetricGraph persists only the validation definition, result summary/hash, runtime identity, and evidence reference.

Interactive user-visible DAX should normally run through a delegated-user query gateway. `INFO.VIEW.MEASURES()` requires a separately authorized XMLA/SemPy metadata path because the ordinary Power BI Execute Queries REST API does not support INFO functions. Full metadata coverage and normal DAX-query availability are therefore separate capabilities.

### 10.7 Fabric endorsement

Fabric endorsement remains item-level trust. MetricGraph shows it as one signal and does not convert it into KPI approval.

A KPI detail can display:

```text
Canonical KPI: Approved
Contract version: Active
Implementation conformance: Exact
Technical validation: Passed
Containing semantic model: Certified
Report: Promoted
Graph coverage: 94%
```

### 10.8 Fabric Ontology and AI consumers

Ontology links can associate KPIs with business entities and relationships. Approved definitions, aliases, limitations, and implementation references can ground Fabric data agents and other AI clients.

The governed contract remains authoritative. An ontology, semantic model, data agent, MCP server, or report is a consumer or representation of that contract, not the approval system itself.

---

## 11. Security and governance controls

### 11.1 Metadata-only default

MetricGraph stores metadata, formulas, identifiers, relationships, decisions, and validation evidence. It should not ingest unrestricted business-row data into the registry.

The planned simulation experience can return bounded business-data results through a short-lived, tenant/user-bound result lease. Those results do not become registry or graph records and are not sent to an AI provider unless an approved data-class policy explicitly allows it.

### 11.2 Role separation

Recommended roles are:

- viewer;
- data steward;
- business owner;
- technical reviewer;
- approver/certifier;
- sandbox contributor;
- platform administrator;
- connector service identity.

The ability to access a Fabric item does not automatically grant KPI approval rights.

### 11.3 Provenance

Every automated fact should identify:

- source connector;
- source object and stable identifier;
- scan timestamp;
- parser/schema version;
- confidence;
- tenant/workspace scope;
- coverage limitations.

### 11.4 Human authority

AI and deterministic rules can:

- classify;
- cluster;
- explain differences;
- recommend variants;
- propose impact paths;
- generate draft documentation and tests.

They cannot autonomously:

- approve a KPI;
- merge conflicting business definitions;
- certify a Fabric item;
- delete a production measure;
- resolve an equal-precedence variant conflict;
- publish an experimental metric as trusted.

---

## 12. Product components and runtime responsibilities

| Component | Responsibility |
|---|---|
| MetricGraph web application | Catalog, review, variants, approvals, sandbox, health, graph exploration |
| Registry service | Transactional KPI, workflow, identity, audit, and configuration APIs |
| Fabric scope and scan orchestrator | Workspace-name resolution, stable scope IDs, capability preflight, batching, durable scan jobs, incremental watermarks, and coverage reporting |
| Connector workers | Fabric/Power BI discovery, report-definition retrieval, TMDL/TOM/XMLA, optional specialist-tool imports |
| Classification engine | Role normalization, feature extraction, candidate scoring, explanation |
| Reconciliation engine | Formula/name/dependency/context similarity and candidate family generation |
| Variant resolver | Effective date, scope, precedence, and conflict resolution |
| Graph projector | Builds reproducible nodes and edges from authoritative records and observations |
| Graph query service | Impact, paths, clusters, centrality, and bounded subgraphs |
| Validation workers | SemPy/notebook test execution and evidence publication |
| Notification and expiry worker | Review tasks, variant expiry, sandbox TTL, drift and stale-scan alerts |
| Semantic query gateway (planned) | Delegated-user DAX, provider routing, limits, cancellation, typed ephemeral results, and audit |
| Agent context and artifact services (planned) | Bounded graph/model/report retrieval plus documentation, Skill, and MCP generation |
| Report publisher (optional, planned) | Separately authorized validation and publication of reviewed PBIR artifacts |

The Rayfin/Fabric App deployment remains the preferred internal pilot shell. The portable open-source edition can use a standard web runtime, PostgreSQL, and a pluggable graph provider.

---

## 13. Initial delivery scope

### Phase A - Usage graph and classification foundation

Deliver:

- multiline Fabric workspace-name onboarding;
- stable workspace-ID resolution and versioned scan scope;
- capability and permission preflight;
- asynchronous full and incremental scan orchestration;
- semantic-model measure inventory;
- report/page/visual inventory;
- role-aware visual usage extraction;
- dependency graph;
- optional Measure Killer import adapter;
- classification funnel and explanations;
- coverage dashboard with semantic, expression, report, visual, and cross-workspace dimensions;
- external dependency stubs and scope-extension suggestions;
- manual classification overrides.

Success question:

> Can the product reduce thousands of measures to a credible, explainable review queue without losing the technical dependency context?

### Phase B - KPI family, projections, and variants

Deliver:

- canonical KPI concepts and contract versions;
- projection and target relationships;
- slice-versus-variant decision workflow;
- variant taxonomy and scope predicates;
- effective-date and precedence resolver;
- overlap and conflict controls;
- KPI family page.

Success question:

> Can reviewers represent legitimate differences without creating duplicate KPI identities or hiding conflicts?

### Phase C - Sandbox

Deliver:

- experimental metric registration;
- TTL and owner requirements;
- A/B comparison evidence;
- isolated search and permissions;
- promotion/archive/disposal workflow;
- expired-but-still-used detection.

Success question:

> Can teams experiment safely without polluting trusted reporting or losing valuable learning?

### Phase D - Graph projection and impact intelligence

Deliver:

- Fabric Graph projection in the enterprise profile;
- graph-provider abstraction in the core;
- blast-radius queries;
- shortest explanation paths;
- candidate duplicate clusters;
- criticality ranking;
- task-oriented graph explorer;
- read-only graph/MCP API.

Success question:

> Does the graph materially improve classification, reconciliation, impact analysis, and AI retrieval compared with flat catalog tables?

### Next increment - semantic execution and agent-ready artifacts

The follow-on increment is intentionally sequenced after the deterministic domain foundation:

1. delegated identity, capability probes, and bounded DAX query gateway;
2. mandatory `INFO.VIEW.MEASURES()` full-coverage probe plus reviewed dynamic INFO catalog;
3. SemPy validation and ephemeral result/visual plane;
4. approved Foundry/custom AI provider and bounded graph context;
5. user-selectable documentation, Skill, and read-oriented MCP artifacts;
6. natural-language-to-DAX Sandbox simulation;
7. optional PBIR artifact generation and separately gated test-workspace publication.

The complete milestones, acceptance gates, risks, and test matrix are in the [enterprise execution plan](../implementation/ENTERPRISE_CONNECTIVITY_AGENTIC_EXECUTION_PLAN.md).

---

## 14. Pilot acceptance criteria

The exact numeric targets should be agreed with the pilot domain. The following are recommended starting criteria.

### Discovery and classification

- At least 90% of in-scope production report definitions successfully inspected.
- At least 95% of direct measure references in supported built-in visuals correctly resolved in a manually validated sample.
- Every classification recommendation includes an explanation and source evidence.
- False KPI-candidate rate is low enough that stewards prefer the queue to a raw measure inventory.
- Nonvisual and helper measures remain available for lineage and impact analysis.

### Variant integrity

- Every approved definition is represented as a concept plus immutable contract version.
- MTD/YTD and ordinary dimension filtering do not create duplicate KPI concepts.
- No equal-precedence approved variants overlap without an explicit conflict.
- Every exception has an expiry and owner.

### Sandbox

- Every active experiment has an owner, purpose, and expiry.
- Sandbox metrics are excluded from the default trusted catalog and agent grounding.
- Expired metrics still used by production consumers are detected.
- Promotion preserves experiment history and evidence.

### Graph

- Every impact result states coverage and provenance.
- Blast-radius results can traverse from a KPI or measure to downstream visuals and reports.
- Explanation paths are understandable to business and technical users.
- Graph projection can be rebuilt from authoritative records.
- The application remains operable if the graph runtime is temporarily unavailable.

---

## 15. Risks and design guardrails

| Risk | Guardrail |
|---|---|
| Visual usage is treated as KPI truth | Use it only as presented-metric evidence; require business approval |
| KPI catalog becomes a measure dump | Separate technical inventory, candidate queues, trusted catalog, and sandbox |
| Variant explosion | Enforce slice/projection/version/variant decision rules and changed-logic requirement |
| Time logic confusion | Distinguish aggregation projection from effective-dated business-rule change |
| Sandbox contaminates official reporting | Separate trust zone, no inherited certification, TTL, permissions, and usage monitoring |
| Graph becomes a decorative hairball | Ship task-oriented queries and measurable algorithms before broad visualization |
| Graph store becomes the source of truth | Keep transactional registry authoritative and graph projection rebuildable |
| Incomplete report access produces false “unused” labels | Expose coverage and confidence; use “not detected in covered scope” language |
| Rebuilding Measure Killer | Prefer an adapter where commercial output is available; build only required fallback extraction |
| Microsoft changes formats and APIs | Capability registry, schema-versioned parsers, contract tests, feature flags, and replaceable adapters |
| AI merges definitions incorrectly | Human authority for approval, conflict resolution, publication, and deletion |

---

## 16. Open implementation decisions

These decisions should be resolved by prototypes rather than assumptions:

1. Whether Measure Killer’s available exports or automation outputs provide enough stable detail for the primary usage-graph adapter.
2. Which report-definition retrieval path provides acceptable tenant coverage and permissions: service API, Fabric Git, PBIP/PBIR source control, or a combination.
3. Whether the first classification engine should use deterministic scoring only or add a model-assisted explanation layer after a labeled pilot dataset exists.
4. Which open-source graph provider should accompany the Fabric Graph implementation.
5. Whether visual-local calculations can be parsed reliably enough for the first release or should initially appear as coverage warnings.
6. How report/page consumption should affect candidate and criticality scores without disadvantaging newly launched or low-frequency regulatory reports.
7. Which variant-scope predicate language is portable, auditable, and safe for business users.
8. What maximum sandbox TTL and retention periods comply with company policy.

---

## Appendix A - Example KPI family

```yaml
kpi_concept:
  id: kpi_net_revenue
  name: Net Revenue
  business_question: How much recognized revenue did the organization earn?

contract_versions:
  - id: net_revenue_contract_2025
    valid_from: 2025-01-01
    valid_to: 2025-12-31
    definition: Revenue less returns, discounts, and rebates settled in period.
    status: superseded

  - id: net_revenue_contract_2026
    valid_from: 2026-01-01
    valid_to: null
    definition: Revenue less returns, discounts, and rebates recognized at shipment.
    status: active

projections:
  - type: current_period
  - type: month_to_date
  - type: year_to_date
  - type: prior_year
  - type: year_over_year_percent

variants:
  - id: net_revenue_regulated_region
    type: regulatory
    scope:
      region: Regulated Region A
    changed_clauses:
      - exclusion_policy
    precedence: 80
    valid_from: 2026-01-01
    owner: Regional Finance

implementation_bindings:
  - contract_id: net_revenue_contract_2026
    platform: power_bi
    semantic_model: Corporate Finance
    measure: Net Revenue
    conformance: exact

  - contract_id: net_revenue_contract_2026
    projection: year_to_date
    platform: power_bi
    semantic_model: Corporate Finance
    calculation_group_item: YTD
    conformance: exact
```

---

## Appendix B - Example measure-classification explanation

```json
{
  "measure": "Corporate Finance.[Net Revenue YTD]",
  "primaryClassification": "KPI_PROJECTION",
  "secondaryTags": ["PRESENTED_METRIC_CANDIDATE"],
  "confidence": 0.93,
  "baseKpiCandidate": "Net Revenue",
  "evidence": {
    "primaryVisualUsages": 4,
    "reports": 2,
    "visualTypes": ["cardVisual", "pivotTable"],
    "dependencyPath": ["Net Revenue YTD", "Net Revenue"],
    "formulaSignals": ["DATESYTD"],
    "businessDescriptionPresent": false,
    "containingModelEndorsement": "Certified"
  },
  "explanation": "Displayed directly, but formula and dependency evidence show a year-to-date projection of Net Revenue rather than an independent KPI definition.",
  "recommendedAction": "Link as YTD projection of the canonical Net Revenue KPI."
}
```

---

## Appendix C - References

The following sources informed the implementation assumptions. Product adapters must continue to validate current documentation and tenant behavior.

1. Microsoft Learn, **Metadata scanning overview**: <https://learn.microsoft.com/en-us/fabric/governance/metadata-scanning-overview>
2. Microsoft Learn, **Report definition - Fabric REST APIs**: <https://learn.microsoft.com/en-us/rest/api/fabric/articles/item-management/definitions/report-definition>
3. Microsoft Learn, **Items - Get Report Definition**: <https://learn.microsoft.com/en-us/rest/api/fabric/report/items/get-report-definition>
4. Microsoft Learn, **Power BI Desktop project report folder / PBIR**: <https://learn.microsoft.com/en-us/power-bi/developer/projects/projects-report>
5. Microsoft Learn, **Dynamic Management Views and DISCOVER_CALC_DEPENDENCY**: <https://learn.microsoft.com/en-us/analysis-services/instances/use-dynamic-management-views-dmvs-to-monitor-analysis-services>
6. Microsoft Learn, **INFO.VIEW.MEASURES**: <https://learn.microsoft.com/en-us/dax/info-view-measures-function-dax>
7. Microsoft Learn, **Create calculation groups in Power BI**: <https://learn.microsoft.com/en-us/power-bi/transform-model/calculation-groups>
8. Microsoft Learn, **Visual calculations overview**: <https://learn.microsoft.com/en-us/power-bi/transform-model/desktop-visual-calculations-overview>
9. Microsoft Learn, **Graph in Microsoft Fabric overview**: <https://learn.microsoft.com/en-us/fabric/graph/overview>
10. Microsoft Learn, **How graph in Microsoft Fabric works**: <https://learn.microsoft.com/en-us/fabric/graph/how-graph-works>
11. Microsoft Learn, **GQL language guide for graph in Microsoft Fabric**: <https://learn.microsoft.com/en-us/fabric/graph/gql-language-guide>
12. Measure Killer, **How Measure Killer defines used and unused**: <https://measurekiller.com/docs/concepts/used-and-unused>
13. Measure Killer, **Dependency tree**: <https://measurekiller.com/docs/concepts/dependency-tree>
14. Measure Killer, **Docs and use cases**: <https://measurekiller.com/docs>
15. GitHub, **codebase-memory-mcp**: <https://github.com/DeusData/codebase-memory-mcp>
16. GitHub, **codegraph**: <https://github.com/colbymchenry/codegraph>
17. Microsoft Learn, **Execute Queries REST API**: <https://learn.microsoft.com/en-us/rest/api/power-bi/datasets/execute-queries>
18. Microsoft Learn, **Execute DAX Queries (Arrow)**: <https://learn.microsoft.com/en-us/power-bi/developer/execute-dax-queries-arrow/overview>
19. Microsoft Learn, **Remote Power BI MCP server**: <https://learn.microsoft.com/en-us/power-bi/developer/mcp/remote-mcp-server-get-started>
20. Microsoft Learn, **Power BI connectivity with Semantic Link**: <https://learn.microsoft.com/en-us/fabric/data-science/semantic-link-power-bi>
21. Microsoft Learn, **Foundry authentication and authorization**: <https://learn.microsoft.com/en-us/azure/foundry/concepts/authentication-authorization-foundry>
