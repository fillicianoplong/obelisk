import { structuredColumnWidthPx } from './content-width.js';
import {
  FRAME_CORNERS,
  FRAME_EDGES,
  applyResizeOutline,
  COMPLEX_BLOCK_MIN_HEIGHT_PX,
  clampComplexBlockHeightPx,
  computeComplexBlockHeightResize,
  computeStructuredFrameResize,
  type BlockResizeAspectMode,
  type FrameCorner,
  type FrameEdge,
  type FrameHandle,
  type StructuredFrameSize,
} from './block-resize.js';

export {
  COMPLEX_BLOCK_MIN_HEIGHT_PX,
  FRAME_CORNERS,
  FRAME_EDGES,
  type FrameCorner,
  type FrameEdge,
  type FrameHandle,
  type StructuredFrameSize,
};

export interface StructuredFrameResizeOptions {
  host: HTMLElement;
  minWidth: number;
  maxWidth: number;
  minHeight: number;
  maxHeight: number;
  readSize: () => StructuredFrameSize;
  onPreview?: (size: StructuredFrameSize) => void;
  onCommit: (size: StructuredFrameSize) => void;
  /** @deprecated Use aspectMode instead. */
  cornerLocksAspect?: boolean;
  aspectMode?: BlockResizeAspectMode;
  /** When set, width is clamped and snapped to the text column inside this host. */
  columnSnapHost?: HTMLElement;
  columnWidthFallbackPx?: number;
}

function resolveAspectMode(options: StructuredFrameResizeOptions): BlockResizeAspectMode {
  if (options.aspectMode !== undefined) {
    return options.aspectMode;
  }
  if (options.cornerLocksAspect === true) {
    return 'media-default';
  }
  return 'structured-free';
}

/** Corner and edge handles that resize a structured content frame in px. */
export function attachStructuredFrameResize(options: StructuredFrameResizeOptions): () => void {
  const handles = new Map<FrameHandle, HTMLButtonElement>();
  const aspectMode = resolveAspectMode(options);
  const outline = document.createElement('div');
  outline.className = 'structured-resize-outline';
  outline.setAttribute('aria-hidden', 'true');
  outline.hidden = true;
  options.host.append(outline);

  let active: FrameHandle | null = null;
  let startWidth = 0;
  let startHeight = 0;
  let startOffsetTop = 0;
  let startOffsetLeft = 0;
  let startRect: DOMRect | null = null;
  let liveWidth = 0;
  let liveHeight = 0;
  let liveOffsetTop = 0;
  let liveOffsetLeft = 0;

  const columnInnerPx = (): number | undefined => {
    if (options.columnSnapHost === undefined) {
      return undefined;
    }
    return structuredColumnWidthPx(
      options.columnSnapHost,
      options.columnWidthFallbackPx ?? options.maxWidth,
    );
  };

  const effectiveMaxWidth = (): number => {
    const columnPx = columnInnerPx();
    if (columnPx === undefined) {
      return options.maxWidth;
    }
    return Math.min(options.maxWidth, columnPx);
  };

  const allHandles: FrameHandle[] = [...FRAME_CORNERS, ...FRAME_EDGES];

  const clearResizeChrome = (): void => {
    outline.hidden = true;
    options.host.classList.remove('structured-frame--resizing');
  };

  for (const handleId of allHandles) {
    const handle = document.createElement('button');
    handle.type = 'button';
    const isEdge = FRAME_EDGES.includes(handleId as FrameEdge);
    handle.className = isEdge
      ? `structured-frame-handle structured-frame-edge structured-frame-${handleId}`
      : `structured-frame-handle structured-frame-${handleId}`;
    handle.dataset.handle = handleId;
    handle.setAttribute('aria-label', 'Resize block');
    handle.title = 'Resize block';
    options.host.append(handle);
    handles.set(handleId, handle);

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      active = handleId;
      const size = options.readSize();
      startWidth = size.width;
      startHeight = size.height;
      startOffsetTop = size.offsetTop ?? 0;
      startOffsetLeft = size.offsetLeft ?? 0;
      startRect = options.host.getBoundingClientRect();
      liveWidth = startWidth;
      liveHeight = startHeight;
      liveOffsetTop = startOffsetTop;
      liveOffsetLeft = startOffsetLeft;
      options.host.classList.add('structured-frame--resizing');
      outline.hidden = false;
      applyResizeOutline(outline, size);
      try {
        handle.setPointerCapture(event.pointerId);
      } catch {
        // Ignore capture failures in tests.
      }
    });

    handle.addEventListener('pointermove', (event) => {
      if (active !== handleId || startRect === null) {
        return;
      }
      const next = computeStructuredFrameResize({
        handle: handleId,
        startWidth,
        startHeight,
        startOffsetTop,
        startOffsetLeft,
        anchorRect: startRect,
        clientX: event.clientX,
        clientY: event.clientY,
        minWidth: options.minWidth,
        maxWidth: effectiveMaxWidth(),
        minHeight: options.minHeight,
        maxHeight: options.maxHeight,
        aspectMode,
        shiftKey: event.shiftKey,
        columnInnerPx: columnInnerPx(),
      });
      liveWidth = next.width;
      liveHeight = next.height;
      liveOffsetTop = next.offsetTop ?? 0;
      liveOffsetLeft = next.offsetLeft ?? 0;
      applyResizeOutline(outline, next);
      options.onPreview?.(next);
    });

    const endDrag = (event: PointerEvent) => {
      if (active !== handleId) {
        return;
      }
      try {
        handle.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore.
      }
      active = null;
      startRect = null;
      clearResizeChrome();
      options.onCommit({
        width: liveWidth,
        height: liveHeight,
        offsetTop: liveOffsetTop,
        offsetLeft: liveOffsetLeft,
      });
    };
    const cancel = (event: PointerEvent) => {
      endDrag(event);
      options.onPreview?.({
        width: startWidth,
        height: startHeight,
        offsetTop: startOffsetTop,
        offsetLeft: startOffsetLeft,
      });
    };
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', cancel);
  }

  return () => {
    clearResizeChrome();
    outline.remove();
    for (const handle of handles.values()) {
      handle.remove();
    }
    handles.clear();
  };
}

