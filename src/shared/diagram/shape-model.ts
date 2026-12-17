import type { JsonObject } from '../ipc/types.js';

export const SHAPE_KINDS = [
  'rectangle',
  'rounded-rect',
  'ellipse',
  'diamond',
  'parallelogram',
  'cylinder',
  'text',
] as const;

export type ShapeKind = (typeof SHAPE_KINDS)[number];

export const DIAGRAM_CANVAS_WIDTH = 720;
export const DIAGRAM_CANVAS_HEIGHT = 420;
/** Canvas coordinates snap to this grid when moving or resizing shapes. */
export const DIAGRAM_GRID_SIZE = 8;
export const DIAGRAM_CANVAS_MIN = 80;
export const DIAGRAM_CANVAS_MAX = 4000;
export const MIN_SHAPE_SIZE = 8;
export const MAX_SHAPE_EDGE = 4000;
export const MAX_SHAPES = 200;
export const MAX_CONNECTORS = 400;
export const MAX_SHAPE_TEXT = 500;
export const MAX_CONNECTOR_LABEL = 200;
export const SHAPE_DIAGRAM_SOURCE = 'shape';
export const DIAGRAM_PLACEHOLDER = 'Drag a shape onto the canvas';

export const DIAGRAM_FILL = '#FFFFFF';
export const DIAGRAM_STROKE = '#1F2630';
export const DIAGRAM_TEXT = '#1F2630';

/** Basic swatches for fill, line, and text, plus a custom colour in the toolbar. */
export const DIAGRAM_SWATCHES = [
  '#FFFFFF',
  '#F4F7FB',
  '#DBEAFE',
  '#DCFCE7',
  '#FEF3C7',
  '#FCE7F3',
  '#FEE2E2',
  '#1F2630',
  '#2563EB',
  '#16A34A',
  '#CA8A04',
  '#DC2626',
] as const;

const COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
const PART_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

export interface DiagramPoint {
  x: number;
  y: number;
}

export interface DiagramShape {
  id: string;
  kind: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  fill: string;
  stroke: string;
  textColor: string;
}

export type DiagramConnectorArrow = 'end' | 'start' | 'both' | 'none';

export interface DiagramConnector {
  id: string;
  from: string;
  to: string;
  label: string;
  stroke: string;
  strokeWidth?: number;
  arrow?: DiagramConnectorArrow;
}

export interface DiagramCanvas {
  width: number;
  height: number;
  shapes: DiagramShape[];
  connectors: DiagramConnector[];
}

export interface DiagramColors {
  fill: string;
  stroke: string;
  textColor: string;
}

export interface ConnectorGeometry {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  labelX: number;
  labelY: number;
}

export type ShapeOutline =
  | { kind: 'rect'; x: number; y: number; width: number; height: number; radius: number }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  | { kind: 'polygon'; points: DiagramPoint[] }
  | { kind: 'cylinder'; x: number; y: number; width: number; height: number; cap: number };

export interface ShapeDraft {
  kind: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  fill?: string;
  stroke?: string;
  textColor?: string;
  id?: string;
}

export function emptyDiagramCanvas(): DiagramCanvas {
  return {
    width: DIAGRAM_CANVAS_WIDTH,
    height: DIAGRAM_CANVAS_HEIGHT,
    shapes: [],
    connectors: [],
  };
}

/** Change diagram canvas dimensions without moving or scaling shapes. */
export function resizeDiagramCanvasFrame(
  canvas: DiagramCanvas,
  nextWidth: number,
  nextHeight: number,
): DiagramCanvas {
  const width = clamp(Math.round(nextWidth), DIAGRAM_CANVAS_MIN, DIAGRAM_CANVAS_MAX);
  const height = clamp(Math.round(nextHeight), DIAGRAM_CANVAS_MIN, DIAGRAM_CANVAS_MAX);
  if (width === canvas.width && height === canvas.height) {
    return canvas;
  }
  return {
    ...canvas,
    width,
    height,
  };
}

