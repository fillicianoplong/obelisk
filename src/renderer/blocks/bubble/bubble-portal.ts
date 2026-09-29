import { NodeSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { syncBlockFocusRing } from './block-focus.js';
import type { BubbleToolbar } from './bubble-toolbar.js';
import { tableSelectionState } from '../table/selection.js';

const BUBBLE_GAP_PX = 8;

export type PortaledBubbleKind = 'table';

export interface PortaledBubbleRegistration {
  kind: PortaledBubbleKind;
  host: HTMLElement;
  toolbar: BubbleToolbar;
  blockIndex: () => number | null;
  onShow?: (view: EditorView) => void;
}

const registrations = new Set<PortaledBubbleRegistration>();

const scrollListeners = new WeakMap<EditorView, () => void>();

function columnForHost(host: HTMLElement): HTMLElement | null {
  const sheet = host.closest('.page-sheet, .pageless-sheet');
  return sheet instanceof HTMLElement ? sheet : null;
}

function portalMountForHost(host: HTMLElement): HTMLElement | null {
  const mount = host.closest('.page-canvas, .pageless-canvas, .editor-host, [data-region="page"]');
  return mount instanceof HTMLElement ? mount : columnForHost(host);
}

function ensureBubbleLayer(mount: HTMLElement): HTMLElement {
  const existing = mount.querySelector(':scope > .bubble-layer');
  if (existing instanceof HTMLElement) {
    return existing;
  }
  const layer = mount.ownerDocument.createElement('div');
  layer.className = 'bubble-layer';
  layer.setAttribute('aria-hidden', 'true');
  mount.append(layer);
  return layer;
}

export function mountBubbleInPortal(toolbar: BubbleToolbar, host: HTMLElement): boolean {
  const mount = portalMountForHost(host);
  if (mount === null) {
    return false;
  }
  if (toolbar.root.classList.contains('bubble--portaled')) {
    return true;
  }
  const layer = ensureBubbleLayer(mount);
  if (host.contains(toolbar.root)) {
    toolbar.root.remove();
  }
  layer.append(toolbar.root);
  toolbar.root.classList.add('bubble--portaled');
  return true;
}

function ensurePortaledMount(registration: PortaledBubbleRegistration): boolean {
  return mountBubbleInPortal(registration.toolbar, registration.host);
}

export function registerPortaledBubble(registration: PortaledBubbleRegistration): () => void {
  registrations.add(registration);
  return () => {
    registrations.delete(registration);
  };
}

function tableBubbleShouldShow(registration: PortaledBubbleRegistration, view: EditorView): boolean {
  const blockIndex = registration.blockIndex();
  if (blockIndex === null) {
    return false;
  }
  const { active } = tableSelectionState(view.state);
  if (active !== null && active.blockIndex === blockIndex) {
    return true;
  }
  if (active !== null && active.blockIndex !== blockIndex) {
    return false;
  }
  const selection = view.state.selection;
  return (
    active === null
    && selection instanceof NodeSelection
    && view.state.doc.resolve(selection.from).index(0) === blockIndex
  );
}

function positionPortaledBubble(host: HTMLElement, bubble: HTMLElement, layer: HTMLElement): void {
  const hostRect = host.getBoundingClientRect();
  const layerRect = layer.getBoundingClientRect();
  const maxW = hostRect.width;
  bubble.style.maxWidth = `${maxW}px`;
  bubble.style.width = `${Math.min(maxW, bubble.scrollWidth || maxW)}px`;
  const bubbleHeight = bubble.offsetHeight > 0 ? bubble.offsetHeight : 36;
  const centerX = hostRect.left - layerRect.left + hostRect.width / 2;
  const top = hostRect.top - layerRect.top - BUBBLE_GAP_PX - bubbleHeight;
  bubble.style.left = `${centerX}px`;
  bubble.style.top = `${Math.max(0, top)}px`;
  bubble.style.transform = 'translateX(-50%)';
}

function syncTableHostChrome(registration: PortaledBubbleRegistration, view: EditorView): void {
  const blockIndex = registration.blockIndex();
  const { active } = tableSelectionState(view.state);
  const cellActive = blockIndex !== null && active !== null && active.blockIndex === blockIndex;
  registration.host.classList.toggle('table-block--cell-active', cellActive);
  const nodeSelected = registration.host.classList.contains('ProseMirror-selectednode');
  if (cellActive || nodeSelected) {
    syncBlockFocusRing(registration.host, {
      selected: nodeSelected ? true : undefined,
      blockSelected: cellActive,
    });
  } else {
    syncBlockFocusRing(registration.host, { selected: false, blockSelected: false });
  }
}

export function syncPortaledBubbles(view: EditorView): void {
  for (const registration of registrations) {
    ensurePortaledMount(registration);
    let show = false;
    if (registration.kind === 'table') {
      show = tableBubbleShouldShow(registration, view);
      syncTableHostChrome(registration, view);
    }
    registration.toolbar.setPortaledVisible(show);
    if (!show) {
      continue;
    }
    registration.onShow?.(view);
    registration.toolbar.layout();
    const mount = portalMountForHost(registration.host);
    const layer = mount !== null ? mount.querySelector(':scope > .bubble-layer') : null;
    const column = columnForHost(registration.host);
    registration.toolbar.syncHorizontalClamp(column instanceof HTMLElement ? column : null);
    if (layer instanceof HTMLElement) {
      positionPortaledBubble(registration.host, registration.toolbar.root, layer);
    }
  }
}

export function bindBubblePortalListeners(view: EditorView): void {
  if (scrollListeners.has(view)) {
    return;
  }
  const doc = view.dom.ownerDocument;
  const refresh = () => syncPortaledBubbles(view);
  const scrollRoot = view.dom.closest('.page-canvas, .pageless-canvas, [data-region="page"]');
  scrollRoot?.addEventListener('scroll', refresh, { passive: true, capture: true });
  doc.defaultView?.addEventListener('resize', refresh, { passive: true });
  const teardown = () => {
    scrollRoot?.removeEventListener('scroll', refresh, true);
    doc.defaultView?.removeEventListener('resize', refresh);
    scrollListeners.delete(view);
  };
  scrollListeners.set(view, teardown);
}

export function unbindBubblePortalListeners(view: EditorView): void {
  scrollListeners.get(view)?.();
}