# MetricGraph execution plan for graph retrieval and KPI ontology

**15 December 2026 · Development scope · Local, metadata-only pilot**

Give an analyst a defensible answer to “Which Net Revenue measure can I use, for which region, and which reports use it?” Return the applicable definition, evidence and limitations. If the evidence is ambiguous, ask the smallest useful question. If no authorized mapping supports the request, say so before drafting a report.

Use the [research and baseline](../research/graph-retrieval-and-kpi-ontology.md), [interactive example](../prototypes/kpi-ontology/index.html) and [recorded results](../prototypes/kpi-ontology/results.json). Follow [ADR-001](../architecture/ADR-001-graph-first-domain-model.md) and preserve the [identity and data boundaries](../architecture/ADR-004-enterprise-query-and-agent-trust-planes.md) of the [enterprise execution plan](ENTERPRISE_CONNECTIVITY_AGENTIC_EXECUTION_PLAN.md). The pilot can run without live query execution or model inference.

## Delivery contract

One development session owns the sequence below. Start with the original working tree based on `cae8c115`. Its local Report Designer, integration package, tests and reconciliation edits are inputs. Preserve unrelated work. Record actual implementation and verification results against these milestones in this plan. Keep the research snapshot unchanged.

The relational registry holds authoritative decisions. The graph is a rebuildable view. The ontology consists of reviewed business terms, the specific roles that connect them, and rules for which mappings may support a claim. Use the existing TypeScript packages, PostgreSQL and deterministic fixtures. Keep new behavior usable in the API and Studio without a model provider.

| Decision  | Required evidence                                                                                                                        | User experience                                                                                                               |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Recommend | Single approved, effective contract. Applicable scope, variant and period. Authorized and validated implementation. Supported breakdown. | Identify the measure, version and model. Show why each link supports the choice.                                              |
| Clarify   | More than one authorized interpretation, or missing context that can change the answer                                                   | Ask for the specific role, date, region, model or period that resolves the ambiguity.                                         |
| Withhold  | No authorized evidence, stale or contradictory mapping, critical drift, tied precedence or inadequate coverage for the claim             | Explain what is missing without exposing restricted objects. Show safe observations separately. Offer review when applicable. |

These are proposed behaviors. Use the existing contract conventions for wire names. A rejected recommendation must not prevent users from inspecting permitted metadata or using the existing provider-free, explicitly experimental DAX workflow.

## Implementation order

### 1. Establish the baseline and correct graph evidence

**Start here.** Inspect the checkout, local diffs and active interfaces. Capture the current planner’s answers to the evaluation questions in step 5 before changing selection. Add failing regression tests using small fixtures, including one positive control. Use the historical probe only to explain the original result.

- In `packages/graph` and `packages/reconciliation`, keep case decisions, match scores and source confidence separate. A pending case is inferred. An unrelated decision cannot support a positive semantic link. A reviewed conflict supports a conflict warning only. A binding marked approximate, failed or unvalidated cannot certify equivalence. Keep decision IDs and timestamps available for audit.
- In graph traversal and the API, classify direct display, indirect dependency, shared model and similarity separately. Follow the correct direction and render the corresponding verb. Use bounded paths, avoid cycles and enforce access before traversal. Carry scan coverage, missing evidence, truncation and freshness into answers.
- Cover reverse traversal, partial source data, exactly-at-limit versus truncated results, and malformed or missing endpoints. Test both the in-memory and persistent graph readers.

**Exit test.** A pending comparison never becomes approved evidence. In the study fixture, only Executive Scorecard directly displays Finance Net Revenue. The other 24 connected reports remain discoverable for their actual reasons. This check concerns usage only.

### 2. Preserve scope and decisions across scans

**Depends on 1.** Work in `apps/worker/src/job-store.ts`, `apps/api/src/runtime-repository.ts`, the domain repository and, where needed, `db/migrations`.

