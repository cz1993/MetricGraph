# MetricGraph Studio design system

Use this system for all MetricGraph Studio screens, including the static demo.

## Direction

The [Hallmark Cobalt theme](https://www.usehallmark.com/themes/cobalt/) supplies the control shapes, contrast and interaction states. Use its modern-minimal app treatment with the MetricGraph mark, locally bundled Manrope and the existing workspace navigation.

Give the most space to the evidence a user needs for a decision. Keep comparable values aligned. Use horizontal rules for records, columns for matching attributes and graphite panes for formulas. The graph and its inspector share one selection.

## Shared tokens

[tokens.css](apps/studio/src/tokens.css) defines type, spacing, control sizes, corner cuts and key shadows. [theme.css](apps/studio/src/theme.css) defines both palettes and binds the shared controls. [base.css](apps/studio/src/base.css) sets browser defaults and focus behavior.

| Role           | Light     | Dark      |
| -------------- | --------- | --------- |
| Workspace      | `#f8fafd` | `#0b111b` |
| Raised surface | `#fff`    | `#151f2e` |
| Text           | `#111c2d` | `#f0f5ff` |
| Action         | `#164add` | `#88adff` |
| Key face       | `#fcfdff` | `#233246` |
| Input edge     | `#758398` | `#8496ad` |

Use the named roles in code. The Fluent theme and 3D renderer read the same palette. Reserve monospace for formulas, identifiers and structured evidence. Use tabular digits for measurements.

## Controls and layout

- Give a primary action a cobalt face and a 3 px bottom edge. Use a neutral face for other actions. Compact keys have a 2 px edge.
- Group related options in a recessed tray. The selected option stays pressed. Retain the relevant tab or pressed state for assistive technology.
- Show a status as an icon and a text label. Distinguish approval, coverage and system availability.
- Cut the upper left and lower right corners of fields and panels. Browsers without bevel support use 6 px input corners and 8 px panel corners.
- Cap the main content at 1440 px. At 980 px and below, move navigation into the drawer. At phone widths, keep the measure name and its graph action together.

## Motion

Keys rise 1 px on hover and depress 2 px on press. Focus is immediate. Reduced motion removes key travel and camera transitions. Preserve direct orbit, pan and zoom.