/** Uniform scale of a shape canvas when the block frame is resized. */
export function scaleDiagramCanvasBox(
  canvas: DiagramCanvas,
  nextWidth: number,
  nextHeight: number,
): DiagramCanvas {
  const width = clamp(Math.round(nextWidth), DIAGRAM_CANVAS_MIN, DIAGRAM_CANVAS_MAX);
  const height = clamp(Math.round(nextHeight), DIAGRAM_CANVAS_MIN, DIAGRAM_CANVAS_MAX);
  if (width === canvas.width && height === canvas.height) {
    return canvas;
  }
  const sx = width / canvas.width;
  const sy = height / canvas.height;
  return {
    width,
    height,
    shapes: canvas.shapes.map((shape) => ({
      ...shape,
      x: Math.round(shape.x * sx),
      y: Math.round(shape.y * sy),
      width: Math.max(MIN_SHAPE_SIZE, Math.round(shape.width * sx)),
      height: Math.max(MIN_SHAPE_SIZE, Math.round(shape.height * sy)),
    })),
    connectors: canvas.connectors.map((connector) => ({ ...connector })),
  };
}

export function scaleDiagramCanvas(canvas: DiagramCanvas, nextWidth: number): DiagramCanvas {
  const width = clamp(Math.round(nextWidth), DIAGRAM_CANVAS_MIN, DIAGRAM_CANVAS_MAX);
  if (width === canvas.width) {
    return canvas;
  }
  const scale = width / canvas.width;
  const height = clamp(Math.round(canvas.height * scale), DIAGRAM_CANVAS_MIN, DIAGRAM_CANVAS_MAX);
  const sx = width / canvas.width;
  const sy = height / canvas.height;
  return {
    width,
    height,
    shapes: canvas.shapes.map((shape) => ({
      ...shape,
      x: Math.round(shape.x * sx),
      y: Math.round(shape.y * sy),
      width: Math.max(MIN_SHAPE_SIZE, Math.round(shape.width * sx)),
      height: Math.max(MIN_SHAPE_SIZE, Math.round(shape.height * sy)),
    })),
    connectors: canvas.connectors.map((connector) => ({ ...connector })),
  };
}

let diagramSnapEnabled = true;
let diagramSnapStep = DIAGRAM_GRID_SIZE;

export function setDiagramSnapSettings(options: { snap?: boolean; size?: number }): void {
  if (options.snap !== undefined) {
    diagramSnapEnabled = options.snap;
  }
  if (options.size !== undefined && options.size >= 4) {
    diagramSnapStep = Math.round(options.size);
  }
}

export function snapDiagramCoord(value: number): number {
  if (!diagramSnapEnabled) {
    return Math.round(value);
  }
  const step = diagramSnapStep;
  return Math.round(value / step) * step;
}

export function snapDiagramBox(box: { x: number; y: number; width: number; height: number }): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const x2 = box.x + box.width;
  const y2 = box.y + box.height;
  const left = snapDiagramCoord(Math.min(box.x, x2));
  const top = snapDiagramCoord(Math.min(box.y, y2));
  const right = snapDiagramCoord(Math.max(box.x, x2));
  const bottom = snapDiagramCoord(Math.max(box.y, y2));
  return {
    x: left,
    y: top,
    width: Math.max(MIN_SHAPE_SIZE, right - left),
    height: Math.max(MIN_SHAPE_SIZE, bottom - top),
  };
}

export function isShapeKind(value: string): value is ShapeKind {
  return (SHAPE_KINDS as readonly string[]).includes(value);
}

export function normalizeDiagramColor(value: string, fallback: string): string {
  return COLOR_PATTERN.test(value) ? value.toUpperCase() : fallback;
}

export function mintDiagramPartId(prefix: 's' | 'c'): string {
  const hex = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  return `${prefix}${hex}`;
}

export function boxFromDrag(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): { x: number; y: number; width: number; height: number } {
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.abs(x1 - x0),
    height: Math.abs(y1 - y0),
  };
}

export function dragCreatesShape(width: number, height: number): boolean {
  return width >= MIN_SHAPE_SIZE && height >= MIN_SHAPE_SIZE;
}