- Replace the scan’s global deletion of graph rows with an atomic refresh for the authorized scope. Preserve unrelated scopes and shared objects. Keep old results available on failure and expose when the view is stale.
- Project the persisted review decisions, including previously decided cases. Load applicable concepts, versions, variants, projections, context and implementation bindings. Preserve variant and period identity on the projected link. Keep old decisions as history if their supporting source changes. Require revalidation before reuse.
- Establish tenant and scope membership from authoritative records. Never infer access from a caller-supplied ID, a graph neighbor or a matching name. Handle a missing membership by withholding the affected evidence. Avoid copying control-plane access into interactive use.
- If schema changes are needed, use a new numbered migration and a tested recovery path. Check existing uniqueness constraints and foreign keys for overlapping scopes and repeated observations. Rebuild derived data from the registry without deleting approvals or historical observations.

**Exit test.** In disposable PGlite, scan A and B with a shared model, decide a case, rescan A twice, then inject a failed refresh. B stays intact, A retains its decision, old results survive failure and no unauthorized IDs, labels or counts escape. Test fresh install, upgrade and recovery for any schema change.

### 3. Resolve the KPI and one business relationship

**Depends on 2.** Put shared types and validation in `packages/contracts`, decision logic in `packages/domain`, and authorized record loading in the API repository.

1. Resolve the requested term or approved alias within the confirmed model and authorized scope. Reuse `resolveKpiForContext` for a single concept, effective date and explicit business context. Distinguish an omitted context that could change the winner from a known base case. Reject tied precedence. Keep business effective time separate from source observation time.
2. Require the applicable variant and period when selecting an implementation. For automatic recommendation, begin with a passed, exact binding or a specifically reviewed equivalent. Check grain, unit, date basis, model revision, drift and coverage. A format mismatch warrants review. Preserve a registry-only path when graph evidence is unavailable.
3. Implement one reviewed distinction between a customer’s region and a shipment destination. Link each role to stable model and object IDs, evidence source and checksum, review decision, validity dates, and supported filter path. Check relationship direction, active status and cardinality. Keep imported names and rules as untrusted suggestions until the mapping is verified. Do not run imported rules.
4. Return the decision, reason, applicable IDs, source references and gaps. Keep alternatives limited to visible records. Split factual usage from any recommendation. Expose the decision through existing KPI and preview interfaces, with a shared implementation for demo and persistent profiles.

**Exit test.** A valid scoped match succeeds. A West exception with only a base binding cannot silently use the base. A missing date, equal priority, changed checksum, ambiguous region, inactive path, conflicting unit or unsupported many-to-many breakdown produces a safe outcome. The graph route honors its effective date or explicitly reports unavailable temporal evidence.

### 4. Apply the same decision in Studio, report planning and DAX context

**Depends on 3.** Integrate in `apps/api/src/agent-routes.ts`, `packages/powerbi-integrations`, `packages/agent-harness` and `apps/studio`. Regenerate the OpenAPI document when contracts change.

- Resolve support before ranking. Remove the ontology presence bonus and prevent usage or documentation scores from substituting an unrelated measure. Keep confirmed-model selection and critical-drift exclusions. On preview and PBIR export, enforce the same decision server-side against the current source version. A client cannot bypass it by supplying an old plan.
- Use the runtime repository in worker mode. Pass only bounded, authorized evidence to the agent. Respect the 24,000-character limit, metadata-only policy and existing provider controls. Preserve manual DAX and distinguish experimental previews from approved implementations.
- Show the selected version, usage path, coverage and review reason in Studio. Give keyboard users the same information. Keep the static demo consistent or label unsupported actions explicitly. No automatic approvals, tenant queries, publication or changes to Power BI.

**Exit test.** “Advertising spend by campaign” in the Finance fixture cannot produce a passed sales report or a downloadable substitute. Empty or irrelevant ontology input changes neither selection nor score. Switching a supported role changes the evidence or asks for clarification. A clean, applicable binding still produces a draft. Check a stale export, unsupported scope, manual DAX and the provider-disabled path.

### 5. Measure value and close the pilot

**Prepare cases before step 1 changes behavior. Finish after step 4.** Use fixed synthetic inputs and a separate expected-answer file. Record the expected IDs, permissible evidence, answer state and reason for every case. Keep human confirmation of the answer key distinct from automated fixture checks.

