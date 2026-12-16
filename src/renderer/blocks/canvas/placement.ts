import { canvasItemBounds, type CanvasBlockBody, type CanvasImageObject, type CanvasObject, type CanvasSignatureObject } from '../../../shared/canvas/model.js';
import { newBlockId } from '../../editor/block-id.js';
import { DEFAULT_SIGNATURE_WIDTH } from '../signature/document.js';

/** Inserted pictures stay at their pixel size until they would pass half the canvas width. */
export const CANVAS_IMAGE_WIDTH_FRACTION = 0.5;

/** Gap kept between a newly placed picture and the canvas edge or another object. */
export const CANVAS_PLACE_MARGIN = 16;

const SIGNATURE_ASPECT = 0.35;

export interface CanvasPixelSize {
  pixelWidth: number;
  pixelHeight: number;
  sha256: string;
}

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface CanvasRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export function fittedCanvasImageSize(
  canvas: { width: number; height: number },
  pixels: { pixelWidth: number; pixelHeight: number },
): { width: number; height: number } {
  const naturalW = Math.max(1, Math.round(pixels.pixelWidth));
  const naturalH = Math.max(1, Math.round(pixels.pixelHeight));
  const maxW = Math.max(1, Math.round(canvas.width * CANVAS_IMAGE_WIDTH_FRACTION));
  const maxH = Math.max(1, Math.round(canvas.height));
  const scale = Math.min(1, maxW / naturalW, maxH / naturalH);
  return {
    width: Math.max(1, Math.round(naturalW * scale)),
    height: Math.max(1, Math.round(naturalH * scale)),
  };
}

export function clampBoxOrigin(
  x: number,
  y: number,
  width: number,
  height: number,
  canvas: { width: number; height: number },
): { x: number; y: number } {
  const maxX = Math.max(0, canvas.width - width);
  const maxY = Math.max(0, canvas.height - height);
  return {
    x: Math.min(maxX, Math.max(0, Math.round(x))),
    y: Math.min(maxY, Math.max(0, Math.round(y))),
  };
}

function placeBox(
  canvas: { width: number; height: number },
  width: number,
  height: number,
  center: CanvasPoint,
): { x: number; y: number } {
  return clampBoxOrigin(center.x - width / 2, center.y - height / 2, width, height, canvas);
}

function boxesSeparated(
  left: { x: number; y: number; width: number; height: number },
  right: { x: number; y: number; width: number; height: number },
  gap: number,
): boolean {
  return left.x + left.width + gap <= right.x
    || right.x + right.width + gap <= left.x
    || left.y + left.height + gap <= right.y
    || right.y + right.height + gap <= left.y;
}

function placementBounds(object: CanvasObject): { x: number; y: number; width: number; height: number } {
  const bounds = canvasItemBounds(object);
  if (object.kind === 'signature' && (bounds.width < 8 || bounds.height < 8)) {
    return {
      x: bounds.x,
      y: bounds.y,
      width: Math.max(bounds.width, 180),
      height: Math.max(bounds.height, 64),
    };
  }
  return bounds;
}

/** First spot from the top-left that keeps `gap` clear of existing objects. */
export function firstFreeCanvasOrigin(
  canvas: { width: number; height: number },
  width: number,
  height: number,
  objects: readonly CanvasObject[],
  gap = CANVAS_PLACE_MARGIN,
): { x: number; y: number } {
  const occupied = objects.map((object) => placementBounds(object));
  const fits = (x: number, y: number, need: number): boolean => (
    occupied.every((item) => boxesSeparated({ x, y, width, height }, item, need))
  );
  if (occupied.length === 0) {
    return { x: Math.min(gap, Math.max(0, canvas.width - width)), y: Math.min(gap, Math.max(0, canvas.height - height)) };
  }
  const maxX = Math.max(0, canvas.width - width);
  const maxY = Math.max(0, canvas.height - height);
  const edge = Math.min(gap, maxX, maxY);
  const step = 8;
  for (let y = edge; y <= maxY; y += step) {
    for (let x = edge; x <= maxX; x += step) {
      if (fits(x, y, gap)) {
        return { x, y };
      }
    }
  }
  for (let y = 0; y <= maxY; y += step) {
    for (let x = 0; x <= maxX; x += step) {
      if (fits(x, y, 0)) {
        return { x, y };
      }
    }
  }
  const bottom = occupied.reduce((max, item) => Math.max(max, item.y + item.height), 0);
  const below = { x: Math.min(gap, Math.max(0, canvas.width - width)), y: Math.ceil(bottom + gap) };
  if (fits(below.x, below.y, gap)) {
    return below;
  }
  const right = occupied.reduce((max, item) => Math.max(max, item.x + item.width), 0);
  return { x: Math.ceil(right + gap), y: Math.min(gap, Math.max(0, canvas.height - height)) };
}