export function createShape(canvas: DiagramCanvas, draft: ShapeDraft): DiagramCanvas {
  if (canvas.shapes.length >= MAX_SHAPES) {
    return canvas;
  }
  const width = clamp(Math.round(draft.width), MIN_SHAPE_SIZE, Math.min(MAX_SHAPE_EDGE, canvas.width));
  const height = clamp(Math.round(draft.height), MIN_SHAPE_SIZE, Math.min(MAX_SHAPE_EDGE, canvas.height));
  const x = clamp(Math.round(draft.x), 0, Math.max(0, canvas.width - width));
  const y = clamp(Math.round(draft.y), 0, Math.max(0, canvas.height - height));
  const requested = draft.id ?? mintDiagramPartId('s');
  const id = PART_ID_PATTERN.test(requested) && !canvas.shapes.some((shape) => shape.id === requested)
    ? requested
    : mintDiagramPartId('s');
  const shape: DiagramShape = {
    id,
    kind: draft.kind,
    x,
    y,
    width,
    height,
    text: (draft.text ?? '').slice(0, MAX_SHAPE_TEXT),
    fill: normalizeDiagramColor(draft.fill ?? DIAGRAM_FILL, DIAGRAM_FILL),
    stroke: normalizeDiagramColor(draft.stroke ?? DIAGRAM_STROKE, DIAGRAM_STROKE),
    textColor: normalizeDiagramColor(draft.textColor ?? DIAGRAM_TEXT, DIAGRAM_TEXT),
  };
  return { ...canvas, shapes: [...canvas.shapes, shape] };
}

export function moveShape(canvas: DiagramCanvas, id: string, x: number, y: number): DiagramCanvas {
  return mapShape(canvas, id, (shape) => ({
    ...shape,
    x: clamp(snapDiagramCoord(x), 0, Math.max(0, canvas.width - shape.width)),
    y: clamp(snapDiagramCoord(y), 0, Math.max(0, canvas.height - shape.height)),
  }));
}

export function resizeShape(
  canvas: DiagramCanvas,
  id: string,
  box: { x: number; y: number; width: number; height: number },
): DiagramCanvas {
  const snapped = snapDiagramBox(box);
  return mapShape(canvas, id, (shape) => {
    let x = snapped.x;
    let y = snapped.y;
    let width = snapped.width;
    let height = snapped.height;
    if (width < 0) {
      x += width;
      width = -width;
    }
    if (height < 0) {
      y += height;
      height = -height;
    }
    width = Math.max(MIN_SHAPE_SIZE, width);
    height = Math.max(MIN_SHAPE_SIZE, height);
    if (x < 0) {
      width += x;
      x = 0;
    }
    if (y < 0) {
      height += y;
      y = 0;
    }
    if (x + width > canvas.width) {
      width = canvas.width - x;
    }
    if (y + height > canvas.height) {
      height = canvas.height - y;
    }
    if (width < MIN_SHAPE_SIZE || height < MIN_SHAPE_SIZE) {
      return shape;
    }
    return { ...shape, x, y, width, height };
  });
}

export function deleteShape(canvas: DiagramCanvas, id: string): DiagramCanvas {
  return {
    ...canvas,
    shapes: canvas.shapes.filter((shape) => shape.id !== id),
    connectors: canvas.connectors.filter((connector) => connector.from !== id && connector.to !== id),
  };
}

export function deleteConnector(canvas: DiagramCanvas, id: string): DiagramCanvas {
  return {
    ...canvas,
    connectors: canvas.connectors.filter((connector) => connector.id !== id),
  };
}

export function connectShapes(
  canvas: DiagramCanvas,
  fromId: string,
  toId: string,
  options: {
    label?: string;
    stroke?: string;
    id?: string;
    strokeWidth?: number;
    arrow?: DiagramConnectorArrow;
  } = {},
): DiagramCanvas | null {
  if (fromId === toId) {
    return null;
  }
  if (canvas.connectors.length >= MAX_CONNECTORS) {
    return null;
  }
  const from = canvas.shapes.some((shape) => shape.id === fromId);
  const to = canvas.shapes.some((shape) => shape.id === toId);
  if (!from || !to) {
    return null;
  }
  const requested = options.id ?? mintDiagramPartId('c');
  const id = PART_ID_PATTERN.test(requested) && !canvas.connectors.some((connector) => connector.id === requested)
    ? requested
    : mintDiagramPartId('c');
  const connector: DiagramConnector = {
    id,
    from: fromId,
    to: toId,
    label: (options.label ?? '').slice(0, MAX_CONNECTOR_LABEL),
    stroke: normalizeDiagramColor(options.stroke ?? DIAGRAM_STROKE, DIAGRAM_STROKE),
    strokeWidth: options.strokeWidth ?? 2,
    arrow: options.arrow ?? 'end',
  };
  return { ...canvas, connectors: [...canvas.connectors, connector] };
}

