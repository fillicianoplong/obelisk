import { createElement, icons, type IconNode } from 'lucide';

const ICONS = icons as Record<string, IconNode>;

function resolveIconName(name: string): string {
  if (ICONS[name] !== undefined) {
    return name;
  }
  const pascal = name
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
  if (ICONS[pascal] !== undefined) {
    return pascal;
  }
  throw new Error(`Unknown Lucide icon: ${name}`);
}

/** Build a 16px Lucide SVG for bubble toolbars (stroke 1.5, currentColor). */
export function createLucideIcon(name: string, doc: Document = document): SVGSVGElement {
  const node = ICONS[resolveIconName(name)];
  const globalDoc = (globalThis as { document?: Document }).document;
  (globalThis as { document?: Document }).document = doc;
  try {
    const svg = createElement(node, {
      width: 16,
      height: 16,
      'stroke-width': 1.5,
      'aria-hidden': 'true',
    });
    svg.setAttribute('class', 'bubble-lucide');
    return svg;
  } finally {
    if (globalDoc !== undefined) {
      (globalThis as { document?: Document }).document = globalDoc;
    }
  }
}