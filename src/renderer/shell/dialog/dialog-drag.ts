import { dialogPanelFromBackdrop } from './modal.js';

const DRAG_HANDLE_SELECTORS = [
  '.dir-header',
  '.dir-header-main',
  '.dir-title',
  '.picture-dialog-header',
  '.picture-dialog-title',
  '.date-time-dialog-title',
].join(', ');

const INTERACTIVE = 'button, a[href], input, select, textarea';

function elementNode(node: unknown): node is HTMLElement {
  if (typeof node !== 'object' || node === null) {
    return false;
  }
  const el = node as { nodeType?: number; closest?: (selector: string) => Element | null };
  return el.nodeType === 1 && typeof el.closest === 'function';
}

export function dialogPanelFromLayer(layer: HTMLElement): HTMLElement | null {
  const panel = dialogPanelFromBackdrop(layer)
    ?? layer.querySelector<HTMLElement>('.date-time-dialog, .picture-dialog');
  return panel ?? null;
}

function isDragHandleTarget(panel: HTMLElement, target: EventTarget | null): boolean {
  if (!elementNode(target) || !panel.contains(target)) {
    return false;
  }
  if (target.closest('.dir-close, [data-dialog-no-drag]') !== null) {
    return false;
  }
  const interactive = target.closest(INTERACTIVE);
  if (interactive !== null && !target.closest('.dir-title, .picture-dialog-title, .date-time-dialog-title')) {
    return false;
  }
  return target.closest(DRAG_HANDLE_SELECTORS) !== null;
}

function handleHeight(panel: HTMLElement): number {
  const handle = panel.querySelector<HTMLElement>(DRAG_HANDLE_SELECTORS);
  if (handle !== null) {
    const rect = handle.getBoundingClientRect();
    if (rect.height > 0) {
      return rect.height;
    }
  }
  return 32;
}

export function clampDialogPosition(
  left: number,
  top: number,
  panel: HTMLElement,
  win: Window,
): { left: number; top: number } {
  const handleH = handleHeight(panel);
  const width = panel.offsetWidth;
  const height = panel.offsetHeight;
  const margin = 8;
  const minVisible = Math.max(handleH, 24);
  const maxLeft = win.innerWidth - margin - minVisible;
  const minLeft = margin + minVisible - width;
  const maxTop = win.innerHeight - margin - minVisible;
  const minTop = margin + minVisible - height;
  return {
    left: Math.min(maxLeft, Math.max(minLeft, left)),
    top: Math.min(maxTop, Math.max(minTop, top)),
  };
}

function placePanel(panel: HTMLElement, left: number, top: number, win: Window): void {
  const clamped = clampDialogPosition(left, top, panel, win);
  panel.classList.add('dir-dialog--placed');
  panel.style.left = `${clamped.left}px`;
  panel.style.top = `${clamped.top}px`;
  panel.style.margin = '0';
  panel.style.position = 'fixed';
}

export function installDialogDrag(layer: HTMLElement): () => void {
  const doc = layer.ownerDocument;
  const win = doc.defaultView;
  if (win === null) {
    return () => {};
  }
  const panel = dialogPanelFromLayer(layer);
  if (panel === null) {
    return () => {};
  }

  let dragPointer: number | null = null;
  let startX = 0;
  let startY = 0;
  let originLeft = 0;
  let originTop = 0;

  const onPointerMove = (event: PointerEvent) => {
    if (dragPointer === null || event.pointerId !== dragPointer) {
      return;
    }
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    placePanel(panel, originLeft + dx, originTop + dy, win);
    event.preventDefault();
  };

  const endDrag = (event: PointerEvent) => {
    if (dragPointer === null || event.pointerId !== dragPointer) {
      return;
    }
    dragPointer = null;
    layer.classList.remove('dir-layer--dragging');
    doc.removeEventListener('pointermove', onPointerMove, true);
    doc.removeEventListener('pointerup', endDrag, true);
    doc.removeEventListener('pointercancel', endDrag, true);
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || !isDragHandleTarget(panel, event.target)) {
      return;
    }
    dragPointer = event.pointerId;
    const rect = panel.getBoundingClientRect();
    originLeft = rect.left;
    originTop = rect.top;
    startX = event.clientX;
    startY = event.clientY;
    layer.classList.add('dir-layer--dragging');
    placePanel(panel, originLeft, originTop, win);
    event.preventDefault();
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture may be unavailable in some hosts.
    }
    doc.addEventListener('pointermove', onPointerMove, true);
    doc.addEventListener('pointerup', endDrag, true);
    doc.addEventListener('pointercancel', endDrag, true);
  };

  panel.addEventListener('pointerdown', onPointerDown, true);
  panel.addEventListener('dragstart', (event) => {
    event.preventDefault();
  });

  return () => {
    panel.removeEventListener('pointerdown', onPointerDown);
    doc.removeEventListener('pointermove', onPointerMove, true);
    doc.removeEventListener('pointerup', endDrag, true);
    doc.removeEventListener('pointercancel', endDrag, true);
    panel.classList.remove('dir-dialog--placed');
    panel.style.removeProperty('left');
    panel.style.removeProperty('top');
    panel.style.removeProperty('margin');
    panel.style.removeProperty('position');
    layer.classList.remove('dir-layer--dragging');
  };
}