export function setShapeText(canvas: DiagramCanvas, id: string, text: string): DiagramCanvas {
  return mapShape(canvas, id, (shape) => ({ ...shape, text: text.slice(0, MAX_SHAPE_TEXT) }));
}

export function setShapeColors(
  canvas: DiagramCanvas,
  id: string,
  colors: Partial<DiagramColors>,
): DiagramCanvas {
  return mapShape(canvas, id, (shape) => ({
    ...shape,
    fill: colors.fill === undefined ? shape.fill : normalizeDiagramColor(colors.fill, shape.fill),
    stroke: colors.stroke === undefined ? shape.stroke : normalizeDiagramColor(colors.stroke, shape.stroke),
    textColor: colors.textColor === undefined ? shape.textColor : normalizeDiagramColor(colors.textColor, shape.textColor),
  }));
}

export function setConnectorLabel(canvas: DiagramCanvas, id: string, label: string): DiagramCanvas {
  return mapConnector(canvas, id, (connector) => ({
    ...connector,
    label: label.slice(0, MAX_CONNECTOR_LABEL),
  }));
}

export function setConnectorStroke(canvas: DiagramCanvas, id: string, stroke: string): DiagramCanvas {
  return mapConnector(canvas, id, (connector) => ({
    ...connector,
    stroke: normalizeDiagramColor(stroke, connector.stroke),
  }));
}

export function setConnectorStyle(
  canvas: DiagramCanvas,
  id: string,
  patch: { strokeWidth?: number; arrow?: DiagramConnectorArrow },
): DiagramCanvas {
  return mapConnector(canvas, id, (connector) => ({
    ...connector,
    strokeWidth: patch.strokeWidth === undefined
      ? connector.strokeWidth
      : Math.min(6, Math.max(1, patch.strokeWidth)),
    arrow: patch.arrow === undefined ? connector.arrow : patch.arrow,
  }));
}

export function shapeAtPoint(canvas: DiagramCanvas, point: DiagramPoint): DiagramShape | null {
  for (let index = canvas.shapes.length - 1; index >= 0; index -= 1) {
    const shape = canvas.shapes[index];
    if (shape !== undefined && shapeContains(shape, point)) {
      return shape;
    }
  }
  return null;
}

export function connectorAtPoint(
  canvas: DiagramCanvas,
  point: DiagramPoint,
  slop = 8,
): DiagramConnector | null {
  for (let index = canvas.connectors.length - 1; index >= 0; index -= 1) {
    const connector = canvas.connectors[index];
    if (connector === undefined) {
      continue;
    }
    const geometry = connectorGeometry(canvas, connector);
    if (geometry !== null && distanceToSegment(point, geometry) <= slop) {
      return connector;
    }
  }
  return null;
}

export function connectorGeometry(
  canvas: DiagramCanvas,
  connector: DiagramConnector,
): ConnectorGeometry | null {
  const from = canvas.shapes.find((shape) => shape.id === connector.from);
  const to = canvas.shapes.find((shape) => shape.id === connector.to);
  if (from === undefined || to === undefined) {
    return null;
  }
  const start = shapeAnchor(from, shapeCenter(to));
  const end = shapeAnchor(to, shapeCenter(from));
  return {
    x1: start.x,
    y1: start.y,
    x2: end.x,
    y2: end.y,
    labelX: (start.x + end.x) / 2,
    labelY: (start.y + end.y) / 2,
  };
}

