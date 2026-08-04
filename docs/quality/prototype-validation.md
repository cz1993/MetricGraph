# MetricGraph prototype validation

## Purpose

This note records the acceptance checks completed against the standalone Graph Explorer and Fabric workspace-scope prototype before implementation begins.

The prototype is an interaction and visual-design artifact. Its Fabric scan uses synthetic data and simulated progress; it does not call a live tenant.

## Validated behaviors

### Screen-aligned graph marks

- 3D drag changes projected node positions and depth only.
- Node glyphs are rendered in screen space and remain upright.
- Node labels and relationship labels keep a horizontal baseline at every tested orbit angle.
- Orbit limits prevent the graph from collapsing into a nearly edge-on view.
- **Fit graph** restores the intended starting camera.

Reference capture:

![Graph after a 3D orbit](../assets/ui-ux/metricgraph-graph-explorer-concept.png)

### 2D mode

- Switching to 2D removes the 3D perspective and prior camera rotation.
- Selection, active lens, scope, and inspector context remain unchanged.
- Returning to 3D restores the 3D renderer without rotating labels or glyphs.

### Pointer safety

- A small pointer movement is treated as a click and selects a node.
- A drag above the movement threshold changes the orbit without accidentally selecting a node.
- The canvas exposes a synchronized inspector and relationship list for users who do not navigate spatially.

### Fabric workspace-scope onboarding

- A user can paste workspace names one per line.
- The prototype resolves them to stable workspace IDs and shows inventory, semantic, and visual-usage preflight coverage.
- The root scope remains the explicitly selected workspaces.
- A directly referenced external semantic model can be shown as evidence without silently adding its hosting workspace to the governed scope.
- The simulated initial scan is asynchronous, reaches completion, and updates the scope and health indicators.
- Missing visual evidence remains an explicit coverage gap; it is not interpreted as proof that a measure is not a KPI.

Reference capture:

![Fabric workspace scope preflight](../assets/ui-ux/metricgraph-fabric-workspace-scope-concept.png)

## Automated prototype checks

The browser-based validation exercised:

1. initial Graph Explorer rendering;
2. 3D pointer drag;
3. screen-facing labels and node glyphs after drag;
4. 2D/3D switching;
5. workspace-scope dialog opening and keyboard focus;
6. workspace-name resolution;
7. scan progress and completion;
8. absence of browser console and page errors in the exercised flow.

## Implementation gates

The production UI is not accepted until equivalent automated tests run against the actual React renderer and live connector contracts. In particular:

- visual-orientation tests must cover multiple camera angles and reduced-motion mode;
- accessibility testing must include keyboard-only and screen-reader flows;
- live Fabric integration tests must use a dedicated nonproduction tenant or workspace set;
- connector tests must cover duplicate workspace names, inaccessible workspaces, throttling, unsupported report definitions, encrypted sensitivity labels, cross-workspace models, and resumable scans;
- screenshots must be reviewed at common business-laptop resolutions and at browser zoom levels up to 200%.
