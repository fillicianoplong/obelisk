import { createElement, type ReactElement, type Ref, type SVGAttributes } from 'react';
import { icons, type IconNode } from 'lucide';

const LUCIDE_ICON_SIZE = 16;
const LUCIDE_STROKE_WIDTH = 1.5;

function svgAttrsFromLucide(
  attrs: Record<string, string | number>,
  extra?: SVGAttributes<SVGElement>,
): SVGAttributes<SVGElement> {
  const mapped: SVGAttributes<SVGElement> = { ...extra };
  for (const [name, value] of Object.entries(attrs)) {
    if (name === 'stroke-width') {
      mapped.strokeWidth = value;
      continue;
    }
    if (name === 'stroke-linecap') {
      mapped.strokeLinecap = value as SVGAttributes<SVGElement>['strokeLinecap'];
      continue;
    }
    if (name === 'stroke-linejoin') {
      mapped.strokeLinejoin = value as SVGAttributes<SVGElement>['strokeLinejoin'];
      continue;
    }
    (mapped as Record<string, string | number>)[name] = value;
  }
  return mapped;
}

function iconNodeToReact(node: IconNode, keyPrefix: string): ReactElement[] {
  return node.map((entry, index) => {
    const [tag, attrs] = entry;
    return createElement(
      tag,
      { ...svgAttrsFromLucide(attrs), key: `${keyPrefix}-${index}` },
    );
  });
}

/**
 * Renders a Lucide icon as a 16px SVG with stroke 1.5 and currentColor.
 */
type LucideIconAttrs = SVGAttributes<SVGSVGElement> & {
  ref?: Ref<SVGSVGElement>;
  'data-save-icon'?: string;
  'data-tab-glyph'?: string;
};

export function createLucideIcon(
  name: string,
  attrs?: LucideIconAttrs,
): ReactElement {
  const iconNode = icons[name as keyof typeof icons];
  if (iconNode === undefined) {
    throw new Error(`Unknown Lucide icon: ${name}`);
  }
  const svgProps: SVGAttributes<SVGSVGElement> = {
    xmlns: 'http://www.w3.org/2000/svg',
    width: LUCIDE_ICON_SIZE,
    height: LUCIDE_ICON_SIZE,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: LUCIDE_STROKE_WIDTH,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    ...attrs,
  };
  return createElement(
    'svg',
    svgProps,
    iconNodeToReact(iconNode, name),
  );
}