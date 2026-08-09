# Navigation consolidation audit

Date: 2026-08-09

## Verdict

The proposed consolidation is directionally correct. The previous navigation treated implementation surfaces as peer destinations, which made the product feel like a collection of modules. The refined structure organizes the experience around three user jobs while preserving distinct subviews and trust boundaries:

1. **Overview** answers what needs attention and now includes governance health.
2. **KPI Management** owns the Work Queue, KPI Catalog, Draft & Simulate, and Sandbox lifecycle.
3. **Graph Explorer** owns the 3D relationship experience and the 2D Measures inventory/matrix.
4. **Connections** owns Fabric and optional AI model infrastructure.

“AI Agent” was renamed **Draft & Simulate** because it describes the user's task. Model credentials and connectivity remain separate under Connections. Existing deep links remain supported so consolidation does not break bookmarks or test automation.

## Audited flow

| Step | Health | Finding | Refinement |
| --- | --- | --- | --- |
| 1. Land on Overview | Healthy | Estate, work, and evidence coverage were already strong, but governance required a separate navigation trip. | Added estate health, maturity, priority actions, and control coverage to Overview; kept the detailed governance route as a drill-down. |
| 2. Manage KPI lifecycle | Improved | Catalog, review, AI drafting, and sandbox were separate top-level modules despite sharing one governed lifecycle. | Grouped them under KPI Management with persistent subnavigation and preserved task-specific screens. |
| 3. Draft or paste DAX | Healthy after refinement | The old AI screen mixed provider setup with the drafting task and over-emphasized the implementation mechanism. | Renamed it Draft & Simulate, retained descriptive-prompt and pasted-DAX modes, and replaced configuration cards with compact runtime status plus a Connections link. |
| 4. Explore technical evidence | Healthy | Measures already behaved like non-spatial graph evidence, while the 3D explorer remained valuable for relationships. | Added Graph Explorer subnavigation for 3D Graph and Measures (2D); kept the inventory/matrix toggle inside Measures. |
| 5. Configure infrastructure | Healthy with density watch | Fabric and AI setup share an administrative audience and security posture, but combining them can produce a long page after a Fabric scan is expanded. | Added clearly separated Microsoft Fabric and AI model sections. A future tab treatment is warranted only if live telemetry shows scanning and AI setup are often used in the same session. |

## Evidence

Before consolidation:

- `output/audit/navigation-consolidation/01-overview-current.png`
- `output/audit/navigation-consolidation/02-kpi-management-current.png`
- `output/audit/navigation-consolidation/03-measures-current.png`
- `output/audit/navigation-consolidation/05-agent-current.png`
- `output/audit/navigation-consolidation/06-connections-current.png`

After consolidation:

- `output/audit/navigation-consolidation/07-overview-consolidated.png`
- `output/audit/navigation-consolidation/08-kpi-work-queue-consolidated.png`
- `output/audit/navigation-consolidation/09-draft-simulate-consolidated.png`
- `output/audit/navigation-consolidation/10-measures-table-consolidated.png`
- `output/audit/navigation-consolidation/11-measures-matrix-consolidated.png`
- `output/audit/navigation-consolidation/12-connections-consolidated.png`

## Accessibility and responsive review

- Parent and contextual navigation use semantic `nav` elements with distinct accessible names.
- Grouped parent destinations stay active for their child routes, preserving location awareness.
- Existing visible focus, skip link, reduced-motion support, and non-spatial graph alternative remain in place.
- The mobile shell exposes all five primary destinations without hiding the grouped workspaces.
- Automated axe checks cover the Overview, Draft & Simulate, and Measures paths. Screenshot review does not by itself prove WCAG conformance; keyboard and automated checks remain part of the release gate.

## Residual risks

- Connections may become tall after a full Fabric resolution and scan workflow is expanded. Treat this as an evidence-driven follow-up, not a reason to add tabs preemptively.
- The detailed `/governance` route is intentionally retained but no longer appears as a top-level destination. It should remain a contextual drill-down from Overview.
- “Draft & Simulate” should be tested with target users; it is clearer than “AI Agent,” but teams that use “measure lab” language may prefer a domain-specific label later.
