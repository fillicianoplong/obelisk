import type { Stroke } from '../schema/types.js';
import { isHighlighterStroke, strokePointsLiteral } from './strokes.js';
import { strokeDisplayColor, strokeExportColor } from './colors.js';

export interface StrokeRenderOptions {
  darkTheme?: boolean;
  forExport?: boolean;
  /** Show stored document colours (for strokes over a photograph). */
  useDocumentColors?: boolean;
}

function strokePaint(stroke: Stroke, options: StrokeRenderOptions): { color: string; opacity: number } {
  const base = options.forExport === true || options.useDocumentColors === true
    ? strokeExportColor(stroke.color)
    : strokeDisplayColor(stroke.color, options.darkTheme === true);
  const highlighter = isHighlighterStroke(stroke);
  const dark = options.darkTheme === true;
  return {
    color: base,
    opacity: highlighter ? (dark ? 0.55 : 0.4) : 1,
  };
}

export function strokeSvgAttributes(stroke: Stroke, options: StrokeRenderOptions = {}): Record<string, string> {
  const paint = strokePaint(stroke, options);
  const highlighter = isHighlighterStroke(stroke);
  const attrs: Record<string, string> = {
    fill: 'none',
    stroke: paint.color,
    'stroke-width': String(stroke.width),
    // A highlighter has a flat, chisel-like tip and darkens what is under it.
    'stroke-linecap': highlighter ? 'butt' : 'round',
    'stroke-linejoin': highlighter ? 'bevel' : 'round',
    'stroke-opacity': String(paint.opacity),
    points: strokePointsLiteral(stroke.points),
  };
  if (highlighter) {
    attrs.style = options.darkTheme === true
      ? 'mix-blend-mode: screen'
      : 'mix-blend-mode: multiply';
  }
  return attrs;
}

export function renderStrokeElement(
  doc: Document,
  stroke: Stroke,
  index: number,
  options: StrokeRenderOptions = {},
): SVGPolylineElement {
  const el = doc.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  el.setAttribute('data-stroke-index', String(index));
  const attrs = strokeSvgAttributes(stroke, options);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, value);
  }
  return el;
}

export function renderStrokesSvg(
  doc: Document,
  width: number,
  height: number,
  strokes: readonly Stroke[],
  options: StrokeRenderOptions = {},
): SVGSVGElement {
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('aria-hidden', 'true');
  for (const highlighterPass of [true, false]) {
    strokes.forEach((stroke, index) => {
      if (isHighlighterStroke(stroke) === highlighterPass) {
        svg.append(renderStrokeElement(doc, stroke, index, options));
      }
    });
  }
  return svg;
}