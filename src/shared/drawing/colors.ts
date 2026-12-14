import { DEFAULT_INK, HIGHLIGHTER_COLORS, PEN_COLORS } from './strokes.js';

const COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

function normalize(hex: string): string {
  return hex.toLowerCase();
}

/** Screen ink on a dark page: stored document colour → readable variant. */
export const PEN_INK_DARK: Readonly<Record<string, string>> = {
  [normalize(DEFAULT_INK)]: '#DADADA',
  '#ff0000': '#FF6B6B',
  '#00ff00': '#69F0AE',
  '#0000ff': '#82B1FF',
  '#ffff00': '#FFF176',
  '#ff00ff': '#EA80FC',
  '#00ffff': '#80DEEA',
  '#ff8000': '#FFAB40',
};

/** Highlighter strokes stay translucent; nudge fills slightly brighter on dark pages. */
export const HIGHLIGHTER_INK_DARK: Readonly<Record<string, string>> = {
  '#fef08a': '#FDE68A',
  '#bbf7d0': '#86EFAC',
  '#bfdbfe': '#93C5FD',
  '#fbcfe8': '#F9A8D4',
};

/** Ink shown on screen; export and print use stored document colours. */
export function strokeDisplayColor(storedColor: string, darkTheme: boolean): string {
  if (!COLOR_PATTERN.test(storedColor)) {
    return storedColor;
  }
  const key = normalize(storedColor);
  if (!darkTheme) {
    return storedColor;
  }
  if (Object.hasOwn(PEN_INK_DARK, key)) {
    return PEN_INK_DARK[key]!;
  }
  // Default diagram ink is #1F2630. On a dark canvas it matches the page, so show the same light ink as black.
  if (key === '#1f2630') {
    return PEN_INK_DARK[normalize(DEFAULT_INK)] ?? storedColor;
  }
  if ((HIGHLIGHTER_COLORS as readonly string[]).some((entry) => normalize(entry) === key)) {
    return HIGHLIGHTER_INK_DARK[key] ?? storedColor;
  }
  return storedColor;
}

/** Colours written to PNG/PDF (document colours, never themed). */
export function strokeExportColor(storedColor: string): string {
  return storedColor;
}

export function allPenDisplayColorsDark(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const stored of PEN_COLORS) {
    out[stored] = strokeDisplayColor(stored, true);
  }
  return out;
}

export function pageThemeIsDark(doc: Document): boolean {
  const root = doc.documentElement;
  const attr = root.getAttribute('data-theme');
  if (attr === 'dark') {
    return true;
  }
  if (attr === 'light') {
    return false;
  }
  return doc.defaultView?.matchMedia('(prefers-color-scheme: dark)').matches === true;
}