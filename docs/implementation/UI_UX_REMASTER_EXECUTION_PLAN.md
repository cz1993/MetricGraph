# MetricGraph · Studio remaster

Studio remaster baseline `c401358` · Graph and theme baseline `91fea26`

## Design and scope

Use MetricGraph as the single product name in the wordmark, page titles, help and accessible labels. Keep repository, packages, routes, API and stored preferences stable. Give analysts three clear paths. Identify a conflict and open the evidence. Find a KPI and verify its effective definition. Confirm the model and region before drafting a report. Keep review, approval and publication under human control. Preserve the [pilot evidence rules](KPI_ONTOLOGY_EXECUTION_PLAN.md) and the [product model](../product-design/metricgraph-product-design-specification.md).

Keep the MetricGraph mark, workspace navigation and compact information layout. Use the ci-zhu.com design language across the product with locally bundled Manrope, cobalt actions, cool white and navy surfaces, and geometric illustrations. Preserve separate text and color cues for decisions, validation, missing evidence and sandbox items. The graph must remain stable through a theme switch, including selection, zoom, orbit and pan.

## Baseline and acceptance

The synthetic desktop capture at 1440 × 960 shows scope three times, a crowded role list, stretched priority panel and five large queue previews before the first case. At 390 × 844 the navigation loses its labels. In Chromium, following 801 conflicts opened candidates. Report Designer displayed two dates. The independent architecture review confirmed that the header date was disconnected and the first active scope did not constrain every query.

Apply [Jakob Nielsen’s ten usability heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) to these workflows. These are design hypotheses and executable checks. No user study or live tenant is implied.

| Principle | Friction and change | Acceptance |
| --- | --- | --- |
| 1. Show system status | A green connector light suggests availability. Present actual access, session and demo status. | Synthetic and static modes disclose their boundaries. Loading and failure are distinct. |
| 2. Speak the user’s language | The stage board explains its mechanics before the business task. Lead with conflicts, candidate definitions and next actions. | A reviewer reaches the conflict evidence from Overview in one click. |
| 3. Give users control | Local queue state disappears on navigation. Store stage and page in the URL. | Back, reload and direct URLs restore valid filters. A new stage starts at page one. |
| 4. Be consistent | The scope and roles overwhelm action controls. Use one navigation pattern and a single access summary. | Current pages are marked in both themes. Each destination has one clear navigation label. |
| 5. Prevent mistakes | Two dates can disagree. Keep the business date inside the form that invalidates previews. | A date change disables old exports. Unsupported requests and unconfirmed models cannot produce a draft. |
| 6. Make choices recognizable | Icon-only mobile navigation and buried destinations require recall. Show named destinations and the selected queue. | At 390 px a keyboard user can open the menu, navigate and dismiss it. |
| 7. Support efficient work | The search shortcut has no listener. Wire Command or Control plus K to search. | Both chords focus search. Enter opens results. Escape returns focus. |
| 8. Reduce clutter | Long warnings stretch the adjacent panel. Separate the attention list, coverage figure and reasons. | A reader can see the measured percentage, count and linked actions without reading example IDs. |
| 9. Explain recovery | Failed reads show an error string. Offer a retry on read failures and a path forward on empty results. | An interrupted read recovers without submitting a write or reloading the whole app. |
| 10. Provide help in context | Raw coverage and draft states need interpretation. Explain missing visual evidence and expose keyboard and review guidance near the work. | A keyboard user can find help and expand evidence, and sees draft restrictions before export. |

## Delivery sequence

1. Replace the shell, brand, favicon, typography and theme tokens in Studio. Rebuild Overview and the path to Work Queue in App, Pages, shared components and CSS. Verify direct and hash routes.
2. Rework the review layout, search, catalog and records, governance and graph surfaces. Keep focus, evidence alternatives, filters, pagination and confirmations. Use the same controls for measures, Draft & Simulate, Report Designer, Sandbox, Connections and Settings.
3. Exercise synthetic and static builds, both themes, keyboard, reduced motion and mobile layouts. Extend the existing Playwright suite. Run the release gates and record actual evidence below. Keep captures in ignored local artifacts to protect existing examples.
4. Recover by reverting the Studio change set as a unit, including its font dependencies and tests, then rebuild the earlier Studio against the same API. No data migration or permission change is involved.

