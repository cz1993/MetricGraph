# Meridian · Studio remaster

16 December 2026 · Local branch `codex/uiux-remaster` · Baseline `c401358`

## Design and scope

Meridian is the new public identity of MetricGraph Studio. Keep repository, packages, routes, API and stored preferences stable. Give analysts three clear paths. Identify a conflict and open the evidence. Find a KPI and verify its effective definition. Confirm the model and region before drafting a report. Keep review, approval and publication under human control. Preserve the [pilot evidence rules](KPI_ONTOLOGY_EXECUTION_PLAN.md) and the [product model](../product-design/metricgraph-product-design-specification.md).

Use a folded mark, deep pine navigation, warm paper surfaces, orange highlights, serif display type and a compact sans face for data. Use a graduated arc for measured visual coverage and direct labels for values. Show supporting detail below the main task. The night palette uses darker ink surfaces with mint actions. Respect reduced motion and retain a text alternative to graph navigation.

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

Completed locally on 16 December 2026 with Node 22. No remote release or tenant operation was performed.

- `apps/studio/src/App.tsx`, `main.tsx`, `styles.css`, `index.html` and `public/favicon.svg` implement the Meridian identity. Studio bundles DM Sans and Source Serif 4 locally. The browser still reads the existing theme preference. Navigation now exposes the working destinations directly. Account details show active scopes without claiming they filter every query.
- `Pages.tsx`, `components.tsx` and `GraphCanvas.tsx` implement the workflow changes. Overview shows measured visual coverage separately from the reasons for missing evidence. In the synthetic fixture the 801 conflicts now open the conflicting stage in one click. Back and reload retain the queue page and selected case. The old five preview lists are now an optional preview for the current stage.
- The catalog uses registry questions and owner IDs. The record preserves calendar dates and displays bounded validity. The measures inventory distinguishes unreported counts from zero. Report Designer has one effective date. A changed date removes the previous draft and export controls until a fresh preview succeeds. Manual DAX previews also clear on input changes. Unsupported requests, approval boundaries and explicit model confirmation remain in force.
- `api.ts` uses the session tenant identifier for the synthetic label. `static-demo-api.ts` releases failed reads from the file cache so retry can succeed. No API or database schema changed.

### Verification

| Check | Observed result |
| --- | --- |
| Clean install and local release checks | A separate copy installed with `npm ci`. The documentation checker requires a Git index, so the copy was initialized locally before rerunning. `npm run check` passed formatting, lint, TypeScript, 101 tests in 22 files, builds and local Markdown links. Coverage of instrumented code was 96.78% statements and 90.71% branches. |
| Database and dependencies | `npm run db:verify` passed both PGlite migration tests. The repository secret check passed. Full and production-only npm audits reported zero findings. The CycloneDX generation command produced a nonempty file. |
| Chromium | `npm run test:e2e` passed 12 of 12 tests against a fresh in-memory fixture. The count test also passed after tightening the dependency-cell assertion. The suite covers model and date changes, queue history, approval and promotion, scan completion, search shortcuts, keyboard help, graph controls, reduced motion, navigation and retry. |
| Layout and accessibility | Measured 13 routes at 1440, 1024, 768, 390 and 320 CSS pixels in both themes after browser layout settled. No page overflow was detected in 130 combinations. Wide tables and record tabs scroll within their containers. Desktop axe checks found no serious or critical issues across 26 route and theme pairs, excluding the canvas. The revised Measures view was checked again in both themes. |
| Static demo | `npm run demo:build` passed. At 390 pixels a forced failure of the static core file recovered with Try again. Following the conflict link and reloading preserved the hash route. Mobile navigation reached Report Designer, which kept generation disabled. The browser made zero API requests. |
| Independent review | A read-only architect identified a missing local demo label on mobile. A visible label and a mobile assertion now cover it. The reviewer rechecked the running interface at 390 pixels and found no remaining blocking regression. This was a design and engineering review only. |

The first browser pass exposed a hidden preview locator and a missing date in the evidence. The final tests inspect the visible workbench and the actual effective date. The initial layout and axe pass found overflowing record tabs, unnamed progress controls and invalid labels. Keyboard tabs and named groups resolved those findings. The before and after captures are local in `artifacts/ux/`. Compare `before-overview.png`, `overview-light-1440.png`, `overview-dark-1440.png`, `overview-light-390.png`, `reviews-light-1440.png` and `report-designer-light-1440.png`. The original mobile capture shows the navigation during loading. Existing tracked examples remain untouched.

### Limits and recovery

This evidence covers synthetic metadata in Chromium. It does not establish live tenant behavior, steward acceptance, screen-reader usability or complete WCAG conformance. Vite still warns about the lazy 3D graph chunk at about 1.37 MB minified. The graph remains on demand. Before publishing, validate the three priority journeys with representative users and check the graph on lower-powered devices.

For local recovery, run the baseline Studio from `c401358` in a separate worktree with its lockfile and the same synthetic configuration. Preserve all unrelated edits. A packaged rollback should revert the Studio changes, font manifests, supporting tests and documentation together. No registry rollback is necessary.
