# Offline PoC findings and MetricGraph roadmap

## 0. Purpose and how MetricGraph was used

The proof of concept (PoC) was an independent, offline, read-only implementation. It reused no
MetricGraph source code. It tested MetricGraph's concepts against flat metadata gathered from a
realistic metric estate:

- a graph-first domain model;
- an observed-measure inventory with expression snapshots;
- a staged classification funnel rather than a KPI/not-KPI flag;
- the `ALIAS_OF`, `CANDIDATE_SAME_AS`, and `CONFLICTS_WITH` relationship taxonomy;
- coverage-aware conclusions; and
- bounded external evidence that does not silently expand governance scope.

The PoC is evidence about the product model, not a second implementation to merge into the runtime.
MetricGraph remains the authoritative implementation.

## 1. What the PoC built

The PoC formed a local pipeline:

```text
flat metadata export -> offline analyzer -> derived graph -> 3D viewer -> stewardship queue
```

The analyzer inventoried measures, captured expression snapshots, classified likely roles, found
duplication candidates, and emitted a bounded graph. The viewer used Three.js techniques for spatial
navigation and container segmentation. The stewardship UI exposed evidence and review actions.

It required no backend, database, tenant API, package installation, or network access at runtime.
Input remained read-only and no Power BI or Fabric artifact was changed.

## 2. Design confirmations

| PoC realization | MetricGraph concept | What it validated |
| --- | --- | --- |
| Flat measure/expression inventory | Observed measure and expression snapshot | Useful discovery can begin before a canonical KPI exists. |
| Analyzer classification stages | Classification funnel | Separating presented metrics, projections, helpers, and unresolved measures is more honest than a binary label. |
| Exact-formula and same-name candidate indexes | Reconciliation taxonomy | Formula similarity and identity conflict are different questions and require different indexes. |
| Explicit unknown/partial states | Coverage-aware classification | Missing metadata must lower confidence instead of becoming negative evidence. |
| External items marked but not recursively scanned | Bounded external evidence | Cross-scope explanation is possible without silently broadening governed scope. |
| Cluster nodes and containment edges | Graph-first domain model | Dense duplication is understandable as structure, not only as a long pair list. |
| Stewardship work queue | Human-governed identity | Detection can prioritize review but cannot approve equivalence. |

## 3. Empirical findings that should shape features

### The grain trap

Flat exports often repeat a measure once per downstream artifact, visual, field, or scope row. Counting
rows as measures inflates duplicate counts and cluster sizes. Import must establish the measure grain
first, using stable source identity where available and a documented composite fallback otherwise.

### Cross-scope conflicts dominate useful review

Same-name/different-expression cases that cross semantic-model or workspace boundaries usually carry
more governance risk than local implementation differences. Scope is a severity input, not evidence of
equivalence. The first implementation uses semantic-model boundaries as the available proxy and should
move to workspace/domain weighting when those identities are present in reconciliation input.

### Scaffold-name noise

Names such as `YTD`, `Variance`, `Value`, and placeholders form large meaningless buckets after suffix
removal. Empty normalized names must never enter a candidate index. Naming lint should surface the
underlying quality issue separately.

### Near-zero metadata

Descriptions, owners, grain, units, and business definitions are frequently absent. Classification and
scoring must remain useful with structural and usage evidence while explicitly showing metadata gaps.

### Half-built shared model

A shared model can exist without being the canonical source: some reports bind to it while other teams
retain local copies or variants. MetricGraph needs adoption and coverage views, not a Boolean
"shared-model present" signal.

### Legitimate helper replication

Repeated helper expressions can be a sound local design choice. Exact syntax is a candidate signal, not
an automatic alias or conflict. Hidden status, dependency role, scope, and observed presentation should
reduce unnecessary stewardship work.

## 4. Techniques worth adopting

### DAX structural fingerprinting