| Ten cases per group       | Include                                                                          | Proposed acceptance gate                                                                     |
| ------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Clear definitions         | Exact name, alias, approved equivalent, period, model                            | At least 9 of 10 correct ID pairs, no regression from registry lookup                        |
| Ambiguity and time        | Missing context, variants, date boundaries, equal priorities, role collisions    | Correct version or explicit clarification or refusal for every case. No silent substitution. |
| Impact                    | Direct and indirect use, shared model, conflicts, cycles, caps, missing coverage | Every claimed use has a valid directed path. No false completeness claims.                   |
| Unsupported or restricted | Missing terms, wrong tenant or model, drift, altered source, revoked access      | Zero unsupported trusted selections and zero unauthorized disclosure                         |

Compare the original planner, registry resolution alone, registry with typed graph paths, then the added reviewed relationship. Keep inputs, permissions and settings fixed. Save per-question differences, false recommendations, unnecessary refusals and measured latency. Record steward time or inference cost only when measured. Retain extra complexity only where it improves supported decisions or measured review effort without weakening safety. If the evidence is inconclusive, keep the safe registry behavior and report the unresolved question.

## Verification and release boundary

Use focused checks while implementing. Install the locked workspace dependencies with `npm ci` when needed. The following commands run from the repository root.

```sh
npm test -- packages/graph packages/reconciliation packages/domain apps/worker/src/job-store.test.ts
npm test -- apps/api/src/runtime-repository.test.ts apps/api/src/app.test.ts packages/powerbi-integrations packages/agent-harness
npm run db:verify
npm run docs:check
npm run test:e2e -- tests/e2e/metricgraph.spec.ts
```

Run the relevant gates in [CI](../../.github/workflows/ci.yml) before a push, including `npm run check` and the secret scan. Distinguish inherited failures from regressions. Keep the actual test output summary, measured pilot results, remaining gaps and recovery instructions with the change. No deployment is part of the pilot. Before any merge, require passing checks and independent approval of the current PR head.

**Recovery.** Fall back to authorized registry facts and withhold claims that need unavailable evidence. Rebuild only the affected projection from intact records. Recheck the two-scope and stale-mapping fixtures. Do not run broad rollback or cleanup against a live database.

**Separate follow-up decisions.** Fabric IQ exchange, NVIDIA Auto Ontology, an external graph store, unstructured-document indexing, live DAX validation, new credentials and publication remain outside this pilot. Revisit interoperability after the measured comparison identifies a concrete gap.

## Local execution record · 15 December 2026

**Decision — keep the registry, typed report paths and the two reviewed region roles for the pilot.** The registry answered all ten clear questions. Graph evidence improved seven impact answers under the synthetic key. Two were improvements in the reason for withholding a completeness claim. The reviewed roles resolved two further questions. This is evidence for a small, explicit mapping layer. The study provides no basis for a new graph service, generated production ontology or autonomous approval.

The local branch `codex/nl-report-integrations` and remote `main` both pointed to `cae8c115a1d6b84508559d971f9544d3df78eed5` at the start of the pilot. The checkout already contained the local integrations and reconciliation work. The tests used synthetic metadata. They did not require a deployment, live Fabric read, semantic query or model-provider call.

### What changed

