export const FRAME_CORNERS = ['nw', 'ne', 'se', 'sw'] as const;
export type FrameCorner = (typeof FRAME_CORNERS)[number];

export interface FrameCornerResizeOptions {
  host: HTMLElement;
  onPreview: (widthPx: number) => void;
  onCommit: (widthPx: number) => void;
  readWidth: () => number;
  minWidth: number;
  maxWidth: number;
}

/** Block-level southeast/northwest corner handles that adjust display width. */
export function attachFrameCornerResize(options: FrameCornerResizeOptions): () => void {
  const handles = new Map<FrameCorner, HTMLButtonElement>();
  let activeCorner: FrameCorner | null = null;
  let startX = 0;
  let startWidth = 0;
  let liveWidth = 0;

  const clamp = (width: number) => Math.min(options.maxWidth, Math.max(options.minWidth, Math.round(width)));

  for (const corner of FRAME_CORNERS) {
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = `structured-frame-handle structured-frame-${corner}`;
    handle.dataset.corner = corner;
    handle.setAttribute('aria-label', 'Resize block');
    handle.title = 'Resize block';
    options.host.append(handle);
    handles.set(corner, handle);

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      activeCorner = corner;
      startX = event.clientX;
      startWidth = options.readWidth();
      liveWidth = startWidth;
      try {
        handle.setPointerCapture(event.pointerId);
      } catch {
        // Ignore capture failures in tests.
      }
    });

    handle.addEventListener('pointermove', (event) => {
      if (activeCorner !== corner) {
        return;
      }
      const rect = options.host.getBoundingClientRect();
      if (rect.width <= 0) {
        return;
      }
      const horizontalFactor = corner === 'nw' || corner === 'sw' ? -1 : 1;
      const scale = 1 + ((event.clientX - startX) * horizontalFactor) / rect.width;
      liveWidth = clamp(startWidth * scale);
      options.onPreview(liveWidth);
    });

    const finish = (event: PointerEvent) => {
      if (activeCorner !== corner) {
        return;
      }
      try {
        handle.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore.
      }
      activeCorner = null;
      options.onCommit(liveWidth);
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