export const FRAME_CORNERS = ['nw', 'ne', 'se', 'sw'] as const;
export type FrameCorner = (typeof FRAME_CORNERS)[number];

export const FRAME_EDGES = ['n', 's', 'e', 'w'] as const;
export type FrameEdge = (typeof FRAME_EDGES)[number];

export type FrameHandle = FrameCorner | FrameEdge;

export const COLUMN_SNAP_THRESHOLD_PX = 12;

/** Minimum visible height for Canvas, Diagram, and Drawing blocks during vertical resize. */
export const COMPLEX_BLOCK_MIN_HEIGHT_PX = 120;

export function clampComplexBlockHeightPx(
  heightPx: number,
  maxHeightPx: number = 8000,
): number {
  const rounded = Math.round(heightPx);
  if (!Number.isFinite(rounded)) {
    return COMPLEX_BLOCK_MIN_HEIGHT_PX;
  }
  return Math.min(maxHeightPx, Math.max(COMPLEX_BLOCK_MIN_HEIGHT_PX, rounded));
}

export type BlockResizeAspectMode = 'media-default' | 'structured-free';

export interface StructuredFrameSize {
  width: number;
  height: number;
  /** Preview-only vertical shift when resizing from the top or left. */
  offsetTop?: number;
  offsetLeft?: number;
}

function horizontalFactor(handle: FrameHandle): number {
  if (handle === 'nw' || handle === 'sw' || handle === 'w') {
    return -1;
  }
  if (handle === 'ne' || handle === 'se' || handle === 'e') {
    return 1;
  }
  return 0;
}

function verticalFactor(handle: FrameHandle): number {
  if (handle === 'nw' || handle === 'ne' || handle === 'n') {
    return -1;
  }
  if (handle === 'sw' || handle === 'se' || handle === 's') {
    return 1;
  }
  return 0;
}

export function isFrameCorner(handle: FrameHandle): handle is FrameCorner {
  return handle === 'nw' || handle === 'ne' || handle === 'se' || handle === 'sw';
}

export function isFrameEdge(handle: FrameHandle): handle is FrameEdge {
  return handle === 'n' || handle === 's' || handle === 'e' || handle === 'w';
}

/** Images and signatures lock aspect on corners; other blocks lock only while Shift is held. */
export function shouldLockResizeAspect(
  aspectMode: BlockResizeAspectMode,
  handle: FrameHandle,
  shiftKey: boolean,
): boolean {
  if (aspectMode === 'media-default') {
    return isFrameCorner(handle);
  }
  return shiftKey;
}

export function snapWidthToColumn(widthPx: number, columnInnerPx: number): number {
  if (!(columnInnerPx > 0)) {
    return widthPx;
  }
  if (Math.abs(widthPx - columnInnerPx) <= COLUMN_SNAP_THRESHOLD_PX) {
    return columnInnerPx;
  }
  return widthPx;
}

export function clampWidthToColumn(
  widthPx: number,
  columnInnerPx: number,
  minWidth: number,
): number {
  const maxW = columnInnerPx > 0 ? columnInnerPx : widthPx;
  const clamped = Math.min(maxW, Math.max(minWidth, widthPx));
  return snapWidthToColumn(clamped, columnInnerPx);
}

export interface ComputeFrameResizeInput {
  handle: FrameHandle;
  startWidth: number;
  startHeight: number;
  startOffsetTop: number;
  startOffsetLeft: number;
  anchorRect: DOMRect | Pick<DOMRect, 'top' | 'left' | 'right' | 'bottom'>;
  clientX: number;
  clientY: number;
  minWidth: number;
  maxWidth: number;
  minHeight: number;
  maxHeight: number;
  aspectMode: BlockResizeAspectMode;
  shiftKey: boolean;
  columnInnerPx?: number;
}