export function shapeOutline(shape: DiagramShape): ShapeOutline {
  switch (shape.kind) {
    case 'rectangle':
    case 'text':
      return { kind: 'rect', x: shape.x, y: shape.y, width: shape.width, height: shape.height, radius: 0 };
    case 'rounded-rect':
      return {
        kind: 'rect',
        x: shape.x,
        y: shape.y,
        width: shape.width,
        height: shape.height,
        radius: Math.min(16, shape.width / 4, shape.height / 4),
      };
    case 'ellipse':
      return {
        kind: 'ellipse',
        cx: shape.x + shape.width / 2,
        cy: shape.y + shape.height / 2,
        rx: shape.width / 2,
        ry: shape.height / 2,
      };
    case 'diamond':
      return { kind: 'polygon', points: diamondPoints(shape) };
    case 'parallelogram':
      return { kind: 'polygon', points: parallelogramPoints(shape) };
    case 'cylinder':
      return {
        kind: 'cylinder',
        x: shape.x,
        y: shape.y,
        width: shape.width,
        height: shape.height,
        cap: Math.max(4, Math.min(shape.height / 5, shape.width / 4, 18)),
      };
    default: {
      const unexpected: never = shape.kind;
      return unexpected;
    }
  }
}

export function shapeContains(shape: DiagramShape, point: DiagramPoint): boolean {
  const outline = shapeOutline(shape);
  switch (outline.kind) {
    case 'rect':
    case 'cylinder':
      return point.x >= shape.x && point.x <= shape.x + shape.width
        && point.y >= shape.y && point.y <= shape.y + shape.height;
    case 'ellipse': {
      if (outline.rx <= 0 || outline.ry <= 0) {
        return false;
      }
      const nx = (point.x - outline.cx) / outline.rx;
      const ny = (point.y - outline.cy) / outline.ry;
      return nx * nx + ny * ny <= 1;
    }
    case 'polygon':
      return pointInPolygon(point, outline.points);
    default: {
      const unexpected: never = outline;
      return unexpected;
    }
  }
}

export function parseDiagramCanvas(value: unknown): DiagramCanvas | null {
  if (!isRecord(value) || !Array.isArray(value.shapes) || !Array.isArray(value.connectors)) {
    return null;
  }
  const width = integerIn(value.width, DIAGRAM_CANVAS_MIN, DIAGRAM_CANVAS_MAX);
  const height = integerIn(value.height, DIAGRAM_CANVAS_MIN, DIAGRAM_CANVAS_MAX);
  if (width === null || height === null) {
    return null;
  }
  if (value.shapes.length > MAX_SHAPES || value.connectors.length > MAX_CONNECTORS) {
    return null;
  }
  const shapes: DiagramShape[] = [];
  const seen = new Set<string>();
  for (const entry of value.shapes) {
    const shape = parseShape(entry, width, height);
    if (shape === null || seen.has(shape.id)) {
      return null;
    }
    seen.add(shape.id);
    shapes.push(shape);
  }
  const connectors: DiagramConnector[] = [];
  for (const entry of value.connectors) {
    const connector = parseConnector(entry, seen);
    if (connector === null || seen.has(connector.id)) {
      return null;
    }
    seen.add(connector.id);
    connectors.push(connector);
  }
  return { width, height, shapes, connectors };
}

export function diagramCanvasToJson(canvas: DiagramCanvas): JsonObject {
  return {
    width: canvas.width,
    height: canvas.height,
    shapes: canvas.shapes.map((shape) => ({
      id: shape.id,
      kind: shape.kind,
      x: shape.x,
      y: shape.y,
      width: shape.width,
      height: shape.height,
      text: shape.text,
      fill: shape.fill,
      stroke: shape.stroke,
      textColor: shape.textColor,
    })),
    connectors: canvas.connectors.map((connector) => ({
      id: connector.id,
      from: connector.from,
      to: connector.to,
      label: connector.label,
      stroke: connector.stroke,
      strokeWidth: connector.strokeWidth ?? 2,
      arrow: connector.arrow ?? 'end',
    })),
  };
}

export function diagramCanvasesEqual(left: DiagramCanvas | null, right: DiagramCanvas | null): boolean {
  if (left === right) {
    return true;
  }
  if (left === null || right === null) {
    return false;
  }
  return JSON.stringify(diagramCanvasToJson(left)) === JSON.stringify(diagramCanvasToJson(right));
}

function mapShape(
  canvas: DiagramCanvas,
  id: string,
  update: (shape: DiagramShape) => DiagramShape,
): DiagramCanvas {
  if (!canvas.shapes.some((shape) => shape.id === id)) {
    return canvas;
  }
  return {
    ...canvas,
    shapes: canvas.shapes.map((shape) => (shape.id === id ? update(shape) : shape)),
  };
}