export interface ComplexBlockHeightResizeOptions {
  host: HTMLElement;
  columnSnapHost: HTMLElement;
  columnWidthFallbackPx: number;
  minHeight: number;
  maxHeight: number;
  readHeight: () => number;
  onPreview?: (height: number, columnWidthPx: number) => void;
  onCommit: (height: number, columnWidthPx: number) => void;
}

/** Single bottom handle: complex blocks stay full column width and resize height only. */
export function attachComplexBlockHeightResize(options: ComplexBlockHeightResizeOptions): () => void {
  const outline = document.createElement('div');
  outline.className = 'structured-resize-outline';
  outline.setAttribute('aria-hidden', 'true');
  outline.hidden = true;
  options.host.append(outline);

  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'structured-frame-handle structured-frame-edge structured-frame-s complex-block-resize-handle';
  handle.dataset.handle = 's';
  handle.setAttribute('aria-label', 'Resize block height');
  handle.title = 'Resize block height';
  options.host.append(handle);

  let active = false;
  let startRect: DOMRect | null = null;
  let startHeight = 0;
  let liveHeight = 0;
  let columnWidthPx = options.columnWidthFallbackPx;

  const columnInnerPx = (): number => structuredColumnWidthPx(
    options.columnSnapHost,
    options.columnWidthFallbackPx,
  );

  const clearResizeChrome = (): void => {
    outline.hidden = true;
    options.host.classList.remove('structured-frame--resizing');
  };

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    active = true;
    startRect = options.host.getBoundingClientRect();
    startHeight = options.readHeight();
    liveHeight = startHeight;
    columnWidthPx = columnInnerPx();
    options.host.classList.add('structured-frame--resizing');
    outline.hidden = false;
    applyResizeOutline(outline, { width: columnWidthPx, height: startHeight });
    try {
      handle.setPointerCapture(event.pointerId);
    } catch {
      // Ignore capture failures in tests.
    }
  });

  handle.addEventListener('pointermove', (event) => {
    if (!active || startRect === null) {
      return;
    }
    liveHeight = computeComplexBlockHeightResize({
      anchorRect: startRect,
      clientY: event.clientY,
      minHeight: options.minHeight,
      maxHeight: options.maxHeight,
    });
    applyResizeOutline(outline, { width: columnWidthPx, height: liveHeight });
    options.onPreview?.(liveHeight, columnWidthPx);
  });

  const finish = (event: PointerEvent) => {
    if (!active) {
      return;
    }
    try {
      handle.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore.
    }
    active = false;
    startRect = null;
    clearResizeChrome();
    const committedHeight = clampComplexBlockHeightPx(liveHeight, options.maxHeight);
    options.onCommit(committedHeight, columnWidthPx);
  };
  handle.addEventListener('pointerup', finish);
  handle.addEventListener('pointercancel', finish);

  return () => {
    clearResizeChrome();
    outline.remove();
    handle.remove();
  };
}

/** @deprecated Use attachStructuredFrameResize; width-only wrapper. */
export function attachFrameCornerResize(options: {
  host: HTMLElement;
  onPreview: (widthPx: number) => void;
  onCommit: (widthPx: number) => void;
  readWidth: () => number;
  minWidth: number;
  maxWidth: number;
}): () => void {
  const defaultHeight = 120;
  return attachStructuredFrameResize({
    host: options.host,
    minWidth: options.minWidth,
    maxWidth: options.maxWidth,
    minHeight: defaultHeight,
    maxHeight: 4000,
    readSize: () => ({
      width: options.readWidth(),
      height: defaultHeight,
    }),
    onPreview: (size) => options.onPreview(size.width),
    onCommit: (size) => options.onCommit(size.width),
    aspectMode: 'structured-free',
  });
}