export function canvasImageObject(
  canvas: { width: number; height: number; objects?: readonly CanvasObject[] },
  asset: CanvasPixelSize,
  at?: CanvasPoint,
): CanvasImageObject {
  const size = fittedCanvasImageSize(canvas, asset);
  const origin = at === undefined
    ? firstFreeCanvasOrigin(canvas, size.width, size.height, canvas.objects ?? [])
    : placeBox(canvas, size.width, size.height, at);
  return {
    kind: 'image',
    id: newBlockId(),
    x: origin.x,
    y: origin.y,
    width: size.width,
    height: size.height,
    sha256: asset.sha256,
    alt: '',
  };
}

export function canvasSignatureObject(
  canvas: { width: number; height: number; objects?: readonly CanvasObject[] },
  asset: CanvasPixelSize,
  center?: CanvasPoint,
): CanvasSignatureObject {
  const aspect = asset.pixelWidth > 0 && asset.pixelHeight > 0
    ? asset.pixelHeight / asset.pixelWidth
    : SIGNATURE_ASPECT;
  let width = Math.min(
    Math.round(DEFAULT_SIGNATURE_WIDTH * 96),
    Math.max(1, Math.round(canvas.width * CANVAS_IMAGE_WIDTH_FRACTION)),
  );
  let height = Math.max(1, Math.round(width * aspect));
  if (height > canvas.height) {
    height = Math.max(1, Math.round(canvas.height));
    width = Math.max(1, Math.round(height / aspect));
  }
  if (width > canvas.width) {
    width = Math.max(1, Math.round(canvas.width));
    height = Math.max(1, Math.round(width * aspect));
  }
  const origin = center === undefined
    ? firstFreeCanvasOrigin(canvas, width, height, canvas.objects ?? [])
    : placeBox(canvas, width, height, center);
  return {
    kind: 'signature',
    id: newBlockId(),
    x: origin.x,
    y: origin.y,
    width,
    height,
    sha256: asset.sha256,
  };
}

/** Centre of the canvas area currently inside the page scroller, in canvas pixels. */
export function visibleCanvasCenter(
  stage: CanvasRect,
  viewport: { left: number; top: number; right: number; bottom: number },
  canvas: { width: number; height: number },
): CanvasPoint {
  if (stage.width <= 0 || stage.height <= 0 || canvas.width <= 0 || canvas.height <= 0) {
    return { x: canvas.width / 2, y: canvas.height / 2 };
  }
  const left = Math.max(stage.left, viewport.left);
  const right = Math.min(stage.right, viewport.right);
  const top = Math.max(stage.top, viewport.top);
  const bottom = Math.min(stage.bottom, viewport.bottom);
  const cx = right > left ? (left + right) / 2 : stage.left + stage.width / 2;
  const cy = bottom > top ? (top + bottom) / 2 : stage.top + stage.height / 2;
  return {
    x: Math.min(canvas.width, Math.max(0, ((cx - stage.left) / stage.width) * canvas.width)),
    y: Math.min(canvas.height, Math.max(0, ((cy - stage.top) / stage.height) * canvas.height)),
  };
}

function round(value: number): number {
  return Math.round(value);
}

function translateObject(object: CanvasObject, dx: number, dy: number): CanvasObject {
  if (object.kind === 'stroke') {
    return {
      ...object,
      points: object.points.map((point) => ({ x: round(point.x + dx), y: round(point.y + dy) })),
    };
  }
  if (object.kind === 'connector') {
    return {
      ...object,
      x1: round(object.x1 + dx),
      y1: round(object.y1 + dy),
      x2: round(object.x2 + dx),
      y2: round(object.y2 + dy),
    };
  }
  return {
    ...object,
    x: round(object.x + dx),
    y: round(object.y + dy),
  };
}

function clampMovedObject(object: CanvasObject, canvas: { width: number; height: number }): CanvasObject {
  switch (object.kind) {
    case 'stroke':
    case 'connector':
      return object;
    case 'image':
    case 'signature':
    case 'shape':
    case 'text': {
      const origin = clampBoxOrigin(object.x, object.y, object.width, object.height, canvas);
      return { ...object, x: origin.x, y: origin.y };
    }
    default: {
      const unexpected: never = object;
      return unexpected;
    }
  }
}

/** Move one object. Boxed objects stay inside the canvas. Canvas width and height are unchanged. */
export function moveCanvasObject(
  object: CanvasObject,
  dx: number,
  dy: number,
  canvas: { width: number; height: number },
): CanvasObject {
  return clampMovedObject(translateObject(object, dx, dy), canvas);
}

export function commitCanvasMove(body: CanvasBlockBody, id: string, dx: number, dy: number): CanvasBlockBody {
  return {
    ...body,
    width: body.width,
    height: body.height,
    objects: body.objects.map((object) => (
      object.id === id ? moveCanvasObject(object, dx, dy, body) : object
    )),
  };
}

export function addCanvasObject<T extends CanvasBlockBody>(body: T, object: CanvasObject): T {
  const bounds = canvasItemBounds(object);
  return {
    ...body,
    width: Math.max(body.width, Math.ceil(bounds.x + bounds.width)),
    height: Math.max(body.height, Math.ceil(bounds.y + bounds.height)),
    objects: [...body.objects, object],
  };
}