1. **Baseline and graph evidence.** [Original answers](../quality/kpi-pilot/original.json) were captured before changing the local planner. Its SHA-256 is recorded in the [comparison](../quality/kpi-pilot/comparison.json). The capture command checks that hash and refuses to overwrite the baseline. The [graph regression](../../packages/graph/src/evidence.test.ts) checks the original 25-report neighborhood. Executive Scorecard alone displays Finance Net Revenue directly. The other primary paths comprise 21 shared-model links, two similarity links and one conflict. A report may have more than one path. Usage takes priority. Pending comparisons have inferred provenance, with the matching score kept separately. An unrelated decision contributes no link. An implementation edge records a binding and its conformance. It cannot certify the measure.
2. **Scoped refresh and access.** [Migration 0004](../../db/migrations/0004_scoped_graph.sql) partitions derived nodes and classifications by scope. Reports may share a measure across multiple visuals. The worker writes one scope inside the scan transaction, retains external references as boundaries, and loads decided comparisons and applicable KPI records from the registry. A changed formula, format, name or hidden status archives the earlier case decision in the audit trail and requires revalidation. A changed dataset checksum invalidates the binding review. Old projections survive an interrupted refresh and carry a stale warning. The [two-scope test](../../apps/api/src/runtime-repository.test.ts) covers repeated scans, an injected insert failure, changed evidence, removal of membership and tenant mismatch. The [worker API test](../../apps/api/src/worker-pilot.test.ts) adds an inaccessible thin report on the same model and checks counts, labels, source links, catalog, graph and export.
3. **Registry decision.** The [resolver](../../packages/domain/src/resolve.ts) checks term or alias, model, business date, context, approved contract and variant, period, implementation and current evidence. This pilot requires source review metadata for exact bindings too, since a passed flag alone cannot establish the reviewed model revision or semantics. An implicit current-period request uses the base binding. An explicit projection requires the corresponding mapping. Unknown context values require clarification. The business date never serves as a scan timestamp. The graph API states that historical graph snapshots are unavailable when given an effective date.
4. **Catalog, report, PBIR and DAX.** The API uses the same resolver for inline and worker evidence. Studio shows the outcome, IDs, observations, gaps and source references. Report Designer supports a single reviewed KPI and a limited vocabulary. Unsupported axes and extra terms are refused. Imported ontology content provides no scoring bonus and no executable rules. The server rebuilds the plan on export and compares the preview revision. A changed or blocked plan returns HTTP 409. DAX remains experimental and provider-free for manual input. Provider context is limited to 24,000 characters. The static snapshot labels connected checks as unavailable and cannot produce a governed report.
5. **Comparison.** The [fixed requests](../../tools/kpi-pilot/cases.ts), [registry and impact fixtures](../../tools/kpi-pilot/evidence.ts) and [separate expected answers](../../tools/kpi-pilot/expected.ts) are executable. Run `node_modules/.bin/tsx tools/kpi-pilot/compare.ts` to regenerate the comparison from the original answers. Run `npm test -- tools/kpi-pilot` to check the key without rewriting results.

### Results

Each group contains ten questions. A correct answer requires the expected decision, reason, IDs and required source references. A direct use requires a display observation. An indirect use requires a directed dependency chain ending at the metric. Shared-model, similarity and conflict paths describe context only.

| Method | Clear | Ambiguity and time | Impact | Unsupported or restricted | Total | Needless refusals | Local p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Archived planner | 0 | 0 | 0 | 2 | 2 | n/a | 0.384 ms |
| Registry | 10 | 8 | 3 | 10 | 31 | 7 | 0.336 ms |
| Registry and typed graph | 10 | 8 | 10 | 10 | 38 | 2 | 0.279 ms |
| Registry, graph and reviewed roles | 10 | 10 | 10 | 10 | 40 | 0 | 0.348 ms |

**Limits of the comparison.** The legacy planner produced drafts without contract IDs. Its two exact matches are denied inputs handled by the fixture. It produced 14 drafts where the key required clarification or withholding. Ten impact questions had no legacy answer interface. Consequently the legacy total measures compatibility with the new answer contract and cannot be interpreted as general accuracy. The three new methods made zero wrong trusted selections in the corpus. The synthetic permission flag short-circuits the two denied inputs. Their results only check the harness. Authorization was exercised independently through PGlite and Fastify, including revoked grants and shared-model counts. The typed impact tests use predeclared graph queries and small directed fixtures. They do not test language understanding of impact questions.

Each latency is the nearest-rank 95th percentile over one synchronous invocation per input. Setup, network, database and browser time are excluded. Different operations and single runs make these values descriptive only. The positive controls use synthetic approvals, a synthetic Gross Sales contract and two reviewed path records. No external steward has confirmed the key, reviewed the semantics or timed the workflow. No inference cost was measured.

### Try the pilot locally

Run `npm run dev:demo`. In Report Designer select **Finance Model**, choose **2026-08-04**, and confirm the model. Enter **Show Gross Sales by region.** Select **Customer region** or **Shipment destination** after the clarification. Check that the selected dimension and review references change. **Show advertising spend by campaign.** must leave both downloads disabled. The original Finance Net Revenue binding remains approximate with a validation warning and a unit mismatch. Its direct use is visible even when the recommendation is withheld. In the Sales model, Win Rate with a West context cannot silently use the base binding.

Worker mode requires an active scope, an active workspace entry and a matching tenant, actor and scope in `metadata_scope_grants`. The migration creates no grants. A scanner identity or a supplied scope ID cannot authorize interactive reads. The reviewed evidence tables reference the human approval record for each binding or region path. The [worker test](../../apps/api/src/worker-pilot.test.ts) shows the disposable setup. Unreviewed installations expose no trusted mapping. There is no production grant or stewardship provisioning workflow in this pilot.