The initial fingerprint removes comments and insignificant whitespace, normalizes identifier casing and
table qualifiers, and preserves string literals. It is deterministic and safe for candidate generation,
but it is syntactic: it cannot prove semantic equivalence, resolve variable bindings, commute operands,
or understand filter context. The roadmap is a versioned DAX lexer/parser and AST canonicalizer whose
version is stored with every fingerprint.

### Two inverted indexes and a duplication taxonomy

Use a fingerprint-to-measure index to find same-structure/different-name candidates and a normalized-name
to-measure index to find same-name/different-structure conflicts. Do not run all-pairs comparison. Near
duplicate scoring is a second bounded pass over candidates. Results map to candidates for `ALIAS_OF`,
`CANDIDATE_SAME_AS`, or `CONFLICTS_WITH`; only a steward promotes a candidate to an approved relationship.

### Weighted-pillar scorecard

Score identity readiness using independently visible pillars: structural agreement, naming/business
meaning, usage/context, scope, metadata quality, and coverage. Weights, thresholds, and penalties must be
configuration with a versioned profile. A high total cannot override a coverage gate or an identity
conflict.

### Cluster-node graph encoding

Represent large duplicate families with a cluster node and membership edges. Expand members on demand.
This preserves evidence, prevents quadratic visual edges, and gives the stewardship queue a stable unit
of work.

### 3D container segmentation

Allocate stable containers for workspaces/models or evidence layers, place nodes inside their owning
container, and apply a gentle clustering force rather than a single unconstrained force cloud. If a graph
library sizes nodes by volume, use `nodeVal = radius^3`; passing radius directly makes visual radii scale
by a cube root and compresses intended differences. 2D and table modes remain required alternatives.

## 5. Engineering pitfalls and hardening recommendations

| Pitfall | Hardening recommendation |
| --- | --- |
| UTF-8 BOM | Remove one leading BOM before header or expression parsing; test BOM fixtures. |
| Multiline quoted DAX | Parse CSV/TSV with a stateful quoted-field parser, never line splitting. Preserve embedded newlines. |
| `NULL` sentinels | Map only configured, unquoted sentinels to missing values. Do not rewrite a literal `"NULL"`. |
| Grain duplication | Deduplicate at declared measure grain before statistics, indexing, and graph emission; retain source-row provenance. |
| Three.js/force-graph version coupling | Pin compatible versions together and exercise renderer construction in a smoke test. |
| CDN subpath failures | Do not infer package subpaths. Vendor an offline bundle or verify exact published exports at build time. |
| `.bin` shim failure on paths containing spaces or `&` | Invoke the runtime with an explicit script path or use package-manager APIs that do not shell-reparse paths. |
| `SELF_SIGNED_CERT_IN_CHAIN` | Detect enterprise TLS interception and explain trust-store configuration. Never disable TLS verification. |
| No-admin runtime | Offer a prebuilt/offline profile and write only to user-controlled directories. |
| Sticky-header offset | Define one shared header-height token and apply it to anchors, scroll padding, and virtualized viewports. |
| Inline style versus class visibility | Use a single visibility mechanism with tested state selectors; avoid conflicting inline overrides. |
| Large stewardship tables | Virtualize rows, keep keyboard/focus semantics, and render bounded graph neighborhoods. |

## 6. Feature proposals

| ID | Feature | Design and implementation notes |
| --- | --- | --- |
| F1 | Canonical identity | Stable observed identity first; versioned fingerprint as evidence; human-approved alias/candidate/conflict edges; never key on display name. |
| F2 | Scope-weighted conflict severity | Weight model, workspace, and domain crossings separately. Keep severity distinct from similarity and confidence. |
| F3 | Naming lint | Detect empty normalized names, scaffold-only names, ambiguous abbreviations, and inconsistent projection suffixes. Keep lint out of identity truth. |
| F4 | Coverage gates | Configure minimum inventory/usage/dependency coverage per decision. Below a gate, cap confidence and require review. |
| F5 | Proxy detection | Recognize TLS interception and proxy variables; provide actionable trust-store diagnostics without logging credentials. |
| F6 | Configurable scorecard | Store versioned pillar weights, thresholds, penalties, and rationale. Show pillar contributions in the UI. |
| F7 | Scalable rendering | Cluster nodes, bounded expansion, virtualization, stable segmented layout, level of detail, and 2D/table fallbacks. |
| F8 | Offline profile | Vendor runtime assets and accept local exports; no CDN, API token, database, or administrator requirement. Clearly label stale evidence. |
| F9 | Tier-0 flat-export adapter | Import CSV/TSV exports with declared column mapping, BOM/quoted-field handling, sentinel policy, grain key, validation report, and no API permission. |