function mapConnector(
  canvas: DiagramCanvas,
  id: string,
  update: (connector: DiagramConnector) => DiagramConnector,
): DiagramCanvas {
  if (!canvas.connectors.some((connector) => connector.id === id)) {
    return canvas;
  }
  return {
    ...canvas,
    connectors: canvas.connectors.map((connector) => (connector.id === id ? update(connector) : connector)),
  };
}

function shapeCenter(shape: DiagramShape): DiagramPoint {
  return { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 };
}

function shapeAnchor(shape: DiagramShape, toward: DiagramPoint): DiagramPoint {
  const outline = shapeOutline(shape);
  switch (outline.kind) {
    case 'ellipse':
      return ellipseAnchor(outline, toward);
    case 'polygon':
      return polygonAnchor(shapeCenter(shape), toward, outline.points);
    case 'rect':
    case 'cylinder':
      return boxAnchor(shape, toward);
    default: {
      const unexpected: never = outline;
      return unexpected;
    }
  }
}

function boxAnchor(shape: DiagramShape, toward: DiagramPoint): DiagramPoint {
  const cx = shape.x + shape.width / 2;
  const cy = shape.y + shape.height / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  if (dx === 0 && dy === 0) {
    return { x: cx, y: cy };
  }
  const tx = dx === 0 ? Number.POSITIVE_INFINITY : (shape.width / 2) / Math.abs(dx);
  const ty = dy === 0 ? Number.POSITIVE_INFINITY : (shape.height / 2) / Math.abs(dy);
  const t = Math.min(tx, ty);
  return { x: cx + dx * t, y: cy + dy * t };
}

function ellipseAnchor(
  outline: { cx: number; cy: number; rx: number; ry: number },
  toward: DiagramPoint,
): DiagramPoint {
  const dx = toward.x - outline.cx;
  const dy = toward.y - outline.cy;
  const denom = Math.hypot(dx / outline.rx, dy / outline.ry);
  if (denom === 0 || outline.rx <= 0 || outline.ry <= 0) {
    return { x: outline.cx, y: outline.cy };
  }
  const scale = 1 / denom;
  return { x: outline.cx + dx * scale, y: outline.cy + dy * scale };
}

function polygonAnchor(origin: DiagramPoint, toward: DiagramPoint, points: DiagramPoint[]): DiagramPoint {
  const dx = toward.x - origin.x;
  const dy = toward.y - origin.y;
  if ((dx === 0 && dy === 0) || points.length < 3) {
    return origin;
  }
  let bestT = Number.POSITIVE_INFINITY;
  let best: DiagramPoint | null = null;
  for (let index = 0; index < points.length; index += 1) {
    const start = points[index];
    const end = points[(index + 1) % points.length];
    if (start === undefined || end === undefined) {
      continue;
    }
    const hit = raySegment(origin, dx, dy, start, end);
    if (hit !== null && hit.t > 1e-6 && hit.t < bestT) {
      bestT = hit.t;
      best = hit.point;
    }
  }
  return best ?? origin;
}

function raySegment(
  origin: DiagramPoint,
  dx: number,
  dy: number,
  start: DiagramPoint,
  end: DiagramPoint,
): { t: number; point: DiagramPoint } | null {
  const ex = end.x - start.x;
  const ey = end.y - start.y;
  const det = dx * ey - dy * ex;
  if (Math.abs(det) < 1e-9) {
    return null;
  }
  const t = ((start.x - origin.x) * ey - (start.y - origin.y) * ex) / det;
  const u = ((start.x - origin.x) * dy - (start.y - origin.y) * dx) / det;
  if (t < 0 || u < 0 || u > 1) {
    return null;
  }
  return { t, point: { x: origin.x + dx * t, y: origin.y + dy * t } };
}

function diamondPoints(shape: DiagramShape): DiagramPoint[] {
  const cx = shape.x + shape.width / 2;
  const cy = shape.y + shape.height / 2;
  return [
    { x: cx, y: shape.y },
    { x: shape.x + shape.width, y: cy },
    { x: cx, y: shape.y + shape.height },
    { x: shape.x, y: cy },
  ];
}

