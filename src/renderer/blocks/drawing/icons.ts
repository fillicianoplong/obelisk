import { createLucideIcon } from '../bubble/lucide.js';

/** Drawing toolbar icons. Every one comes from the Lucide set the toolbars use. */
export const DRAWING_TOOL_ICON_NAMES = {
  pen: 'Pen',
  highlighter: 'Highlighter',
  line: 'Slash',
  eraser: 'Eraser',
  undo: 'Undo2',
  redo: 'Redo2',
  clear: 'Trash2',
  visibility: 'Eye',
  more: 'ChevronDown',
} as const;

export function cloneToolIcon(kind: keyof typeof DRAWING_TOOL_ICON_NAMES, doc: Document = document): SVGSVGElement {
  const svg = createLucideIcon(DRAWING_TOOL_ICON_NAMES[kind], doc);
  svg.classList.add('drawing-toolbar-glyph');
  return svg as SVGSVGElement;
}
