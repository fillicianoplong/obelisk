import {
  FRAME_CORNERS,
  FRAME_EDGES,
  type FrameHandle,
  type FrameCorner,
} from '../structured/frame-resize-handles.js';

export interface CanvasObjectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CanvasObjectBoxOptions {
  shell: HTMLElement;
  minWidth: number;
  minHeight: number;
  maxWidth: number;
  maxHeight: number;
  readBox: () => CanvasObjectBox;
  onPreview: (box: CanvasObjectBox) => void;
  onCommit: (box: CanvasObjectBox) => void;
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

export function applyObjectBoxStyle(shell: HTMLElement, box: CanvasObjectBox): void {
  shell.style.left = `${box.x}px`;
  shell.style.top = `${box.y}px`;
  shell.style.width = `${box.width}px`;
  shell.style.height = `${box.height}px`;
}

/** Eight handles on a positioned canvas object; updates x, y, width, and height. */
export function attachCanvasObjectBox(options: CanvasObjectBoxOptions): () => void {
  const handles = new Map<FrameHandle, HTMLButtonElement>();
  let active: FrameHandle | null = null;
  let startBox: CanvasObjectBox | null = null;
  let startRect: DOMRect | null = null;
  let liveBox: CanvasObjectBox = options.readBox();

  const clampW = (value: number) => Math.min(options.maxWidth, Math.max(options.minWidth, Math.round(value)));
  const clampH = (value: number) => Math.min(options.maxHeight, Math.max(options.minHeight, Math.round(value)));
  const allHandles: FrameHandle[] = [...FRAME_CORNERS, ...FRAME_EDGES];

  for (const handleId of allHandles) {
    const handle = document.createElement('button');
    handle.type = 'button';
    const isEdge = FRAME_EDGES.includes(handleId as typeof FRAME_EDGES[number]);
    handle.className = isEdge
      ? `structured-frame-handle structured-frame-edge structured-frame-${handleId}`
      : `structured-frame-handle structured-frame-${handleId}`;
    handle.dataset.handle = handleId;
    handle.setAttribute('aria-label', 'Resize object');
    options.shell.append(handle);
    handles.set(handleId, handle);

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      active = handleId;
      startBox = options.readBox();
      liveBox = { ...startBox };
      startRect = options.shell.getBoundingClientRect();
      try {
        handle.setPointerCapture(event.pointerId);
      } catch {
        // ignore
      }
    });

    handle.addEventListener('pointermove', (event) => {
      if (active !== handleId || startBox === null || startRect === null) {
        return;
      }
      const hx = horizontalFactor(handleId);
      const hy = verticalFactor(handleId);
      const stage = options.shell.offsetParent as HTMLElement | null;
      const stageRect = stage?.getBoundingClientRect() ?? startRect;
      const pointerX = event.clientX - stageRect.left;
      const pointerY = event.clientY - stageRect.top;

      let x = startBox.x;
      let y = startBox.y;
      let width = startBox.width;
      let height = startBox.height;
      const right = startBox.x + startBox.width;
      const bottom = startBox.y + startBox.height;

      if (hx === -1) {
        x = Math.min(pointerX, right - options.minWidth);
        width = right - x;
      } else if (hx === 1) {
        width = pointerX - startBox.x;
      }
      if (hy === -1) {
        y = Math.min(pointerY, bottom - options.minHeight);
        height = bottom - y;
      } else if (hy === 1) {
        height = pointerY - startBox.y;
      }

      width = clampW(width);
      height = clampH(height);
      if (hx === -1) {
        x = right - width;
      }
      if (hy === -1) {
        y = bottom - height;
      }

      const isCorner = FRAME_CORNERS.includes(handleId as FrameCorner);
      if (isCorner && options.cornerLocksAspect !== false && startBox.width > 0 && startBox.height > 0) {
        const aspect = startBox.height / startBox.width;
        if (hx !== 0 && hy !== 0) {
          const scale = Math.max(width / startBox.width, height / startBox.height);
          width = clampW(startBox.width * scale);
          height = clampH(width * aspect);
          if (hx === -1) {
            x = right - width;
          }
          if (hy === -1) {
            y = bottom - height;
          }
        }
      }

      liveBox = { x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)), width, height };
      applyObjectBoxStyle(options.shell, liveBox);
      options.onPreview(liveBox);
    });

    const finish = (event: PointerEvent) => {
      if (active !== handleId) {
        return;
      }
      try {
        handle.releasePointerCapture(event.pointerId);
      } catch {
        // ignore
      }
      active = null;
      startBox = null;
      startRect = null;
      options.onCommit(liveBox);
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