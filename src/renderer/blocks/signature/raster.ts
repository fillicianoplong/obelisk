const PX_PER_IN = 96;
const STROKE_COLOR = '#000000';
export const SIGNATURE_EXPORT_PADDING_CSS = 8;
export const SIGNATURE_PAD_HEIGHT_CSS = 144;

export interface SignatureStrokePoint {
  x: number;
  y: number;
}

export interface SignatureStroke {
  points: SignatureStrokePoint[];
  width: number;
}

export interface SignaturePadSize {
  width: number;
  height: number;
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    canvas.toBlob(async (blob) => {
      if (blob === null) {
        resolve(null);
        return;
      }
      const buffer = await blob.arrayBuffer();
      resolve(new Uint8Array(buffer));
    }, 'image/png');
  });
}

export function signatureInkCropBounds(
  strokes: readonly SignatureStroke[],
  padWidth: number,
  padHeight: number,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = padWidth;
  let minY = padHeight;
  let maxX = 0;
  let maxY = 0;
  let any = false;
  for (const stroke of strokes) {
    if (stroke.points.length < 2) {
      continue;
    }
    any = true;
    const radius = stroke.width / 2;
    for (const point of stroke.points) {
      minX = Math.min(minX, point.x - radius);
      minY = Math.min(minY, point.y - radius);
      maxX = Math.max(maxX, point.x + radius);
      maxY = Math.max(maxY, point.y + radius);
    }
  }
  if (!any) {
    return null;
  }
  const pad = SIGNATURE_EXPORT_PADDING_CSS;
  return {
    minX: Math.max(0, minX - pad),
    minY: Math.max(0, minY - pad),
    maxX: Math.min(padWidth, maxX + pad),
    maxY: Math.min(padHeight, maxY + pad),
  };
}

function paintStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: readonly SignatureStroke[],
  padWidth: number,
  padHeight: number,
): void {
  ctx.clearRect(0, 0, padWidth, padHeight);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = STROKE_COLOR;
  for (const stroke of strokes) {
    if (stroke.points.length < 2) {
      continue;
    }
    ctx.lineWidth = stroke.width;
    ctx.beginPath();
    const first = stroke.points[0];
    if (!first) {
      continue;
    }
    ctx.moveTo(first.x, first.y);
    for (let index = 1; index < stroke.points.length; index += 1) {
      const point = stroke.points[index];
      if (point) {
        ctx.lineTo(point.x, point.y);
      }
    }
    ctx.stroke();
  }
}

async function cropCanvasToBlob(
  source: HTMLCanvasElement,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  dpr: number,
): Promise<Uint8Array | null> {
  const cropWidthCss = Math.max(1, bounds.maxX - bounds.minX);
  const cropHeightCss = Math.max(1, bounds.maxY - bounds.minY);
  const crop = document.createElement('canvas');
  crop.width = Math.max(1, Math.round(cropWidthCss * dpr));
  crop.height = Math.max(1, Math.round(cropHeightCss * dpr));
  const ctx = crop.getContext('2d');
  if (ctx === null) {
    return null;
  }
  ctx.drawImage(
    source,
    bounds.minX * dpr,
    bounds.minY * dpr,
    cropWidthCss * dpr,
    cropHeightCss * dpr,
    0,
    0,
    crop.width,
    crop.height,
  );
  return canvasBlob(crop);
}

export async function pngFromStrokes(
  strokes: readonly SignatureStroke[],
  pad: SignaturePadSize,
  devicePixelRatio = globalThis.devicePixelRatio ?? 1,
): Promise<Uint8Array | null> {
  const bounds = signatureInkCropBounds(strokes, pad.width, pad.height);
  if (bounds === null) {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(pad.width * devicePixelRatio);
  canvas.height = Math.round(pad.height * devicePixelRatio);
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    return null;
  }
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  paintStrokes(ctx, strokes, pad.width, pad.height);
  return cropCanvasToBlob(canvas, bounds, devicePixelRatio);
}

export async function pngFromTypedText(
  text: string,
  pad: SignaturePadSize,
  devicePixelRatio = globalThis.devicePixelRatio ?? 1,
): Promise<Uint8Array | null> {
  const trimmed = text.trim();
  if (trimmed.length < 1) {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(pad.width * devicePixelRatio);
  canvas.height = Math.round(pad.height * devicePixelRatio);
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    return null;
  }
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  ctx.clearRect(0, 0, pad.width, pad.height);
  ctx.fillStyle = STROKE_COLOR;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  let size = 64;
  ctx.font = `${size}px "Dancing Script"`;
  while (size > 18 && ctx.measureText(trimmed).width > pad.width - 40) {
    size -= 2;
    ctx.font = `${size}px "Dancing Script"`;
  }
  const metrics = ctx.measureText(trimmed);
  const textWidth = metrics.width;
  const ascent = metrics.actualBoundingBoxAscent ?? size * 0.7;
  const descent = metrics.actualBoundingBoxDescent ?? size * 0.3;
  const centerY = pad.height / 2;
  const minY = Math.max(0, centerY - ascent - SIGNATURE_EXPORT_PADDING_CSS);
  const maxY = Math.min(pad.height, centerY + descent + SIGNATURE_EXPORT_PADDING_CSS);
  const minX = Math.max(0, pad.width / 2 - textWidth / 2 - SIGNATURE_EXPORT_PADDING_CSS);
  const maxX = Math.min(pad.width, pad.width / 2 + textWidth / 2 + SIGNATURE_EXPORT_PADDING_CSS);
  ctx.fillText(trimmed, pad.width / 2, centerY);
  return cropCanvasToBlob(canvas, { minX, minY, maxX, maxY }, devicePixelRatio);
}

export function defaultSignatureWidth(padWidthCss = 480): number {
  return Math.round((padWidthCss / PX_PER_IN) * 1000) / 1000;
}