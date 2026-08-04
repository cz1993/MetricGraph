# MetricGraph UI/UX Design Specification

## 1. Purpose

MetricGraph is a business-facing KPI discovery, reconciliation, governance, experimentation, and impact-intelligence application. Its interface must make a technically complex estate—semantic models, measures, dimensions, reports, variants, dependencies, and approvals—understandable to business owners without hiding the evidence that technical reviewers need.

This document defines the initial product experience, information architecture, visual language, interaction model, graph-exploration design, accessibility requirements, and implementation approach.

The associated interactive concept is available at:

- [`../prototypes/metricgraph-graph-explorer-prototype.html`](../prototypes/metricgraph-graph-explorer-prototype.html)
- [`../integrations/fabric-workspace-scope-and-scan-design.md`](../integrations/fabric-workspace-scope-and-scan-design.md) — workspace-name onboarding, access preflight, scan orchestration, and KPI-candidate ingestion.

![MetricGraph Graph Explorer concept](../assets/ui-ux/metricgraph-graph-explorer-concept.png)

The Fabric workspace-scope onboarding concept is shown below. It is part of the same standalone prototype and can be opened from the **Enterprise scope** control.

![MetricGraph Fabric workspace scope setup](../assets/ui-ux/metricgraph-fabric-workspace-scope-concept.png)

## 2. Product experience in one sentence

> MetricGraph should feel like a trustworthy business catalog and review workspace first, with a powerful relationship map available whenever a user needs to understand meaning, dependencies, usage, duplication, or change impact.

The graph is a signature capability. It is not the entire application and should not be the default landing experience for every user.

## 3. Reference assessment: codebase-memory-mcp

The graph UI in `DeusData/codebase-memory-mcp` is a useful reference because it demonstrates several interaction patterns that map well to MetricGraph:

- an immersive node-and-edge canvas;
- clear filtering by node and relationship type;
- click-to-focus behavior;
- camera movement to a selected neighborhood;
- dimming of unrelated nodes;
- labels, hover feedback, and a selected-node inspector;
- inbound and outbound relationship navigation;
- resizable support panels;
- density and rendering controls for large graphs.

The reference implementation uses React, Three.js, React Three Fiber, Orbit Controls, and post-processing effects. It is MIT licensed. MetricGraph may use the project as an architectural and interaction reference, and may use the same open-source libraries. MetricGraph should be designed and implemented independently rather than visually cloning the application or adopting code-oriented concepts that do not serve business users.

### 3.1 Adopt

MetricGraph should adopt the following principles:

1. **Spatial relationship exploration** — users can see clusters, dependencies, variants, and downstream usage rather than reading only flat tables.
2. **Focus plus context** — selecting a node keeps its immediate neighborhood clear while preserving a faint sense of the wider estate.
3. **Bidirectional navigation** — the inspector explains both what the selected item depends on and what depends on it.
4. **Progressive disclosure** — labels and detail increase as users select or zoom; the initial view is intentionally restrained.
5. **Stable controls around the canvas** — filters, view lenses, search, evidence coverage, and a detail panel make the graph usable rather than decorative.
6. **Performance-aware rendering** — graph size, label density, and visible relationships are bounded and adjustable.

### 3.2 Adapt

The following patterns need substantial adaptation for MetricGraph:

- Technical node labels become business concepts such as KPI, governed variant, projection, observed measure, dimension, report, visual, owner, and sandbox scenario.
- Generic graph filters become task-oriented **lenses** such as Business Map, Dependencies, Usage & Impact, Reconciliation, and Sandbox.
- A code-centric details panel becomes a plain-language KPI explanation with owner, status, definition, business scope, observed use, implementation health, and evidence provenance.
- Freeform whole-estate exploration becomes a bounded neighborhood centered on a KPI family, review case, report, or change request.
- The graph receives a synchronized list/table representation so users can inspect the same relationships without navigating a 3D space.
- Layouts are cached and deterministic enough to support recognition across sessions. Nodes should not randomly move every time the page opens.

### 3.3 Reject

MetricGraph should not inherit these patterns as defaults:

- a large, unfiltered graph as the home page;
- permanent auto-rotation;
- a dark-only experience;
- color as the only way to distinguish node or edge meaning;
- tiny persistent labels across thousands of nodes;
- mouse-only navigation;
- live force motion that causes a familiar graph to rearrange continuously;
- a single graph view that mixes business, implementation, usage, governance, and experiment relationships at once;
- unexplained edges whose provenance or confidence is unknown.

## 4. Experience principles

### 4.1 Business language before implementation language

The first layer answers:

- What does this KPI mean?
- Who owns it?
- Where is it valid?
- Is it approved?
- Where is it used?
- What will be affected if it changes?

DAX, model identifiers, formulas, scan evidence, and source-object details are available in a Technical tab, not forced on every user.

### 4.2 One screen, one primary question

Every screen should have a dominant user question:

| Screen | Primary question |
|---|---|
| Overview | Where does our KPI estate need attention? |
| KPI Catalog | What is the approved definition I should use? |
| Review Queue | What ambiguity or conflict must be resolved? |
| KPI Record | What does this KPI mean, and can I trust this implementation? |
| Graph Explorer | How is this KPI connected to definitions, implementations, context, and usage? |
| Change Impact | What is likely to move if this definition changes? |
| Sandbox | Which temporary metrics are active, expiring, or ready for promotion? |
| Governance Health | Are ownership, mapping, lineage, reuse, and lifecycle controls improving? |
| Connections | Which Fabric workspaces are in scope, what can MetricGraph inspect, and how complete is the latest scan? |

### 4.3 Evidence is visible

MetricGraph must not present inferred relationships as facts. Every nontrivial relationship can reveal:

- the evidence source;
- extraction method;
- first and last observed time;
- confidence or conformance status;
- whether it was scanned, inferred, or manually approved;
- known coverage limitations.

### 4.4 Guided exploration, not graph archaeology

The interface should lead users from a concrete task into the graph:

- “Explain this KPI”
- “Compare these measures”
- “Show downstream impact”
- “Why is this considered a variant?”
- “Where is this KPI displayed?”
- “Which dimensions are actually observed with this KPI?”

Users should not have to manually discover the correct graph traversal from a full estate.

### 4.5 Safe experimentation

Sandbox metrics are visually and behaviorally separated from trusted KPIs. Experimental status must remain obvious in the catalog, graph, reports, approval flow, and AI/MCP outputs.

## 5. Primary users and default experiences

### 5.1 Business consumer

Needs a trusted definition, owner, business context, approved variants, and links to relevant reports. The default experience is the KPI Catalog and KPI Record. Technical formula details are collapsed.

### 5.2 KPI owner or approver

Needs plain-language comparisons, scope decisions, change rationale, impact summaries, comments, and approval controls. The default experience is My Tasks and the Review Queue.

### 5.3 Data steward

Needs discovery coverage, candidate classification, duplicate groups, name collisions, variant handling, ownership gaps, and expiry management. The default experience is the Review Queue and Governance Health.

### 5.4 BI developer or technical reviewer

Needs DAX/TMDL details, measure dependencies, semantic model context, report usage, validation evidence, and generated change packages. The default experience is the Technical tab and Dependency/Impact lenses.

### 5.5 Platform administrator

Needs connector health, tenant/workspace scope, scan freshness, permissions, capability availability, and audit controls. The default experience is Connections and Settings.

## 6. Information architecture

The primary navigation is deliberately small:

```text
Workspace
├── Overview
├── KPI Catalog
├── Review Queue
├── Graph Explorer
├── Sandbox
└── Governance Health

Administration
├── Connections
└── Settings
```

Contextual pages appear from these entry points:

```text
KPI Record
├── Summary
├── Definition
├── Implementations
├── Variants & projections
├── Usage & impact
├── Validation
└── History

Review Case
├── Comparison
├── Evidence
├── Business discussion
├── Decision
└── Follow-up actions

Change Request
├── Proposed change
├── Context resolution
├── Impact
├── Validation plan
├── Approvals
└── Deployment evidence
```

## 7. Global application shell

### 7.1 Left navigation

The left navigation contains the seven primary destinations, a visible count for pending review work, and connector-health status at the bottom. Labels remain visible by default; icon-only navigation is not the primary desktop mode.

### 7.2 Global header

The header contains:

- breadcrumb;
- governance scope selector;
- effective-date selector;
- global search;
- contextual help;
- user/profile menu.

The scope and effective-date selectors are first-class controls because KPI resolution can differ by domain, organizational scope, region, business line, scenario, and valid time.

### 7.3 Global search

Search covers:

- canonical KPI names and aliases;
- observed measure names;
- semantic models;
- reports and visuals;
- owners and domains;
- sandbox scenarios;
- review cases.

Results are grouped by object type and show trust state. A user should never confuse an observed measure or sandbox metric with an approved KPI because they share a similar name.

## 8. Core screen designs

### 8.1 Overview

The overview is the default landing screen for most stewards and owners. It is not a graph.

It contains:

- estate health summary;
- tasks awaiting the current user;
- high-severity collisions and conflicts;
- expiring sandbox metrics;
- deprecated implementations still in use;
- scan freshness and coverage warnings;
- recent approvals and changes;
- domain-level health trends.

Each card opens a focused worklist rather than expanding into a decorative dashboard.

### 8.2 KPI Catalog

The catalog supports list, compact table, and optional domain-map views. Each item shows:

- KPI name;
- short business definition;
- approved scope;
- owner;
- status;
- active effective period;
- number and conformance of implementations;
- observed usage;
- health indicator.

Filters use business concepts: domain, owner, status, scope, variant availability, effective date, implementation conformance, and business criticality.

### 8.3 KPI Record

The KPI Record is the canonical place to understand a KPI. The Summary tab presents:

- plain-language definition;
- purpose and business question;
- owner and steward;
- scope and effective period;
- numerator, denominator, inclusions, and exclusions when applicable;
- trust-state badges;
- active variants and projections;
- implementation summary;
- observed usage;
- known limitations;
- “Explore relationships” and “Show change impact” actions.

The Technical tab contains formulas, source identifiers, semantic model details, dependency evidence, validation output, and links into Fabric or specialist tools.

### 8.4 Review Queue

The Review Queue is a case-management experience, not merely a list of alerts. Cases include:

- same name, different logic;
- same logic, different name;
- probable duplicate;
- unclassified presented metric;
- unmapped high-use measure;
- missing owner or definition;
- potential variant;
- expired exception or sandbox metric;
- implementation drift;
- deprecated but still consumed.

Each case displays why it was raised, confidence, business impact, available evidence, assigned owner, due date, and recommended next action.

### 8.5 Sandbox

Sandbox has a visually distinct trust banner and contains:

- active experiments;
- temporary reference metrics;
- simulations and A/B definitions;
- expiry dates;
- owners and audiences;
- evidence and results;
- promotion readiness;
- production-consumption warnings.

Promotion creates a governed draft and never bypasses review and approval.

### 8.6 Governance Health

Health is shown at estate, domain, KPI-family, and source-system levels. Measures include:

- definition completeness;
- ownership coverage;
- approved mapping coverage;
- duplicate and collision rate;
- implementation conformance;
- deprecated usage;
- sandbox expiry compliance;
- lineage and evidence coverage;
- connector freshness;
- reuse of canonical KPIs.

The interface must show the numerator, denominator, calculation method, and exclusions behind every score.

### 8.7 Connections and Fabric workspace scope

The initial Fabric connection experience must reduce a technically complex tenant scan to a safe, understandable business workflow.

The user can paste or enter workspace names, one per line. MetricGraph then:

1. resolves each name to a stable Fabric workspace ID;
2. detects duplicate or ambiguous names;
3. confirms which workspaces the interactive user and background scanner can inspect;
4. inventories semantic models and reports;
5. previews expected coverage for semantic metadata and report visual usage;
6. explains additional permissions or alternative evidence providers before the scan begins;
7. stores the resolved IDs as the durable scope so a later workspace rename does not silently change the boundary;
8. starts an asynchronous initial scan and lets the user leave the screen safely.

The scope setup screen contains:

- a line-separated workspace-name field;
- **Resolve and check access** action;
- resolution table with workspace name, stable ID, status, semantic-model count, and report count;
- separate capability cards for broad inventory, visual usage, and stored-content policy;
- clear warnings for ambiguous names, missing access, encrypted definitions, unsupported formats, or incomplete report evidence;
- **Start initial scan** action;
- scan progress, retry, and per-workspace error detail.

Workspace names are a friendly input, not the system key. The UI must communicate that resolved workspace IDs define the root scope. Cross-workspace dependencies are shown as external boundaries. MetricGraph may inspect a specifically referenced external semantic model as evidence for an in-scope thin report, but the UI must label it **evidence only**, keep unrelated external items out of the scan, and require an explicit **Add dependency workspace** action before the hosting workspace joins the governed root scope.

The detailed connector and scan contract is defined in [`../integrations/fabric-workspace-scope-and-scan-design.md`](../integrations/fabric-workspace-scope-and-scan-design.md).

## 9. Graph Explorer

## 9.1 Role in the product

The Graph Explorer is the signature analytical surface. It is entered from a selected KPI, review case, report, semantic model, change request, or search result. It should normally open around a meaningful focus node rather than displaying the whole estate.

The default layout is:

```text
┌───────────────────────────────────────────────────────────────────────┐
│ Context, search, effective date, actions                             │
├───────────────────────────────────────────────────────────────────────┤
│ Lenses and graph controls                                            │
├───────────────────────────────────────────────────┬───────────────────┤
│                                                   │                   │
│ Focused 2D/3D relationship canvas                 │ Selected-item     │
│                                                   │ inspector         │
│                                                   │                   │
├───────────────────────────────────────────────────┴───────────────────┤
│ Legend, coverage, layout state, accessible view                      │
└───────────────────────────────────────────────────────────────────────┘
```

## 9.2 Task-oriented lenses

A lens selects a coherent subset of node and relationship types. It is not only a visual filter; it changes the explanatory language, default depth, inspector content, and available actions.

### Business Map

Answers: “What is this KPI, and how is its governed family organized?”

Shows:

- KPI concept;
- active contract version;
- governed variants;
- projections;
- business dimensions and scopes supported by evidence;
- owner/domain;
- primary implementation summary.

### Dependencies

Answers: “How is this value calculated, and what does it rely on?”

Shows:

- observed measures;
- component measures;
- columns and calculation groups when needed;
- semantic model boundary;
- dependency direction;
- cycle or broken-reference warnings.

### Usage & Impact

