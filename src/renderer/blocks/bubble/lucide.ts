import { icons, type IconNode } from 'lucide';

const ICONS = icons as Record<string, IconNode>;

const DEFAULT_SVG_ATTRS: Record<string, string | number> = {
  xmlns: 'http://www.w3.org/2000/svg',
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 2,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
};

type ElementParams = [tag: string, attrs: Record<string, string | number>, children?: IconNode];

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

function createSVGElement(doc: Document, [tag, attrs, children]: ElementParams): SVGElement {
  const element = doc.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) {
    element.setAttribute(name, String(value));
  }
  if (children !== undefined && children.length > 0) {
    for (const child of children) {
      element.appendChild(createSVGElement(doc, child));
    }
  }
  return element;
}

/** Build a 16px Lucide SVG for bubble toolbars (stroke 1.5, currentColor). */
export function createLucideIcon(name: string, doc: Document = document): SVGElement {
  const iconNode = ICONS[resolveIconName(name)];
  const attrs = {
    ...DEFAULT_SVG_ATTRS,
    width: 16,
    height: 16,
    'stroke-width': 1.5,
    'aria-hidden': 'true',
  };
  const svg = createSVGElement(doc, ['svg', attrs, iconNode]);
  svg.setAttribute('class', 'bubble-lucide');
  return svg;
}