## Implementation and evidence

The initial remaster shipped in PR #4. The subsequent graph and appearance changes are local to `codex/graph-explorer`. Verification uses synthetic data only.

- `apps/studio/src/App.tsx`, `main.tsx`, `styles.css`, `index.html` and `public/favicon.svg` implement the MetricGraph identity. The saved theme takes priority over device appearance. The toggle works when browser storage is blocked. Navigation now exposes the working destinations directly. Account details show active scopes without claiming they filter every query.
- `Pages.tsx`, `components.tsx` and `GraphCanvas.tsx` implement the workflow changes. Overview shows measured visual coverage separately from the reasons for missing evidence. In the synthetic fixture the 801 conflicts now open the conflicting stage in one click. Back and reload retain the queue page and selected case. The old five preview lists are now an optional preview for the current stage.
- The catalog uses registry questions and owner IDs. The record preserves calendar dates and displays bounded validity. The measures inventory distinguishes unreported counts from zero. Report Designer has one effective date. A changed date removes the previous draft and export controls until a fresh preview succeeds. Manual DAX previews also clear on input changes. Unsupported requests, approval boundaries and explicit model confirmation remain in force.
- `api.ts` uses the session tenant identifier for the synthetic label. `static-demo-api.ts` releases failed reads from the file cache so retry can succeed. No API or database schema changed.
- `theme.css` supplies colors and type for the shell, Fluent components, charts and 3D renderer. `DiagramSymbol.tsx` supplies the shapes for the graph, key, drawings and catalog rows. The canvas reads its font from the browser and refreshes label measurements when the font loads.
- The graph now lays out each bounded neighborhood once. Pointer movement rotates or pans without moving individual records. The static demo traverses one representative sample and explains missing evidence. See [Graph Explorer controls](../../README.md#explore-the-3d-network).

### Initial remaster verification

| Check | Observed result |
| --- | --- |
| Clean install and local release checks | A separate copy installed with `npm ci`. The documentation checker requires a Git index, so the copy was initialized locally before rerunning. `npm run check` passed formatting, lint, TypeScript, 101 tests in 22 files, builds and local Markdown links. Coverage of instrumented code was 96.78% statements and 90.71% branches. |
| Database and dependencies | `npm run db:verify` passed both PGlite migration tests. The repository secret check passed. Full and production-only npm audits reported zero findings. The CycloneDX generation command produced a nonempty file. |
| Chromium | `npm run test:e2e` passed 12 of 12 tests against a fresh in-memory fixture. The count test also passed after tightening the dependency-cell assertion. The suite covers model and date changes, queue history, approval and promotion, scan completion, search shortcuts, keyboard help, graph controls, reduced motion, navigation and retry. |
| Layout and accessibility | Measured 13 routes at 1440, 1024, 768, 390 and 320 CSS pixels in both themes after browser layout settled. No page overflow was detected in 130 combinations. Wide tables and record tabs scroll within their containers. Desktop axe checks found no serious or critical issues across 26 route and theme pairs, excluding the canvas. The revised Measures view was checked again in both themes. |
| Static demo | `npm run demo:build` passed. At 390 pixels a forced failure of the static core file recovered with Try again. Following the conflict link and reloading preserved the hash route. Mobile navigation reached Report Designer, which kept generation disabled. The browser made zero API requests. |
| Independent review | A read-only architect identified a missing local demo label on mobile. A visible label and a mobile assertion now cover it. The reviewer rechecked the running interface at 390 pixels and found no remaining blocking regression. This was a design and engineering review only. |

The first browser pass exposed a hidden preview locator and a missing date in the evidence. The final tests inspect the visible workbench and the actual effective date. The initial layout and axe pass found overflowing record tabs, unnamed progress controls and invalid labels. Keyboard tabs and named groups resolved those findings. The before and after captures are local in `artifacts/ux/`. Compare `before-overview.png`, `overview-light-1440.png`, `overview-dark-1440.png`, `overview-light-390.png`, `reviews-light-1440.png` and `report-designer-light-1440.png`. The original mobile capture shows the navigation during loading. Existing tracked examples remain untouched.

### Graph and theme verification

`npm run check` passed with 107 tests in 23 files. Both PGlite tests and all 20 Chromium tests passed. The browser tests cover device appearance, saved preferences, blocked storage and the graph camera. After orbit, pan, zoom and selection, switching themes twice restored the same canvas pixels. The secret scan passed, both npm audits reported zero vulnerabilities and the CycloneDX inventory built successfully.

We checked all 13 destinations in light and dark mode at 1440, 1024, 768, 390 and 320 CSS pixels. The Overview dial grid extended six pixels beyond the page at 320 pixels. We narrowed the grid, added a browser regression test and rechecked all ten Overview layouts. The 52 desktop and mobile axe scans and four Overview rechecks reported no serious or critical violations. An independent architect reviewed the working interface and found no blockers. The local comparison gallery is in `artifacts/alignment/Studio-appearance.html`.

The packaged Pages demo passed all 130 layout checks under `/MetricGraph/`. Static browser checks covered failed-load recovery, hash navigation, reload, mobile navigation, blocked export and exploration of a single graph sample. Lens, depth, impact, history, zoom, reset and sample limits worked without external or API requests.

### Cobalt controls

The [shared design system](../../design.md) adapts [Hallmark Cobalt](https://www.usehallmark.com/themes/cobalt/) to all 13 Studio screens. It keeps the folded mark, Manrope and both palettes. Raised buttons, inset selections, labeled status icons and a grouped menu distinguish actions from state. The catalog uses rows. Reviewers can compare two formulas side by side. The 3D controls share the same button, focus and selection states.

Hallmark found 65 failures and 313 design findings before the change. The final scan had zero failures and zero open warnings. The one exception allows taller Work Queue buttons to show the classification and evidence score. The comparison retained 679 links, 9 fields, 76 handlers, 24 figures and 670 of 671 original headings. The heading “AI model connection” replaces a state label. The actual state remains visible beneath it.

An independent review caught overlapping impact values and a clipped model count on phones. Both fixes passed at 320 and 375 pixels in both themes. Browser tests also caught a duplicate heading level and a mobile header included in a copied value. The final run passed all 23 Chromium tests. `npm run check` passed with 107 tests in 23 files. All 130 Studio layouts and 130 packaged demo layouts passed. The 52 desktop and phone axe scans found no serious or critical violations. Keyboard focus, forced colors, button feedback and fallback corners passed separate checks. The packaged demo recovered from a failed read, navigated and reloaded hash routes, blocked export and kept graph exploration within the static sample without API or external requests.

Extending axe to every width exposed a keyboard-inaccessible scroll region in the proposed formula at 320 and 1024 pixels in both themes. The formula now wraps to its full height. The new regression assertion failed before the fix and passed afterward. All ten Work Queue layouts passed the repeat scan. The Report Designer test also downloads a synthetic PBIP file, checks its draft status and validation message against the response, and confirms a changed date clears the previous result. A fresh Playwright server uses the offline schema setting. A reused development API can run the optional official schema check.

To repeat the interaction checks, run `npm run test:e2e` against a fresh synthetic fixture. To check the Pages build, run `npm run demo:build` and serve the output under `/MetricGraph/`. Open `#/graph`, drag across a node, wait for the camera to settle and switch themes twice. The same view should remain. Change the lens and depth, navigate back and reload. Verify the sample disclosure and confirm that no request targets the live API.

### Limits and recovery

This evidence covers synthetic metadata in Chromium. It does not establish live tenant behavior, steward acceptance, screen-reader usability or complete WCAG conformance. The network renderer loads on demand. Validation of the three priority journeys with representative users and testing on lower-powered devices remain open.

For local recovery of the shipped remaster, run Studio from `91fea26` in a separate worktree with its lockfile and the same synthetic configuration. Preserve all unrelated edits. Restore the Studio, graph sample generator, shared demo lens definitions, dependency lockfile and static build together. The new browser demo reads a different graph file structure. No registry rollback is necessary.
