export const FRAME_CORNERS = ['nw', 'ne', 'se', 'sw'] as const;
export type FrameCorner = (typeof FRAME_CORNERS)[number];

export const FRAME_EDGES = ['n', 's', 'e', 'w'] as const;
export type FrameEdge = (typeof FRAME_EDGES)[number];

export type FrameHandle = FrameCorner | FrameEdge;

export interface StructuredFrameSize {
  width: number;
  height: number;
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
  let startX = 0;
  let startY = 0;
  let startWidth = 0;
  let startHeight = 0;
  let liveWidth = 0;
  let liveHeight = 0;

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
      startX = event.clientX;
      startY = event.clientY;
      const size = options.readSize();
      startWidth = size.width;
      startHeight = size.height;
      liveWidth = startWidth;
      liveHeight = startHeight;
      try {
        handle.setPointerCapture(event.pointerId);
      } catch {
        // Ignore capture failures in tests.
      }
    });

    handle.addEventListener('pointermove', (event) => {
      if (active !== handleId) {
        return;
      }
      const rect = options.host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }
      const hx = horizontalFactor(handleId);
      const hy = verticalFactor(handleId);
      let nextW = startWidth;
      let nextH = startHeight;
      if (hx !== 0) {
        const scaleX = 1 + ((event.clientX - startX) * hx) / rect.width;
        nextW = clampW(startWidth * scaleX);
      }
      if (hy !== 0) {
        const scaleY = 1 + ((event.clientY - startY) * hy) / rect.height;
        nextH = clampH(startHeight * scaleY);
      }
      const isCorner = FRAME_CORNERS.includes(handleId as FrameCorner);
      if (isCorner && options.cornerLocksAspect !== false && startWidth > 0) {
        const aspect = startHeight / startWidth;
        if (hx !== 0 && hy === 0) {
          nextH = clampH(nextW * aspect);
        } else if (hy !== 0 && hx === 0) {
          nextW = clampW(nextH / aspect);
        } else if (hx !== 0 && hy !== 0) {
          const scale = 1 + Math.max(
            ((event.clientX - startX) * hx) / rect.width,
            ((event.clientY - startY) * hy) / rect.height,
          );
          nextW = clampW(startWidth * scale);
          nextH = clampH(startHeight * scale);
        }
      }
      liveWidth = nextW;
      liveHeight = nextH;
      options.onPreview({ width: liveWidth, height: liveHeight });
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
      options.onCommit({ width: liveWidth, height: liveHeight });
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