Answers: “Where is this used, and what could be affected?”

Shows:

- implementations;
- semantic models;
- reports;
- pages and visuals;
- data agents or other registered consumers;
- owners;
- known versus unresolved impact coverage.

### Reconciliation

Answers: “Which measures might represent the same KPI, and how do they differ?”

Shows:

- candidate measure family;
- exact and near-duplicate relationships;
- name collisions;
- formula/dependency similarity;
- mapped canonical KPI;
- review decisions;
- conflicting implementations.

### Sandbox

Answers: “Which experimental definitions derive from this KPI, and what is their status?”

Shows:

- temporary metrics;
- A/B branches;
- simulation assumptions;
- experimental consumers;
- expiry and promotion paths;
- links back to the governed source KPI.

## 9.3 Node language

Node meaning is encoded through shape, icon, label, and color—not color alone.

| Node type | Default shape | Meaning |
|---|---|---|
| Canonical KPI | Large filled circle with inner ring | Approved business concept |
| KPI contract version | Double-ring circle | Effective-dated approved definition |
| Projection | Hollow circle | MTD, YTD, prior period, rolling, variance, or similar operation |
| Governed variant | Diamond | Concurrent materially different rule for a controlled scope |
| Context dimension | Square | Product, region, date, channel, customer, department, or other context |
| Observed measure | Small circle | Technical measure discovered in a semantic model or other source |
| Semantic model | Stacked rectangle | Technical model containing measures and relationships |
| Report or visual | Rounded rectangle | Consumption surface |
| Owner or domain | Hexagon/person badge | Governance responsibility or business domain |
| Sandbox scenario | Dashed hexagon | Temporary, simulated, or experimental metric |
| Conflict or unresolved case | Warning-ring node | Governance issue requiring a decision |

High-criticality nodes may be larger, but size must not imply approval or correctness.

## 9.4 Edge language

| Relationship | Visual treatment | Interpretation |
|---|---|---|
| `IMPLEMENTS` | Solid teal arrow | An observed implementation is mapped to a KPI version |
| `DEPENDS_ON` | Solid cyan arrow | Formula or model dependency |
| `PROJECTION_OF` | Dotted cyan line | Time or comparison projection of a base KPI |
| `VARIANT_OF` | Dashed violet line | Governed concurrent variant |
| `SLICED_BY` | Dashed blue line | Context observed or supported with stated evidence |
| `DISPLAYED_IN` | Solid amber arrow | Measure/KPI is presented in a report visual |
| `CONSUMED_BY` | Solid amber arrow | External consumer uses the implementation |
| `SIMILAR_TO` | Fine amber dotted line | Candidate semantic or implementation similarity |
| `CONFLICTS_WITH` | Red opposing/double line | Same claimed identity with materially inconsistent logic |
| `OWNED_BY` | Fine neutral line | Governance ownership |
| `DERIVED_FROM` | Dashed neutral arrow | Sandbox or proposed metric derived from another definition |
| `SUPERSEDES` | Time-marked arrow | New approved contract version replaces an earlier one |

Selecting an edge opens an evidence popover with source, confidence, dates, and extraction method.

## 9.5 Measure-to-dimension relationships

A Power BI semantic relationship does not prove that a KPI is meaningfully governed by every reachable dimension. MetricGraph therefore distinguishes several relationship strengths:

1. **`FILTERS_IN_FORMULA`** — the measure expression directly refers to a dimension or attribute in a filter/context operation.
2. **`USED_AS_AXIS_WITH`** — a report visual presents the measure with the dimension as an axis, row, column, legend, or group.
3. **`USED_AS_SLICER_FOR`** — report metadata or interaction evidence shows a slicer affecting a visual that presents the measure.
4. **`OBSERVED_WITH`** — the measure and dimension appear together in a supported consumption context, but the exact interaction cannot be fully proven.
5. **`AVAILABLE_CONTEXT`** — the semantic model relationship graph permits filtering by the dimension; this is capability evidence, not observed business usage.
6. **`SCOPED_BY_CONTRACT`** — the approved KPI definition explicitly declares the dimension as part of its governed scope.

The Business Map should prioritize `SCOPED_BY_CONTRACT`, `USED_AS_AXIS_WITH`, and high-confidence `USED_AS_SLICER_FOR` edges. Lower-confidence availability edges belong in the Technical or Dependencies lens and must be labeled accordingly.

## 9.6 Graph interaction model

### Entry

The Graph Explorer opens with:

- a selected focus item;
- the most appropriate lens for the initiating action;
- one-hop neighborhood by default;
- a visible effective date and business scope;
- a coverage indicator;
- a plain-language description of what the user is seeing.

### Selection

Selecting a node:

- moves it toward the visual focus point;
- highlights direct relationships;
- dims unrelated nodes;
- populates the inspector;
- updates the URL with stable state;
- displays an explanation path;
- preserves a breadcrumb trail for backtracking.

### Expansion

Users can explicitly expand:

- upstream dependencies;
- downstream dependents;
- reports and visuals;
- variants and projections;
- observed dimensions;
- similar or conflicting measures;
- owners and approvals.

Expansion is directional and bounded. “Expand all” is not the default action.

### Search and command actions

Search can focus a known node. A command palette supports actions such as:

- Explain this KPI
- Show active definition for this context
- Show implementation differences
- Show reports affected by a change
- Compare with another measure
- Open in Fabric
- Open full KPI record
- Create review case
- Create sandbox scenario

### 2D/3D mode

The same graph state can be rendered in:

- **2D map** — default for accessibility, comparison, and predictable navigation;
- **3D map** — optional immersive exploration and presentation;
- **relationship table** — complete keyboard and screen-reader alternative.

Switching modes preserves selection, filters, scope, effective date, and expanded neighborhood. The 2D renderer is a true orthographic map and must not inherit or distort the layout with the last 3D orbit.

### Screen-aligned node and text orientation

Orbiting the 3D graph changes the projected **position** of a node, but it must never rotate the node glyph, text, badge, tooltip, or edge label away from the reader.

All user-facing graph marks are rendered as screen-facing billboards:

- names remain left-to-right and horizontally readable at every camera angle;
- KPI circles, measure circles, dimension squares, model rectangles, report cards, and variant diamonds retain a stable screen orientation;
- a diamond remains a diamond because of its semantic shape, not because it inherits the world rotation of the graph plane;
- text is never mirrored, tilted, upside down, depth-aligned, or rotated with the mouse drag;
- edge labels remain horizontal even when the edge itself is diagonal;
- labels use a subtle background or halo to preserve contrast over edges;
- overlapping labels are suppressed, offset, or prioritized rather than rotated to fit;
- node selection, focus rings, and status badges use the same screen-space orientation.

Implementation rule:

```text
world coordinates -> camera projection -> screen-space x/y
                                      -> draw stable glyph
                                      -> draw horizontal label
```

The graph renderer may rotate clusters and coordinates in 3D, but orientation transforms must not leak into screen-space UI elements. In a Three.js implementation, this can be achieved through sprite/billboard materials, camera-facing quaternions, or an HTML/SVG overlay synchronized to projected coordinates. The renderer must include regression tests at several camera angles.

Pointer behavior must also distinguish navigation from selection. A drag beyond the configured movement threshold rotates the view and must not trigger a node click on release. Pointer-cancel and lost-capture states must cleanly reset interaction state.

### Motion and orbit safety

- No automatic rotation in standard mode.
- Camera fly-to uses a short ease-out transition.
- Horizontal and vertical orbit angles are bounded so the graph cannot collapse into an edge-on, unreadable projection.
- Layout settling is limited and then frozen.
- A **Reset view** action restores the approved camera, zoom, and focus.
- A reduced-motion preference disables fly-to and animated expansion.
- A separate presentation mode may enable slow auto-rotation after explicit activation.

## 9.7 Selected-item inspector

The inspector has four tabs:

### Summary

- name and type;
- trust/status badges;
- plain-language definition;
- owner and domain;
- observed uses;
- implementation count and conformance;
- health score with explanation;
- relationship explanation path.

### Business

- business question;
- scope;
- effective dates;
- inclusions/exclusions;
- grain, unit, and time basis;
- variants and exceptions;
- approvals.

### Technical

- expression or formula snapshot;
- semantic model and object identifiers;
- dependency list;
- source connector;
- validation evidence;
- external-tool links.

### History

- prior contract versions;
- mapping changes;
- review decisions;
- approval history;
- scan observations;
- deprecation or replacement events.

The inspector ends with context-aware primary actions, such as Open KPI Record, Compare, Show Impact, Assign Review, or Promote Sandbox Draft.

## 9.8 Explanation paths

Every important relationship should be expressible as a short narrative path. For example:

```text
Net Revenue is the approved KPI concept
→ Finance Model.[Net Revenue] is mapped as an exact implementation
→ Executive Scorecard / Revenue Card displays that implementation
→ Corporate Finance owns the KPI definition
```

The explanation path is essential for business trust and for AI/MCP retrieval. It should be available as text, not only visible as spatial geometry.

## 9.9 Layout strategy

MetricGraph should not use an unconstrained live force layout for every session. The preferred strategy is:

1. derive communities and domain clusters server-side;
2. compute and cache stable base positions;
3. reserve semantic zones for KPI family, context, implementation, and consumption nodes;
4. apply a brief local collision-relaxation step after expansion;
5. freeze positions once settled;
6. preserve positions for saved views and shared links;
7. use deterministic seeds for reproducibility.

A user returning to the same KPI family should recognize the map.

## 9.10 Density and performance

The graph API returns a reduced view model rather than the complete graph store.

Initial targets:

- 25–150 visible nodes for ordinary business exploration;
- one-hop neighborhood by default;
- two hops available through an explicit control;
- labels for the selected node, KPI concepts, warnings, and high-value neighbors;
- server-side node/edge filtering;
- cached layout coordinates;
- WebGL instancing for nodes and batched edge rendering;
- worker-based layout and graph reduction where supported;
- level-of-detail rendering as users zoom;
- a clear notice when results are sampled, capped, or incomplete.

When a requested graph exceeds the useful visual range, the interface should recommend filters, a narrower scope, or the relationship table instead of attempting to render a hairball.

## 10. Key end-to-end UI flows

### 10.1 First-time setup

1. Administrator opens **Connections** and chooses the Fabric connector.
2. Pastes the approved workspace names, one per line.
3. Selects **Resolve and check access**.
4. MetricGraph resolves names to stable workspace IDs and asks the user to disambiguate duplicate names.
5. The preflight displays semantic-model count, report count, scanner identity status, tenant-setting status, and expected coverage for each workspace.
6. The user confirms the root scope and starts the asynchronous initial scan.
7. MetricGraph inventories every accessible semantic model, report, and measure in scope.
8. Report-definition or approved alternative evidence enriches page/visual usage where available.
9. The system classifies measures as helpers, projections, ordinary metrics, presented-metric candidates, KPI candidates, or unresolved; it does not treat all discovered measures as KPIs.
10. The administrator reviews partial failures and explicit coverage gaps, then schedules recurring scans.
11. Initial owners/stewards are assigned and the generated discovery summary opens.

The setup must explain what MetricGraph reads, what it stores, and what it does not copy. The initial scan can proceed with partial visual coverage, but the resulting classifier must state the covered report set and never infer “not a KPI” solely from missing report evidence.

### 10.2 Discover and classify a presented measure

1. Scanner discovers a measure and visual usage.
2. MetricGraph creates a Presented Metric Candidate.
3. Steward opens a review case.
4. Comparison shows names, formulas, visual roles, dimensions, usage, and similar measures.
5. Steward classifies it as helper, projection, ordinary metric, KPI candidate, or unresolved.
6. Business owner reviews the proposed KPI mapping or definition.
7. Decision is stored with evidence.
8. Graph and health score update.

### 10.3 Resolve duplicate or conflicting KPIs

1. Review Queue surfaces a candidate family.
2. Side-by-side comparison highlights exact and material differences.
3. Business Map shows scope and ownership.
4. Dependency lens shows calculation differences.
5. Usage lens shows reports and owners affected.
6. Reviewer records alias, duplicate, variant, conflict, unrelated, or deprecated decision.
7. Follow-up implementation work is generated and tracked.

### 10.4 Assess a proposed KPI change

1. Owner opens KPI Record and selects Propose Change.
2. Defines changed clauses and effective date.
3. Context resolver identifies overlapping variants or exceptions.
4. Usage & Impact lens shows known downstream consumers.
5. Validation plan is attached.
6. Required approvers review a plain-language impact summary.
7. Approved change creates a new immutable contract version.
8. Technical deployment is tracked separately.
9. Rescan verifies conformance.

### 10.5 Create and promote a sandbox KPI

1. User starts from an approved KPI or a blank experiment.
2. Defines hypothesis, owner, audience, formula/reference, and expiry.
3. Sandbox graph shows derivation and experimental consumers.
4. Results and validation evidence accumulate.
5. Review date triggers a decision.
6. Promotion creates a governed draft; archive or disposal removes it from active use.

## 11. Visual design system

## 11.1 Direction

The product should feel:

- calm rather than flashy;
- premium rather than ornamental;
- analytical without looking like a developer tool;
- native enough to coexist with Microsoft Fabric;
- distinctive enough to have its own identity.

The proposed visual direction uses deep slate surfaces, controlled teal/cyan accents, restrained glow within the graph, generous spacing, clear type hierarchy, and softly bounded panels. Glow is reserved for selected or high-attention graph elements; it should not appear across ordinary forms and tables.

## 11.2 Component foundation

Use Fluent UI React v9 for standard application components and behavior:

- buttons;
- menus;
- dialogs;
- form controls;
- tables;
- tooltips;
- toasts;
- focus management;
- theme tokens.

Create MetricGraph-specific components for:

- KPI trust-state badge;
- evidence coverage indicator;
- relationship explanation path;
- formula comparison;
- graph lens selector;
- graph canvas and inspector;
- variant/context resolver;
- sandbox trust banner;
- implementation conformance summary.

## 11.3 Themes

Support from the start:

- dark theme;
- light theme;
- system theme;
- high-contrast mode.

The dark theme may be the showcase experience for the 3D graph, but no workflow should depend on it.

## 11.4 Typography

Use the Fabric/Fluent-compatible system font stack for application text. Business definitions prioritize comfortable reading, while formulas and technical identifiers use a monospace font. Minimum ordinary body text should not be reduced to graph-HUD sizes.

## 11.5 Status language

Do not overload one badge. Show separate dimensions when relevant:

- business lifecycle: Draft, In Review, Approved, Deprecated;
- implementation conformance: Exact, Approximate, Conflicting, Unverified;
- Fabric item endorsement: Promoted, Certified, Master Data;
- validation: Passed, Warning, Failed, Not Run;
- environment: Governed, Sandbox;
- evidence coverage: Complete within scope, Partial, Unknown.

## 12. Accessibility and inclusive interaction

Target WCAG 2.2 AA for the application shell and all primary workflows.

Requirements include:

- full keyboard operation for navigation, filters, dialogs, lists, review actions, and graph alternatives;
- visible focus indicators;
- shape, icon, text, and line style in addition to color;
- adequate contrast in dark and light themes;
- reduced-motion support;
- no required hover-only information;
- logical reading and tab order;
- descriptive names for buttons and graph controls;
- screen-reader summaries of the selected graph neighborhood;
- relationship table synchronized with the graph;
- text explanation paths for every selected relationship;
- accessible error, loading, empty, and incomplete-coverage states;
- a “Reset view” action that does not depend on spatial memory.

The 3D canvas is an enhancement. No approval, review, definition, or impact-analysis decision may be possible only through spatial interaction.

## 13. Responsive behavior

MetricGraph is desktop-first because reconciliation, comparison, and graph exploration require information density.

- At wide desktop sizes, the graph and inspector appear side by side.
- At narrower desktop/tablet widths, the inspector becomes a resizable overlay drawer.
- In compact mode, the graph defaults to 2D and reduces labels.
- Mobile supports search, KPI reading, comments, and lightweight approvals; complex graph editing and side-by-side formula comparison can direct users to desktop.

## 14. Implementation architecture

The UI should remain portable between a standalone web deployment and the Fabric-hosted enterprise profile.

```text
MetricGraph Web Client
├── App shell and routes
├── Fluent UI component layer
├── Domain view models
├── Graph Explorer
│   ├── Graph query client
│   ├── Lens reducer
│   ├── Layout cache
│   ├── 2D renderer
│   ├── 3D renderer
│   ├── relationship-table renderer
│   └── inspector/explanation service
├── Fabric scope and connection manager
│   ├── workspace-name resolver
│   ├── capability/access preflight
│   ├── scan-job progress
│   └── coverage and scope-revision history
├── Review and approval workflows
├── Accessibility layer
└── Telemetry and UX diagnostics
```

### 14.1 Recommended frontend stack

- React and TypeScript;
- Fluent UI React v9 for standard components;
- Three.js with React Three Fiber for the 3D renderer;
- a compatible 2D graph renderer or a custom orthographic Three.js mode;
- Web Workers for layout/reduction work;
- a query/cache layer for graph view models;
- URL-addressable state for selected item, lens, scope, date, depth, and layout mode.

### 14.2 Renderer abstraction

The product should define a renderer-neutral contract:

```ts
interface GraphViewModel {
  focusNodeId: string;
  nodes: GraphNodeView[];
  edges: GraphEdgeView[];
  coverage: CoverageSummary;
  explanationPaths: ExplanationPath[];
  layoutHints: LayoutHints;
}

interface GraphRenderer {
  render(model: GraphViewModel): void;
  focus(nodeId: string): void;
  setSelection(nodeIds: string[]): void;
  setReducedMotion(enabled: boolean): void;
  exportView(): Promise<Blob>;
}
```

This allows the product to switch or improve rendering technology without changing KPI identities, graph queries, or business workflows.

### 14.3 Fabric-hosted profile

When deployed as a Fabric App or Fabric-integrated web app:

- use Fabric/Entra identity;
- inherit theme context where practical;
- use approved Fabric deep links;
- keep the graph renderer isolated from hosting assumptions;
- test WebGL, iframe/sandbox, memory, and browser-policy constraints early;
- provide the 2D/table fallback when hardware acceleration or hosting constraints prevent the 3D renderer from operating reliably.

## 15. Initial delivery scope

The initial product delivery should include polished experiences for:

1. Application shell, navigation, search, scope, and effective date.
2. Overview with health and task summaries.
3. KPI Catalog and KPI Record.
4. Review Queue and side-by-side reconciliation case.
5. Graph Explorer with Business Map, Dependencies, Usage & Impact, Reconciliation, and Sandbox lenses.
6. Selected-node inspector and relationship explanation paths.
7. 2D/3D toggle plus synchronized relationship table.
8. Sandbox list, detail, expiry, and promotion-to-draft flow.
9. Connections page with line-separated Fabric workspace entry, stable-ID resolution, ambiguity handling, capability preflight, asynchronous scan progress, and coverage status.
10. Loading, empty, error, permission, throttling, cross-workspace dependency, and incomplete-coverage states.
11. Screen-facing graph billboards, bounded orbit, true 2D mode, reset view, and drag-versus-click protection.
12. Dark, light, and reduced-motion support.
13. Responsive desktop behavior and keyboard-accessible core workflows.