function parallelogramPoints(shape: DiagramShape): DiagramPoint[] {
  const skew = Math.min(shape.width * 0.22, shape.width / 3);
  return [
    { x: shape.x + skew, y: shape.y },
    { x: shape.x + shape.width, y: shape.y },
    { x: shape.x + shape.width - skew, y: shape.y + shape.height },
    { x: shape.x, y: shape.y + shape.height },
  ];
}

function pointInPolygon(point: DiagramPoint, polygon: DiagramPoint[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const current = polygon[index];
    const prior = polygon[previous];
    if (current === undefined || prior === undefined) {
      continue;
    }
    const crosses = (current.y > point.y) !== (prior.y > point.y)
      && point.x < ((prior.x - current.x) * (point.y - current.y)) / (prior.y - current.y) + current.x;
    if (crosses) {
      inside = !inside;
    }
  }
  return inside;
}

function distanceToSegment(point: DiagramPoint, segment: ConnectorGeometry): number {
  const dx = segment.x2 - segment.x1;
  const dy = segment.y2 - segment.y1;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) {
    return Math.hypot(point.x - segment.x1, point.y - segment.y1);
  }
  const t = clamp(((point.x - segment.x1) * dx + (point.y - segment.y1) * dy) / lengthSq, 0, 1);
  return Math.hypot(point.x - (segment.x1 + t * dx), point.y - (segment.y1 + t * dy));
}

function parseShape(value: unknown, canvasWidth: number, canvasHeight: number): DiagramShape | null {
  if (!isRecord(value) || typeof value.kind !== 'string' || !isShapeKind(value.kind)) {
    return null;
  }
  if (typeof value.id !== 'string' || !PART_ID_PATTERN.test(value.id)) {
    return null;
  }
  const x = integerIn(value.x, 0, MAX_SHAPE_EDGE);
  const y = integerIn(value.y, 0, MAX_SHAPE_EDGE);
  const width = integerIn(value.width, MIN_SHAPE_SIZE, MAX_SHAPE_EDGE);
  const height = integerIn(value.height, MIN_SHAPE_SIZE, MAX_SHAPE_EDGE);
  if (x === null || y === null || width === null || height === null) {
    return null;
  }
  if (x + width > canvasWidth || y + height > canvasHeight) {
    return null;
  }
  if (typeof value.text !== 'string' || value.text.length > MAX_SHAPE_TEXT) {
    return null;
  }
  const fill = colorOrNull(value.fill);
  const stroke = colorOrNull(value.stroke);
  const textColor = colorOrNull(value.textColor);
  if (fill === null || stroke === null || textColor === null) {
    return null;
  }
  return { id: value.id, kind: value.kind, x, y, width, height, text: value.text, fill, stroke, textColor };
}

function parseConnector(value: unknown, shapeIds: ReadonlySet<string>): DiagramConnector | null {
  if (!isRecord(value)) {
    return null;
  }
  if (typeof value.id !== 'string' || !PART_ID_PATTERN.test(value.id)) {
    return null;
  }
  if (typeof value.from !== 'string' || typeof value.to !== 'string' || value.from === value.to) {
    return null;
  }
  if (!shapeIds.has(value.from) || !shapeIds.has(value.to)) {
    return null;
  }
  if (typeof value.label !== 'string' || value.label.length > MAX_CONNECTOR_LABEL) {
    return null;
  }
  const stroke = colorOrNull(value.stroke);
  if (stroke === null) {
    return null;
  }
  const strokeWidth = typeof value.strokeWidth === 'number' && value.strokeWidth >= 1 && value.strokeWidth <= 6
    ? value.strokeWidth
    : 2;
  const arrowRaw = value.arrow;
  const arrow: DiagramConnectorArrow = arrowRaw === 'none' || arrowRaw === 'start' || arrowRaw === 'both'
    ? arrowRaw
    : 'end';
  return { id: value.id, from: value.from, to: value.to, label: value.label, stroke, strokeWidth, arrow };
}

function colorOrNull(value: unknown): string | null {
  return typeof value === 'string' && COLOR_PATTERN.test(value) ? value.toUpperCase() : null;
}

function integerIn(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    return null;
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