## 7. Prioritized execution plan

### Phase 1: Hardening

Implement BOM/multiline/sentinel fixtures, explicit grain handling, scaffold suppression, import validation,
and dependency/runtime diagnostics. Exit when malformed rows are quarantined with reasons, valid rows are
stable across platforms, and duplicate counts are invariant to repeated source rows.

### Phase 2: Identity

Version the structural fingerprint, use separate formula/name indexes, add scope-aware severity, and encode
clusters. Exit when candidate generation is sub-quadratic, deterministic, explainable, and never promotes
an identity relationship automatically.

### Phase 3: Classification

Add configurable weighted pillars and coverage gates. Exit when every classification shows its profile,
pillar contributions, coverage limits, confidence cap, and review requirement.

### Phase 4: Governance

Add naming lint, cluster stewardship, adoption/coverage views for shared models, and explicit helper
replication decisions. Exit when a steward can resolve a cluster without losing source evidence.

### Phase 5: Visualization

Add container segmentation, cluster expansion, virtualization/level of detail, and offline renderer assets.
Exit when large synthetic estates remain navigable and every graph task also works in 2D/table mode.

The highest-ROI first slice is Phase 1 plus the syntax-level part of Phase 2: harden fingerprint input,
prevent scaffold buckets, establish the two indexes, and prioritize cross-model conflicts. This repository
implements that slice in `packages/reconciliation`; the Tier-0 adapter and AST work remain bounded follow-up
features rather than being hidden inside the production Fabric connector.

## Appendix: language-neutral pseudocode

### Structural fingerprint

```text
function fingerprint(expression):
  expression = remove_one_leading_BOM(expression)
  tokens = lex_DAX_preserving_string_literals(expression)
  tokens = discard_comment_and_whitespace_tokens(tokens)
  tokens = normalize_identifier_case(tokens)
  tokens = remove_table_qualifier_from_column_references(tokens)
  return concatenate(tokens)
```

An AST revision replaces the last three steps with parse, bind, canonicalize, and serialize. Parse failure
must return an explicit limitation, not silently fall back to a stronger equivalence claim.

### Duplication taxonomy

```text
formula_index = multimap()
name_index = multimap()

for measure in measures_at_declared_grain:
  if not trivial(measure.expression):
    formula_index.add(fingerprint(measure.expression), measure.id)
  if normalize_name(measure.name) is not empty:
    name_index.add(normalize_name(measure.name), measure.id)

for bucket in formula_index.non_singletons:
  emit_cluster(bucket, candidate_relation = CANDIDATE_SAME_AS)

for bucket in name_index.non_singletons:
  for bounded_candidate_pair in bucket:
    if fingerprints_differ(pair):
      emit(CONFLICTS_WITH_candidate, severity = scope_weight(pair))

for bounded_candidate_pair from name, dependency, or usage neighborhoods:
  if similarity(pair) >= configured_threshold:
    emit(CANDIDATE_SAME_AS)
```

### Container clustering force

```text
for each simulation tick:
  for each node:
    target = container_center(node.container_id)
    node.velocity += (target - node.position) * cluster_strength * alpha
    node.velocity += collision_force(node, nearby_nodes)
    node.velocity += link_force(node, bounded_visible_links)

  for each rendered node:
    nodeVal = visual_radius(node)^3
```
