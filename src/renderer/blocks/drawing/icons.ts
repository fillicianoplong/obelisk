/** Compact toolbar icons for the drawing pad (currentColor, 16×16 viewBox). */

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgIcon(paths: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('drawing-toolbar-glyph');
  svg.innerHTML = paths;
  return svg;
}

export const DRAWING_TOOL_ICONS = {
  pen: svgIcon(
    '<path fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" d="M11.5 2.5l2 2-7.5 7.5-2.5.5.5-2.5z"/><path fill="currentColor" d="M4 11.5l.5 2 2-.5z"/>',
  ),
  highlighter: svgIcon(
    '<path fill="currentColor" opacity="0.85" d="M3 12h5.5L13 5.5 9.5 2 2 9.5z"/><path fill="none" stroke="currentColor" stroke-width="1.25" d="M2 14h12"/>',
  ),
  line: svgIcon(
    '<path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" d="M3 13L13 3"/>',
  ),
  eraser: svgIcon(
    '<path fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round" d="M4 12h8l3-3-5-5-6 6z"/><path fill="currentColor" d="M3 12h9v2H3z"/>',
  ),
  undo: svgIcon(
    '<path fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" d="M3.5 5.5H9a3.5 3.5 0 110 7H7"/><path fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" d="M5.5 3.5L3.5 5.5 5.5 7.5"/>',
  ),
  redo: svgIcon(
    '<path fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" d="M12.5 5.5H7a3.5 3.5 0 100 7h2"/><path fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" d="M10.5 3.5l2 2-2 2"/>',
  ),
  clear: svgIcon(
    '<path fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" d="M3 4h10"/><path fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round" d="M5 4V3.5a1 1 0 011-1h4a1 1 0 011 1V4l-.8 8.2a1 1 0 01-1 .8H6.8a1 1 0 01-1-.8z"/>',
  ),
} as const;

export function cloneToolIcon(kind: keyof typeof DRAWING_TOOL_ICONS): SVGSVGElement {
  const source = DRAWING_TOOL_ICONS[kind];
  return source.cloneNode(true) as SVGSVGElement;
}