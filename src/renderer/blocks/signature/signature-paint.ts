import { strokeDisplayColor } from '../../../shared/drawing/colors.js';
import {
  DEFAULT_HIGHLIGHTER_COLOR,
  DEFAULT_INK,
  PEN_WIDTHS,
  type PenWidthKey,
} from '../../../shared/drawing/strokes.js';
import type { SignatureStroke } from './raster.js';

export type SignatureInkTool = 'pen' | 'highlighter';

export interface SignatureInkState {
  tool: SignatureInkTool;
  color: string;
  widthKey: PenWidthKey;
  width?: number;
}

function inkWidth(state: SignatureInkState): number {
  return state.width ?? PEN_WIDTHS[state.widthKey];
}

export function signatureStrokeForTool(
  state: SignatureInkState,
  point: SignatureStroke['points'][number],
): SignatureStroke {
  const width = inkWidth(state);
  if (state.tool === 'highlighter') {
    return {
      points: [point],
      width,
      color: state.color || DEFAULT_HIGHLIGHTER_COLOR,
      highlighter: true,
    };
  }
  return {
    points: [point],
    width,
    color: state.color || DEFAULT_INK,
  };
}

function strokeInkStored(stroke: SignatureStroke): string {
  if (stroke.highlighter === true) {
    return stroke.color ?? DEFAULT_HIGHLIGHTER_COLOR;
  }
  return stroke.color ?? DEFAULT_INK;
}

export interface SignaturePaintOptions {
  /** When true, map stored document colours to on-screen variants (dark page). */
  darkTheme?: boolean;
}

function isHighlighterStroke(stroke: SignatureStroke): boolean {
  return stroke.highlighter === true;
}

/** Canvas painting for signature pads (dialog and inline composer). */
export function paintSignatureStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: readonly SignatureStroke[],
  padWidth: number,
  padHeight: number,
  options: SignaturePaintOptions = {},
): void {
  const darkTheme = options.darkTheme === true;
  ctx.clearRect(0, 0, padWidth, padHeight);
  ctx.lineJoin = 'round';
  for (const highlighterPass of [true, false]) {
    for (const stroke of strokes) {
      if (isHighlighterStroke(stroke) !== highlighterPass || stroke.points.length < 2) {
        continue;
      }
      const highlighter = isHighlighterStroke(stroke);
      ctx.save();
      ctx.globalAlpha = highlighter ? 0.4 : 1;
      if (highlighter) {
        ctx.globalCompositeOperation = 'multiply';
      }
      ctx.lineCap = highlighter ? 'butt' : 'round';
      ctx.strokeStyle = strokeDisplayColor(strokeInkStored(stroke), darkTheme);
      ctx.lineWidth = stroke.width;
      ctx.beginPath();
      const first = stroke.points[0];
      if (first === undefined) {
        ctx.restore();
        continue;
      }
      ctx.moveTo(first.x, first.y);
      for (let index = 1; index < stroke.points.length; index += 1) {
        const point = stroke.points[index];
        if (point !== undefined) {
          ctx.lineTo(point.x, point.y);
        }
      }
      ctx.stroke();
      ctx.restore();
    }
  }
}