function clampAxis(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Pointer-driven frame size used by structured media blocks and the shared handle UI. */
export function computeStructuredFrameResize(input: ComputeFrameResizeInput): StructuredFrameSize {
  const handle = input.handle;
  const hx = horizontalFactor(handle);
  const hy = verticalFactor(handle);
  const rect = input.anchorRect;
  let nextW = input.startWidth;
  let nextH = input.startHeight;

  if (hy === -1) {
    nextH = clampAxis(rect.bottom - input.clientY, input.minHeight, input.maxHeight);
  } else if (hy === 1) {
    nextH = clampAxis(input.clientY - rect.top, input.minHeight, input.maxHeight);
  }

  if (hx === -1) {
    nextW = clampAxis(rect.right - input.clientX, input.minWidth, input.maxWidth);
  } else if (hx === 1) {
    nextW = clampAxis(input.clientX - rect.left, input.minWidth, input.maxWidth);
  }

  const columnPx = input.columnInnerPx;
  if (columnPx !== undefined && columnPx > 0 && (hx !== 0 || isFrameCorner(handle))) {
    nextW = clampWidthToColumn(nextW, columnPx, input.minWidth);
  }

  const lockAspect = shouldLockResizeAspect(input.aspectMode, handle, input.shiftKey);
  if (
    lockAspect
    && isFrameCorner(handle)
    && input.startWidth > 0
    && input.startHeight > 0
    && hx !== 0
    && hy !== 0
  ) {
    const aspect = input.startHeight / input.startWidth;
    const wFromPointer = hx === -1 ? rect.right - input.clientX : input.clientX - rect.left;
    const hFromPointer = hy === -1 ? rect.bottom - input.clientY : input.clientY - rect.top;
    const scale = Math.max(wFromPointer / input.startWidth, hFromPointer / input.startHeight);
    nextW = clampAxis(input.startWidth * scale, input.minWidth, input.maxWidth);
    if (columnPx !== undefined && columnPx > 0) {
      nextW = clampWidthToColumn(nextW, columnPx, input.minWidth);
    }
    nextH = clampAxis(nextW * aspect, input.minHeight, input.maxHeight);
  } else if (lockAspect && !isFrameCorner(handle) && input.startWidth > 0 && input.startHeight > 0) {
    const aspect = input.startHeight / input.startWidth;
    if (hx !== 0 && hy === 0) {
      nextH = clampAxis(nextW * aspect, input.minHeight, input.maxHeight);
    } else if (hy !== 0 && hx === 0) {
      nextW = clampAxis(nextH / aspect, input.minWidth, input.maxWidth);
      if (columnPx !== undefined && columnPx > 0) {
        nextW = clampWidthToColumn(nextW, columnPx, input.minWidth);
      }
    }
  }

  let offsetTop = input.startOffsetTop;
  let offsetLeft = input.startOffsetLeft;
  if (hy === -1) {
    offsetTop = input.startOffsetTop + (input.startHeight - nextH);
  }
  if (hx === -1) {
    offsetLeft = input.startOffsetLeft + (input.startWidth - nextW);
  }

  return {
    width: nextW,
    height: nextH,
    offsetTop,
    offsetLeft,
  };
}

export function applyResizeOutline(
  outline: HTMLElement,
  size: StructuredFrameSize,
): void {
  outline.style.width = `${size.width}px`;
  outline.style.height = `${size.height}px`;
  outline.style.marginTop = size.offsetTop ? `${size.offsetTop}px` : '';
  outline.style.marginLeft = size.offsetLeft ? `${size.offsetLeft}px` : '';
}

export interface ComputeComplexBlockHeightInput {
  anchorRect: DOMRect | Pick<DOMRect, 'top' | 'bottom'>;
  clientY: number;
  minHeight: number;
  maxHeight: number;
}

/** Bottom-edge drag for full-width complex blocks (height only). */
export function computeComplexBlockHeightResize(input: ComputeComplexBlockHeightInput): number {
  const minHeight = Math.max(COMPLEX_BLOCK_MIN_HEIGHT_PX, input.minHeight);
  return clampComplexBlockHeightPx(
    clampAxis(input.clientY - input.anchorRect.top, minHeight, input.maxHeight),
    input.maxHeight,
  );
}