### Verification and recovery

- A clean install on Node 22.23.1 with npm 10.9.8 passed `npm run check`. All 101 automated tests in 22 files passed. Coverage across the configured packages was 96.78% statements, 90.71% branches, 98.09% functions and 98.48% lines. The build retained Vite's bundle-size warning.
- Release review identified a difference between the review queue and draft promotion for shared measures. Decisions and draft creation now check the same granted classifications as the queue. The [two-scope regression test](../../apps/api/src/worker-pilot.test.ts) verifies that an ineligible request writes no decision, draft or promotion event and the authorized scope can still create a draft.
- A [101-workspace recovery test](../../apps/worker/src/job-store.test.ts) failed the second scanner batch. The prior inventory and graph stayed intact with a stale warning. Retry reused the first 100 workspaces with their original observation times and resolved a thin report against a model in the final workspace. The worker now stages each batch and its report evidence with a checksum, then commits all inventory, graph changes and job completion together. A missing workspace, invalid receipt, membership change, lost lease or cancellation prevents publication. A newer scan of a shared workspace invalidates older batches before resume and again under the workspace locks. The worker refetches that batch. The prior scope graph stays visible with a stale warning, but its classifications cannot support review decisions or drafts until the scope is refreshed.
- The [registry test](../../apps/api/src/runtime-repository.test.ts) removes a visual dimension and replaces a report. The matrix clears the old pairing, and the measure loses its candidate status and draft eligibility. The [preview test](../../apps/api/src/worker-pilot.test.ts) checks that unavailable visual evidence produces a gap on report and DAX previews, preserves an approved mapping and invalidates the older export preview.
- Both migration tests passed with disposable PGlite, including fresh install, initial-registry upgrade, idempotent application and empty-database rollback. The secret scan passed. The static demo built. CycloneDX generation returned 506 components on macOS. Regenerating OpenAPI reproduced the checked-in document.
- All eight Chromium scenarios in [the product suite](../../tests/e2e/metricgraph.spec.ts) passed, including keyboard access to evidence, the unsupported-request checks and switching region roles. Screenshots were written outside the checkout to preserve the existing captures. Structural PBIR tests ran offline. A separate local synthetic Gross Sales archive passed validation against eight public Microsoft schemas across 12 files. Power BI Desktop open, render and save remain unverified.
- The read-only architecture review found and rechecked five issues covering region casing, shared-model counts and references, scan membership, silent usage truncation and the interpretation of synthetic access results. The closing check found no remaining blockers in those findings. This local review is separate from GitHub release approval.
- **Dependency audit passed.** The starting commit and the pilot before dependency updates each had 13 moderate, 10 high and three critical npm findings. The updated [lockfile](../../package-lock.json) resolves all 27 copies of the 26 affected packages outside their original advisory ranges, including both `fast-uri` versions. The full audit, lockfile audit and production-only audit each returned zero findings. No overrides or audit exclusions were added.
- On 16 December a new audit reported [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6). The shared `semver` dependency moved from 7.8.5 to 7.8.6 within the existing version ranges.
- Azure Identity 4.14.1 and the broker share MSAL Node 7.2.4. The [offline client test](../../packages/microsoft-identity/src/identity.test.ts) checks that clients stay isolated by tenant and cache partition without requesting tokens. Upgrading Zod changed the generated nullable field types. The capability response now explicitly targets OpenAPI 3.0, with a [regression test](../../apps/api/src/app.test.ts) for all four fields.

For recovery, withhold unsupported claims. Confirm grant and membership records first. Retry the affected job to reuse valid staged batches. The worker fetches missing or invalid batches again. After a membership change, verify the active list and re-run the authorized scan for that scope. Check its projection timestamp and coverage. Other scopes retain their snapshots. A newer overlapping scan can make an older snapshot stale. Re-review changed source checksums, then generate a new report preview. Keep the registry, original scan observations and decision history. The [down migration](../../db/migrations/0004_scoped_graph.down.sql) refuses to discard grants or reviewed evidence. It is tested on disposable storage only. Never use a blanket database rollback to repair a projection.
