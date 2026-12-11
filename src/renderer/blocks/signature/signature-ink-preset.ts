import { DEFAULT_INK, DEFAULT_PEN_SIZE, type PenWidthKey } from '../../../shared/drawing/strokes.js';
import type { DrawingToolbarToolState } from '../drawing/toolbar.js';

export function defaultSignatureInkState(): DrawingToolbarToolState {
  return {
    tool: 'pen',
    color: DEFAULT_INK,
    widthKey: 'medium' satisfies PenWidthKey,
    width: DEFAULT_PEN_SIZE,
  };
}

let preset: DrawingToolbarToolState = defaultSignatureInkState();

export function readSignatureInkPreset(): DrawingToolbarToolState {
  return { ...preset };
}

export function writeSignatureInkPreset(state: DrawingToolbarToolState): void {
  preset = { ...preset, ...state };
}