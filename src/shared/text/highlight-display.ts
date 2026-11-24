const COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

function normalizeHex(hex: string): string {
  return hex.toLowerCase();
}

function parseHex(hex: string): [number, number, number] | null {
  if (!COLOR_PATTERN.test(hex)) {
    return null;
  }
  const value = hex.slice(1);
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const lightness = (max + min) / 2;
  if (max === min) {
    return [0, 0, lightness];
  }
  const delta = max - min;
  const saturation = lightness > 0.5
    ? delta / (2 - max - min)
    : delta / (max + min);
  const hue = max === rn
    ? ((gn - bn) / delta + (gn < bn ? 6 : 0)) * 60
    : max === gn
      ? ((bn - rn) / delta + 2) * 60
      : ((rn - gn) / delta + 4) * 60;
  return [hue, saturation, lightness];
}

function toHex([r, g, b]: [number, number, number]): string {
  const part = (value: number) => value.toString(16).padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`;
}

/** Warm ink-neutral anchor used when darkening light highlighter fills. */
const DARK_HIGHLIGHT_ANCHOR: [number, number, number] = [32, 20, 0];

function mixHighlightDark(storedRgb: [number, number, number], weight: number): string {
  const keep = clamp01(weight);
  const anchor = 1 - keep;
  return toHex([
    Math.round(storedRgb[0] * keep + DARK_HIGHLIGHT_ANCHOR[0] * anchor),
    Math.round(storedRgb[1] * keep + DARK_HIGHLIGHT_ANCHOR[1] * anchor),
    Math.round(storedRgb[2] * keep + DARK_HIGHLIGHT_ANCHOR[2] * anchor),
  ]);
}

/**
 * Screen background for a stored highlight on a dark page. Document and export
 * colours stay as stored; only editor rendering uses this variant.
 */
export function highlightDisplayColorDark(stored: string): string {
  const rgb = parseHex(stored);
  if (rgb === null) {
    return stored;
  }
  const [, saturation, lightness] = rgbToHsl(...rgb);
  if (lightness <= 0.38) {
    return normalizeHex(stored);
  }
  let weight = 0.42;
  if (lightness > 0.5 && saturation >= 0.68) {
    // Saturated highlighter ink — extra anchor reads like Word dark amber on yellow.
    weight = 0.33;
  } else if (lightness > 0.64) {
    weight = 0.36;
  }
  return mixHighlightDark(rgb, weight);
}

export function highlightDisplayColor(stored: string, darkTheme: boolean): string {
  if (!darkTheme) {
    return normalizeHex(stored);
  }
  return highlightDisplayColorDark(stored);
}