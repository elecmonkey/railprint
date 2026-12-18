/**
 * Design tokens shared by the web app and exporters. Map drawing reads these
 * values directly; the UI gets the same values as CSS custom properties, so
 * both always agree and a theme switch changes one place.
 */

/** Category of a line, from the catalog: 动车 (red), 普速 (black), 联络线 (grey). */
export type LineCategory = 'emu' | 'conventional' | 'link';

export interface LineStyle {
  color: string;
  /** Stroke width in CSS pixels at the reference zoom. */
  width: number;
  /** Drawing order; higher draws on top. */
  z: number;
}

export interface Theme {
  name: 'light' | 'dark';
  background: string;
  sea: string;
  land: string;
  /** Outline of the globe disc. */
  sphere: string;
  /** Soft shadow around the globe that sets it off from the background. */
  glow: { color: string; blur: number };
  text: string;
  textMuted: string;
  /** Halo behind labels and line casing. */
  halo: string;
  accent: string;
  /** Glow around the selected line or station, apart from every line colour. */
  selection: string;
  surface: string;
  border: string;
  lines: Record<LineCategory, LineStyle>;
  /** Station symbols: ring fill and outline (termini are solid outline colour). */
  station: { fill: string; stroke: string };
  terrain: TerrainStyle;
  water: { river: string; riverWidth: number; lakeOutline: string };
  font: string;
  /** Fonts for local names, by language, e.g. `zh-HK` in Hong Kong forms. */
  localFonts: Record<string, string>;
}

/** Colours and strengths the terrain shader blends; see render/src/terrain.ts. */
export interface TerrainStyle {
  /** Land colour at sea level and at the top of the elevation ramp. */
  landLow: string;
  landHigh: string;
  /** 0–1: how strongly hillshade darkens and lightens land. */
  shade: number;
  /**
   * 0–1: opacity of the terrain, rivers and lakes over the background. The
   * dark theme needs more for the relief to show.
   */
  opacity: number;
}

// Latin first, so punctuation such as the apostrophe in the title is not
// drawn full-width by a Chinese font. Railprint SC is Noto Sans SC cut down
// to the characters the site shows (packages/font); system fonts only
// cover what it lacks.
const FONT =
  '"Geist Variable", "Railprint SC", Arial, Helvetica, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", system-ui, sans-serif';

// Local-name fonts by BCP-47 language tag.
const LOCAL_FONTS = {
  'zh-HK':
    '"Geist Variable", "Railprint HK", Arial, Helvetica, "PingFang HK", "Noto Sans CJK HK", "Microsoft JhengHei", "Railprint SC", system-ui, sans-serif',
  ja: '"Geist Variable", "Railprint JP", Arial, Helvetica, "Hiragino Sans", "Noto Sans CJK JP", "Yu Gothic", "Railprint SC", system-ui, sans-serif',
};

export const light: Theme = {
  name: 'light',
  background: '#e9eef0',
  sea: '#dbe6ea',
  land: '#f6f3ea',
  sphere: '#c6d3d8',
  glow: { color: 'rgba(35, 60, 75, 0.22)', blur: 28 },
  text: '#23303a',
  textMuted: '#62707a',
  halo: '#f6f3ea',
  accent: '#b8432f',
  selection: '#2b7de9',
  surface: 'rgba(255, 255, 255, 0.86)',
  border: 'rgba(35, 48, 58, 0.14)',
  lines: {
    emu: { color: '#c0392b', width: 2.3, z: 3 },
    conventional: { color: '#2e3f4c', width: 1.9, z: 2 },
    link: { color: '#8a99a3', width: 1.5, z: 1 },
  },
  station: {
    fill: '#ffffff',
    stroke: '#23303a',
  },
  terrain: {
    landLow: '#f4f1e6',
    landHigh: '#d9cfb8',
    shade: 0.6,
    opacity: 0.5,
  },
  water: { river: '#9dbac4', riverWidth: 0.9, lakeOutline: '#9dbac4' },
  font: FONT,
  localFonts: LOCAL_FONTS,
};

export const dark: Theme = {
  name: 'dark',
  background: '#0f1519',
  sea: '#131c22',
  land: '#1d262c',
  sphere: '#2a363e',
  glow: { color: 'rgba(120, 165, 185, 0.16)', blur: 32 },
  text: '#e4e9ec',
  textMuted: '#93a1aa',
  halo: '#1d262c',
  accent: '#ef6f55',
  selection: '#5aa9ff',
  surface: 'rgba(24, 32, 38, 0.88)',
  border: 'rgba(228, 233, 236, 0.14)',
  lines: {
    emu: { color: '#ff6b52', width: 2.3, z: 3 },
    conventional: { color: '#d7dee3', width: 1.9, z: 2 },
    link: { color: '#6f7f89', width: 1.5, z: 1 },
  },
  station: {
    fill: '#1d262c',
    stroke: '#e4e9ec',
  },
  terrain: {
    landLow: '#222c32',
    landHigh: '#3a4248',
    shade: 0.65,
    opacity: 0.7,
  },
  water: { river: '#2f4c58', riverWidth: 0.9, lakeOutline: '#2f4c58' },
  font: FONT,
  localFonts: LOCAL_FONTS,
};

export const themes = { light, dark } as const;

/** CSS custom properties for UI code, e.g. `--rp-text`. */
export function cssVariables(theme: Theme): Record<string, string> {
  const vars: Record<string, string> = {
    '--rp-background': theme.background,
    '--rp-text': theme.text,
    '--rp-text-muted': theme.textMuted,
    '--rp-accent': theme.accent,
    '--rp-surface': theme.surface,
    '--rp-border': theme.border,
    '--rp-font': theme.font,
    '--rp-station-fill': theme.station.fill,
    '--rp-station-stroke': theme.station.stroke,
  };
  for (const [lang, font] of Object.entries(theme.localFonts))
    vars[`--rp-font-${lang}`] = font;
  for (const [category, style] of Object.entries(theme.lines)) {
    vars[`--rp-line-${category}`] = style.color;
  }
  return vars;
}
