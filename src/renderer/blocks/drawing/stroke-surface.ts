import type { Point, Stroke } from '../../../shared/schema/types.js';
import {
  appendPoint,
  effectiveStrokeWidth,
  PEN_WIDTHS,
  strokeIndicesAlongPath,
  type DrawingTool,
  type PenWidthKey,
} from '../../../shared/drawing/strokes.js';
import { isHighlighterStroke } from '../../../shared/drawing/strokes.js';
import { renderStrokeElement, strokeSvgAttributes, type StrokeRenderOptions } from '../../../shared/drawing/render.js';
import { pageThemeIsDark } from '../../../shared/drawing/colors.js';

function pointerPressure(event: PointerEvent): number | undefined {
  if (event.pointerType === 'mouse') {
    return undefined;
  }
  return event.pressure;
}

/** Map a screen point through a CTM, including CSS rotation and flips. */
export function mapClientThroughCtm(
  clientX: number,
  clientY: number,
  ctm: { a: number; b: number; c: number; d: number; e: number; f: number; inverse: () => { a: number; b: number; c: number; d: number; e: number; f: number } },
): Point {
  const inverse = ctm.inverse();
  return {
    x: inverse.a * clientX + inverse.c * clientY + inverse.e,
    y: inverse.b * clientX + inverse.d * clientY + inverse.f,
  };
}

export function clientToLocalSvg(svg: SVGSVGElement, clientX: number, clientY: number): Point {
  const ctm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
  if (ctm !== null && typeof ctm.inverse === 'function') {
    try {
      return mapClientThroughCtm(clientX, clientY, ctm);
    } catch {
      // Fall through to the untransformed box when the matrix is not invertible.
    }
  }
  const rect = svg.getBoundingClientRect();
  const viewBox = svg.viewBox.baseVal;
  const width = viewBox.width > 0 ? viewBox.width : rect.width;
  const height = viewBox.height > 0 ? viewBox.height : rect.height;
  const scaleX = width / Math.max(rect.width, 1);
  const scaleY = height / Math.max(rect.height, 1);
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY,
  };
}

function lineStroke(start: Point, end: Point, color: string, width: number): Stroke {
  return { points: [start, end], width, color };
}

function toolWidth(state: StrokeSurfaceToolState): number {
  return state.width ?? PEN_WIDTHS[state.widthKey];
}

function newStroke(state: StrokeSurfaceToolState, points: Point[], width: number): Stroke {
  const stroke: Stroke = { points, width, color: state.color };
  if (state.tool === 'highlighter') {
    stroke.highlighter = true;
  }
  return stroke;
}

export interface StrokeSurfaceToolState {
  tool: DrawingTool;
  color: string;
  widthKey: PenWidthKey;
  /** Stroke width in document units; wins over widthKey when set. */
  width?: number;
}

export interface StrokeSurfaceModel {
  width: number;
  height: number;
  strokes: Stroke[];
}

export interface StrokeSurfaceOptions {
  surface: HTMLElement;
  svg: SVGSVGElement;
  liveLayer: SVGGElement;
  getLayer: () => StrokeSurfaceModel | null;
  onCommit: (strokes: Stroke[]) => void;
  getToolState: () => StrokeSurfaceToolState;
  onPopoverClose?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  enabled?: () => boolean;
  getRenderOptions?: () => StrokeRenderOptions;
}

