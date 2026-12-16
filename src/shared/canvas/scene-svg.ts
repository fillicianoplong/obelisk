import { shapeOutline, type DiagramShape } from '../diagram/shape-model.js';
import type { CanvasObject } from './model.js';

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function shapeBody(shape: DiagramShape): string {
  const outline = shapeOutline(shape);
  const fill = escapeXml(shape.fill);
  const stroke = escapeXml(shape.stroke);
  switch (outline.kind) {
    case 'rect':
      return `<rect x="${outline.x}" y="${outline.y}" width="${outline.width}" height="${outline.height}" rx="${outline.radius}" ry="${outline.radius}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
    case 'ellipse':
      return `<ellipse cx="${outline.cx}" cy="${outline.cy}" rx="${outline.rx}" ry="${outline.ry}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
    case 'polygon':
      return `<polygon points="${outline.points.map((point) => `${point.x},${point.y}`).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
    case 'cylinder': {
      const { x, y, width, height, cap } = outline;
      const bodyTop = y + cap;
      const cx = x + width / 2;
      return [
        `<rect x="${x}" y="${bodyTop}" width="${width}" height="${Math.max(0, height - cap * 2)}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`,
        `<ellipse cx="${cx}" cy="${y + height - cap}" rx="${width / 2}" ry="${cap}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`,
        `<ellipse cx="${cx}" cy="${bodyTop}" rx="${width / 2}" ry="${cap}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`,
      ].join('');
    }
    default: {
      const unexpected: never = outline;
      return unexpected;
    }
  }
}

function shapeMarkup(shape: DiagramShape): string {
  const text = shape.text.length > 0
    ? `<text x="${shape.x + shape.width / 2}" y="${shape.y + shape.height / 2}" fill="${escapeXml(shape.textColor)}" font-family="sans-serif" font-size="14" text-anchor="middle" dominant-baseline="middle">${escapeXml(shape.text)}</text>`
    : '';
  return `<g>${shapeBody(shape)}${text}</g>`;
}

function asDiagramShape(object: CanvasObject): DiagramShape | null {
  if (object.kind !== 'shape' && object.kind !== 'text') {
    return null;
  }
  return {
    id: object.id,
    kind: object.kind === 'text' ? 'text' : object.shape,
    x: object.x,
    y: object.y,
    width: object.width,
    height: object.height,
    text: object.text,
    fill: object.fill,
    stroke: object.kind === 'text' ? object.textColor : object.stroke,
    textColor: object.textColor,
  };
}

/** One SVG for a canvas scene. Image bytes are supplied by href when the caller has them. */
export function canvasSceneToSvg(
  width: number,
  height: number,
  objects: readonly CanvasObject[],
  imageHrefs: ReadonlyMap<string, string> = new Map(),
): string {
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Canvas">`,
    `<rect width="100%" height="100%" fill="#FFFFFF"/>`,
  ];
  for (const object of objects) {
    if (object.kind === 'stroke') {
      const points = object.points.map((point) => `${point.x},${point.y}`).join(' ');
      const opacity = object.highlighter === true ? ' opacity="0.45"' : '';
      parts.push(
        `<polyline points="${points}" fill="none" stroke="${escapeXml(object.color)}" stroke-width="${object.width}" stroke-linecap="round" stroke-linejoin="round"${opacity}/>`,
      );
      continue;
    }
    if (object.kind === 'connector') {
      const stroke = escapeXml(object.stroke);
      parts.push(
        `<line x1="${object.x1}" y1="${object.y1}" x2="${object.x2}" y2="${object.y2}" stroke="${stroke}" stroke-width="${object.strokeWidth}"/>`,
      );
      if (object.label.length > 0) {
        parts.push(
          `<text x="${(object.x1 + object.x2) / 2}" y="${(object.y1 + object.y2) / 2}" fill="${stroke}" font-family="sans-serif" font-size="13" text-anchor="middle">${escapeXml(object.label)}</text>`,
        );
      }
      continue;
    }
    if (object.kind === 'image' || object.kind === 'signature') {
      const href = imageHrefs.get(object.sha256);
      if (href !== undefined && href.length > 0) {
        parts.push(
          `<image href="${escapeXml(href)}" x="${object.x}" y="${object.y}" width="${object.width}" height="${object.height}"/>`,
        );
      }
      continue;
    }
    const shape = asDiagramShape(object);
    if (shape !== null) {
      parts.push(shapeMarkup(shape));
    }
  }
  parts.push('</svg>');
  return parts.join('');
}