Direct write-back to production Power BI semantic models is outside the first UI release. The interface may generate a change package, deep-link to specialist tools, and track implementation status.

## 16. UX quality gates

A screen is not complete merely because its data loads. Initial release acceptance requires:

### Comprehension

- A first-time business user can identify an approved KPI, its owner, and its definition without training.
- Users can distinguish canonical KPIs, observed measures, projections, variants, and sandbox metrics.
- Every graph lens explains what is included and what question it answers.

### Task completion

- A steward can resolve a duplicate or conflict case without leaving MetricGraph for a spreadsheet.
- An approver can understand a proposed definition and impact without reading DAX.
- A technical reviewer can reach the underlying implementation and evidence.
- A user can complete the same essential task without using the 3D canvas.

### Trust

- Coverage limitations are visible.
- Inferred relationships are distinguishable from observed or approved relationships.
- Fabric endorsement, KPI approval, validation, and implementation conformance remain separate.
- Sandbox items never appear as trusted by default.

### Visual and interaction quality

- No uncontrolled layout shift.
- No graph hairball in the default state.
- Stable positions across repeated visits to saved views.
- Clear hover, focus, selection, loading, and error feedback.
- Consistent tokens and components across catalog, review, and graph surfaces.
- Motion remains purposeful and can be disabled.
- Node glyphs, names, badges, tooltips, and edge labels remain screen-aligned and horizontally readable at all tested camera angles.
- Orbit drags do not accidentally select nodes when the pointer is released.
- Orbit limits prevent edge-on collapse, and switching to 2D removes retained camera distortion.
- A user can define a Fabric scope from workspace names without locating or copying workspace GUIDs.

### Performance

- Shell and business records remain usable while graph data is loading.
- A focused graph begins rendering progressively rather than waiting for the entire estate.
- Large requests produce a meaningful reduction or scope prompt.
- Graph failures do not block the KPI Record or review workflow.

## 17. Validation plan

Before implementation is considered production-ready, test with representative users:

- business KPI owner;
- finance or operations analyst;
- data steward;
- Power BI developer;
- Fabric administrator;
- accessibility/keyboard user.

Core usability studies should measure:

- time to find the approved definition;
- accuracy distinguishing projection, slice, variant, and sandbox metric;
- time to understand why two measures were flagged;
- ability to explain a graph relationship in plain language;
- ability to identify incomplete lineage coverage;
- confidence before approving a definition or change;
- task completion in both graph and table modes;
- ability to paste a workspace list, resolve ambiguity, understand scan capability, and start the initial scan without handling workspace IDs manually;
- label readability and orientation at front, side, oblique, and inverted camera positions;
- absence of accidental node activation after drag-to-orbit.

## 18. Reference and licensing boundary

MetricGraph uses `codebase-memory-mcp` as a reference for graph rendering and interaction patterns. The source project is available under the MIT License. If MetricGraph copies or substantially incorporates source code from that project, the required copyright and permission notice must be preserved in the applicable distribution and third-party notices.

The preferred approach is independent implementation using documented open-source libraries and original MetricGraph product design. This keeps the user experience aligned to KPI governance, avoids inherited technical-product assumptions, and allows the graph layer to evolve independently.

## 19. Decision

MetricGraph will include a high-quality 2D/3D Graph Explorer in its initial product design and delivery. The explorer will take inspiration from the interaction strengths of `codebase-memory-mcp`, while the broader application remains a business-first KPI catalog, review, approval, sandbox, and health-management experience.

The graph is justified only when it improves comprehension, evidence, navigation, reconciliation, or impact analysis. Where a table, comparison panel, or plain-language explanation is clearer, MetricGraph will use that form instead.

## Appendix A - Reference sources

1. DeusData, **codebase-memory-mcp repository**: <https://github.com/DeusData/codebase-memory-mcp>
2. DeusData, **Graph UI package and dependencies**: <https://github.com/DeusData/codebase-memory-mcp/blob/main/graph-ui/package.json>
3. DeusData, **GraphTab interaction shell**: <https://github.com/DeusData/codebase-memory-mcp/blob/main/graph-ui/src/components/GraphTab.tsx>
4. DeusData, **GraphScene 3D renderer**: <https://github.com/DeusData/codebase-memory-mcp/blob/main/graph-ui/src/components/GraphScene.tsx>
5. DeusData, **MIT License**: <https://github.com/DeusData/codebase-memory-mcp/blob/main/LICENSE>
6. Microsoft Learn, **Extend the Microsoft Fabric frontend**: <https://learn.microsoft.com/en-us/fabric/workload-development-kit/extensibility-front-end>
7. W3C WAI, **Use of Color**: <https://www.w3.org/WAI/WCAG21/Understanding/use-of-color.html>
8. W3C WAI, **Keyboard Accessible**: <https://www.w3.org/WAI/WCAG22/Understanding/keyboard-accessible.html>
9. W3C WAI, **Animation from Interactions**: <https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions>
