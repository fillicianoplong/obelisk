import {
  connectorGeometry,
  shapeOutline,
  type DiagramCanvas,
  type DiagramShape,
} from './shape-model.js';

/** Static SVG for print and export fallback. The editor paints the same outlines itself. */
export function diagramCanvasToSvg(canvas: DiagramCanvas): string {
  const markerId = 'obelisk-diagram-arrow';
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvas.width} ${canvas.height}" width="100%" role="img" aria-label="Diagram">`,
    '<rect width="100%" height="100%" fill="#FFFFFF"/>',
    `<defs><marker id="${markerId}" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto"><path d="M0,0 L10,4 L0,8 Z" fill="context-stroke"/></marker></defs>`,
  ];
  for (const connector of canvas.connectors) {
    const geometry = connectorGeometry(canvas, connector);
    if (geometry === null) {
      continue;
    }
    const stroke = escapeXml(connector.stroke);
    parts.push(
      `<line x1="${geometry.x1}" y1="${geometry.y1}" x2="${geometry.x2}" y2="${geometry.y2}" stroke="${stroke}" stroke-width="2" marker-end="url(#${markerId})"/>`,
    );
    if (connector.label.length > 0) {
      parts.push(
        `<text x="${geometry.labelX}" y="${geometry.labelY}" fill="${stroke}" font-family="sans-serif" font-size="13" text-anchor="middle" dominant-baseline="middle">${escapeXml(connector.label)}</text>`,
      );
    }
  }
  for (const shape of canvas.shapes) {
    parts.push(shapeMarkup(shape));
  }
  parts.push('</svg>');
  return parts.join('');
}

function shapeMarkup(shape: DiagramShape): string {
  const outline = shapeOutline(shape);
  const fill = escapeXml(shape.fill);
  const stroke = escapeXml(shape.stroke);
  const body = shapeBody(outline, fill, stroke);
  const text = shape.text.length > 0
    ? `<text x="${shape.x + shape.width / 2}" y="${shape.y + shape.height / 2}" fill="${escapeXml(shape.textColor)}" font-family="sans-serif" font-size="14" text-anchor="middle" dominant-baseline="middle">${escapeXml(shape.text)}</text>`
    : '';
  return `<g>${body}${text}</g>`;
}

function shapeBody(
  outline: ReturnType<typeof shapeOutline>,
  fill: string,
  stroke: string,
): string {
  switch (outline.kind) {
    case 'rect':
      return `<rect x="${outline.x}" y="${outline.y}" width="${outline.width}" height="${outline.height}" rx="${outline.radius}" ry="${outline.radius}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
    case 'ellipse':
      return `<ellipse cx="${outline.cx}" cy="${outline.cy}" rx="${outline.rx}" ry="${outline.ry}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
    case 'polygon':
      return `<polygon points="${outline.points.map((point) => `${point.x},${point.y}`).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
    case 'cylinder':
      return cylinderMarkup(outline, fill, stroke);
    default: {
      const unexpected: never = outline;
      return unexpected;
    }
  }
}

function cylinderMarkup(
  outline: { x: number; y: number; width: number; height: number; cap: number },
  fill: string,
  stroke: string,
): string {
  const { x, y, width, height, cap } = outline;
  const bodyTop = y + cap;
  const bodyHeight = Math.max(0, height - cap * 2);
  const cx = x + width / 2;
  return [
    `<rect x="${x}" y="${bodyTop}" width="${width}" height="${bodyHeight}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`,
    `<ellipse cx="${cx}" cy="${y + height - cap}" rx="${width / 2}" ry="${cap}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`,
    `<rect x="${x}" y="${bodyTop}" width="${width}" height="${bodyHeight}" fill="${fill}" stroke="none"/>`,
    `<ellipse cx="${cx}" cy="${bodyTop}" rx="${width / 2}" ry="${cap}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`,
  ].join('');
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
