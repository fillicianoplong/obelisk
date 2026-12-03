export const FRAME_CORNERS = ['nw', 'ne', 'se', 'sw'] as const;
export type FrameCorner = (typeof FRAME_CORNERS)[number];

export const FRAME_EDGES = ['n', 's', 'e', 'w'] as const;
export type FrameEdge = (typeof FRAME_EDGES)[number];

export type FrameHandle = FrameCorner | FrameEdge;

export interface StructuredFrameSize {
  width: number;
  height: number;
  /** Preview-only vertical shift when resizing from the top or left. */
  offsetTop?: number;
  offsetLeft?: number;
}

export interface StructuredFrameResizeOptions {
  host: HTMLElement;
  minWidth: number;
  maxWidth: number;
  minHeight: number;
  maxHeight: number;
  readSize: () => StructuredFrameSize;
  onPreview: (size: StructuredFrameSize) => void;
  onCommit: (size: StructuredFrameSize) => void;
  /** When true, corner handles scale width and height together. */
  cornerLocksAspect?: boolean;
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

/** Corner and edge handles that resize a structured content frame in px. */
export function attachStructuredFrameResize(options: StructuredFrameResizeOptions): () => void {
  const handles = new Map<FrameHandle, HTMLButtonElement>();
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

  const clampW = (width: number) => Math.min(options.maxWidth, Math.max(options.minWidth, Math.round(width)));
  const clampH = (height: number) => Math.min(options.maxHeight, Math.max(options.minHeight, Math.round(height)));

  const allHandles: FrameHandle[] = [...FRAME_CORNERS, ...FRAME_EDGES];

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
      const hx = horizontalFactor(handleId);
      const hy = verticalFactor(handleId);
      const rect = startRect;
      let nextW = startWidth;
      let nextH = startHeight;

      if (hy === -1) {
        nextH = clampH(rect.bottom - event.clientY);
      } else if (hy === 1) {
        nextH = clampH(event.clientY - rect.top);
      }

      if (hx === -1) {
        nextW = clampW(rect.right - event.clientX);
      } else if (hx === 1) {
        nextW = clampW(event.clientX - rect.left);
      }

      const isCorner = FRAME_CORNERS.includes(handleId as FrameCorner);
      if (isCorner && options.cornerLocksAspect !== false && startWidth > 0 && startHeight > 0) {
        const aspect = startHeight / startWidth;
        if (hx !== 0 && hy !== 0) {
          const wFromPointer = hx === -1 ? rect.right - event.clientX : event.clientX - rect.left;
          const hFromPointer = hy === -1 ? rect.bottom - event.clientY : event.clientY - rect.top;
          const scale = Math.max(wFromPointer / startWidth, hFromPointer / startHeight);
          nextW = clampW(startWidth * scale);
          nextH = clampH(nextW * aspect);
        }
      }

      let nextOffsetTop = startOffsetTop;
      let nextOffsetLeft = startOffsetLeft;
      if (hy === -1) {
        nextOffsetTop = startOffsetTop + (startHeight - nextH);
      }
      if (hx === -1) {
        nextOffsetLeft = startOffsetLeft + (startWidth - nextW);
      }
      liveWidth = nextW;
      liveHeight = nextH;
      liveOffsetTop = nextOffsetTop;
      liveOffsetLeft = nextOffsetLeft;
      options.onPreview({
        width: liveWidth,
        height: liveHeight,
        offsetTop: liveOffsetTop,
        offsetLeft: liveOffsetLeft,
      });
    });

    const finish = (event: PointerEvent) => {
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
      options.onCommit({
        width: liveWidth,
        height: liveHeight,
        offsetTop: liveOffsetTop,
        offsetLeft: liveOffsetLeft,
      });
    };
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
  }

  return () => {
    for (const handle of handles.values()) {
      handle.remove();
    }
    handles.clear();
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
    cornerLocksAspect: false,
  });
}