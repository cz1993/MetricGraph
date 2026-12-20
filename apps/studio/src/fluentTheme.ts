import { webDarkTheme, webLightTheme, type Theme } from '@fluentui/react-components';

// Keep Fluent buttons, inputs and progress bars on the same CSS tokens as the Studio.
const controls = {
  fontFamilyBase: 'var(--sans)',
  colorBrandBackground: 'var(--accent)',
  colorBrandBackgroundHover: 'var(--accent-hover)',
  colorBrandBackgroundPressed: 'var(--accent-pressed)',
  colorBrandBackgroundSelected: 'var(--accent-pressed)',
  colorNeutralForegroundOnBrand: 'var(--on-accent)',
  colorBrandForeground1: 'var(--accent)',
  colorCompoundBrandBackground: 'var(--accent)',
  colorCompoundBrandStroke: 'var(--accent)',
  colorCompoundBrandStrokePressed: 'var(--accent-pressed)',
  colorNeutralBackground1: 'var(--surface)',
  colorNeutralBackground1Hover: 'var(--surface-2)',
  colorNeutralBackground1Pressed: 'var(--surface-3)',
  colorNeutralBackground1Selected: 'var(--tint)',
  colorNeutralBackground3: 'var(--surface-3)',
  colorNeutralBackground6: 'var(--border-soft)',
  colorNeutralBackgroundDisabled: 'var(--surface-3)',
  colorNeutralForeground1: 'var(--text)',
  colorNeutralForeground1Hover: 'var(--accent)',
  colorNeutralForeground1Pressed: 'var(--accent-hover)',
  colorNeutralForeground1Selected: 'var(--accent)',
  colorNeutralForeground2: 'var(--muted)',
  colorNeutralForeground4: 'var(--subtle)',
  colorNeutralForegroundDisabled: 'var(--subtle)',
  colorNeutralStroke1: 'var(--border)',
  colorNeutralStroke1Hover: 'var(--accent)',
  colorNeutralStroke1Pressed: 'var(--accent-hover)',
  colorNeutralStrokeAccessible: 'var(--subtle)',
  colorNeutralStrokeDisabled: 'var(--border-soft)',
  colorStrokeFocus1: 'var(--surface)',
  colorStrokeFocus2: 'var(--focus)',
  colorPaletteDarkOrangeBackground3: 'var(--amber)',
  colorPaletteRedBackground3: 'var(--danger)',
  colorPaletteGreenBackground3: 'var(--success)',
} satisfies Partial<Theme>;

export const studioThemes = {
  light: { ...webLightTheme, ...controls },
  dark: { ...webDarkTheme, ...controls },
};