export function bindStrokeSurface(options: StrokeSurfaceOptions): () => void {
  const {
    surface, svg, liveLayer, getLayer, onCommit, getToolState, onPopoverClose, onUndo, onRedo, getRenderOptions,
  } = options;
  let pointerId: number | null = null;
  let activeStroke: Stroke | null = null;
  let lineStart: Point | null = null;
  let erased: Set<number> | null = null;
  let eraserLast: Point | null = null;

  const hideErased = (indices: readonly number[]): void => {
    for (const index of indices) {
      svg.querySelector(`[data-stroke-index="${index}"]`)?.setAttribute('visibility', 'hidden');
    }
  };

  const isDark = (): boolean => pageThemeIsDark(surface.ownerDocument);

  const renderLiveStroke = (): void => {
    liveLayer.replaceChildren();
    if (activeStroke !== null && activeStroke.points.length > 0) {
      const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      const renderOptions = getRenderOptions?.() ?? { darkTheme: isDark() };
      const attrs = strokeSvgAttributes(activeStroke, renderOptions);
      for (const [key, value] of Object.entries(attrs)) {
        poly.setAttribute(key, value);
      }
      liveLayer.append(poly);
    }
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (options.enabled !== undefined && !options.enabled()) {
      return;
    }
    if (event.button !== 0) {
      return;
    }
    const layer = getLayer();
    if (layer === null) {
      return;
    }
    onPopoverClose?.();
    event.preventDefault();
    surface.setPointerCapture(event.pointerId);
    pointerId = event.pointerId;
    const toolState = getToolState();
    const local = clientToLocalSvg(svg, event.clientX, event.clientY);

    if (toolState.tool === 'eraser') {
      erased = new Set<number>();
      eraserLast = local;
      const hits = strokeIndicesAlongPath(layer.strokes, local, local);
      hits.forEach((index) => erased!.add(index));
      hideErased(hits);
      return;
    }

    if (toolState.tool === 'line') {
      lineStart = local;
      activeStroke = lineStroke(local, local, toolState.color, toolWidth(toolState));
      renderLiveStroke();
      return;
    }

    const width = effectiveStrokeWidth(
      { points: [local], width: toolWidth(toolState), color: toolState.color },
      pointerPressure(event),
    );
    activeStroke = newStroke(toolState, [local], width);
    renderLiveStroke();
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (pointerId !== event.pointerId) {
      return;
    }
    const layer = getLayer();
    if (layer !== null && erased !== null && eraserLast !== null) {
      const here = clientToLocalSvg(svg, event.clientX, event.clientY);
      const hits = strokeIndicesAlongPath(layer.strokes, eraserLast, here).filter((index) => !erased!.has(index));
      hits.forEach((index) => erased!.add(index));
      hideErased(hits);
      eraserLast = here;
      return;
    }
    if (layer === null || activeStroke === null) {
      return;
    }
    const toolState = getToolState();
    const local = clientToLocalSvg(svg, event.clientX, event.clientY);
    if (toolState.tool === 'line' && lineStart !== null) {
      activeStroke = lineStroke(lineStart, local, toolState.color, toolWidth(toolState));
      renderLiveStroke();
      return;
    }
    const width = effectiveStrokeWidth(activeStroke, pointerPressure(event));
    activeStroke = {
      ...activeStroke,
      width,
      points: appendPoint(activeStroke.points, local, layer.width, layer.height),
    };
    renderLiveStroke();
  };

  const finishStroke = (event: PointerEvent): void => {
    if (pointerId !== event.pointerId) {
      return;
    }
    const layer = getLayer();
    if (layer === null) {
      return;
    }
    surface.releasePointerCapture(event.pointerId);
    pointerId = null;
    if (erased !== null) {
      const removed = erased;
      erased = null;
      eraserLast = null;
      if (removed.size > 0) {
        onCommit(layer.strokes.filter((_, index) => !removed.has(index)));
      }
      return;
    }
    if (activeStroke === null) {
      return;
    }
    const stroke = activeStroke;
    activeStroke = null;
    lineStart = null;
    liveLayer.replaceChildren();
    if (stroke.points.length >= 2) {
      onCommit([...layer.strokes, stroke]);
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'z' && (event.ctrlKey || event.metaKey) && !event.shiftKey) {
      event.preventDefault();
      onUndo?.();
    }
    if (event.key === 'z' && (event.ctrlKey || event.metaKey) && event.shiftKey) {
      event.preventDefault();
      onRedo?.();
    }
  };

  surface.addEventListener('pointerdown', onPointerDown);
  surface.addEventListener('pointermove', onPointerMove);
  surface.addEventListener('pointerup', finishStroke);
  surface.addEventListener('pointercancel', finishStroke);
  surface.addEventListener('keydown', onKeyDown);

  return () => {
    surface.removeEventListener('pointerdown', onPointerDown);
    surface.removeEventListener('pointermove', onPointerMove);
    surface.removeEventListener('pointerup', finishStroke);
    surface.removeEventListener('pointercancel', finishStroke);
    surface.removeEventListener('keydown', onKeyDown);
  };
}

export function paintStrokeLayer(
  doc: Document,
  svg: SVGSVGElement,
  layer: StrokeSurfaceModel,
  liveLayer: SVGGElement,
  renderOptions?: StrokeRenderOptions,
): void {
  const options = renderOptions ?? { darkTheme: pageThemeIsDark(doc) };
  while (svg.childNodes.length > 0 && svg.firstChild !== liveLayer) {
    svg.removeChild(svg.firstChild!);
  }
  const strokeLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  for (const highlighterPass of [true, false]) {
    layer.strokes.forEach((stroke, index) => {
      if (isHighlighterStroke(stroke) === highlighterPass) {
        strokeLayer.append(renderStrokeElement(doc, stroke, index, options));
      }
    });
  }
  svg.insertBefore(strokeLayer, liveLayer);
  svg.setAttribute('viewBox', `0 0 ${layer.width} ${layer.height}`);
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.setAttribute('preserveAspectRatio', 'none');
}