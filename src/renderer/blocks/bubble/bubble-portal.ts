import type { EditorView } from 'prosemirror-view';
import { blockGapCaretAfterBlock } from '../../editor/block-gap-caret-key.js';
import { isNodeSelection } from '../../editor/selection-kind.js';
import { blockGripSelectionActive } from '../../editor/block-handle-plugin.js';
import { globalToolbarEnabled } from './global-toolbar-dock.js';
import { presentFloatingBlockBubble, repositionFloatingBlockBubbles } from './floating-block-bubble.js';
import { syncBlockFocusRing } from './block-focus.js';
import { installBubblePointerLock } from './bubble-pointer-lock.js';
import type { BubbleToolbar } from './bubble-toolbar.js';
import {
  tableBubbleSuppressedByOutsideClick,
  tableSelectionState,
} from '../table/selection.js';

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
const pointerLockTeardown = new WeakMap<EditorView, () => void>();

function columnForHost(host: HTMLElement): HTMLElement | null {
  const sheet = host.closest('.page-sheet, .pageless-sheet');
  return sheet instanceof HTMLElement ? sheet : null;
}

function portalMountForHost(host: HTMLElement): HTMLElement | null {
  const mount = host.closest('.page-canvas, .pageless-canvas, .editor-host, [data-region="page"]');
  if (mount instanceof HTMLElement) {
    return mount;
  }
  const column = columnForHost(host);
  if (column instanceof HTMLElement) {
    return column;
  }
  const editor = host.closest('[data-region="page-editor"], .ProseMirror');
  return editor instanceof HTMLElement ? editor : host.ownerDocument.body;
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

function positionPortaledBubble(host: HTMLElement, bubble: HTMLElement, layer: HTMLElement): void {
  const hostRect = host.getBoundingClientRect();
  const layerRect = layer.getBoundingClientRect();
  const maxW = hostRect.width;
  bubble.style.maxWidth = `${maxW}px`;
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
  const hostAtActive = active !== null
    && view.dom.children[active.blockIndex] === registration.host;
  const paintedActive = active !== null
    && registration.host.querySelector('.table-cell-in-range, .table-cell-range-anchor') !== null;
  const cellActive = hostAtActive || paintedActive
    || (blockIndex !== null && active !== null && active.blockIndex === blockIndex);
  registration.host.classList.toggle('table-block--cell-active', cellActive);
  const blockSelected = blockGripSelectionActive(view.state);
  if (blockSelected) {
    syncBlockFocusRing(registration.host, { selected: true });
  } else {
    registration.host.classList.remove('ProseMirror-selectednode');
    syncBlockFocusRing(registration.host, { selected: false, blockSelected: false });
  }
}

export function syncPortaledBubbles(view: EditorView): void {
  if (!view.dom.isConnected) {
    return;
  }
  for (const registration of registrations) {
    ensurePortaledMount(registration);
    let show = false;
    if (registration.kind === 'table') {
      if (!registration.host.isConnected) {
        registration.toolbar.setPortaledVisible(false);
        continue;
      }
      const { active } = tableSelectionState(view.state);
      const blockIndex = registration.blockIndex();
      const paintedCell = registration.host.querySelector(
        '.table-cell-in-range, .table-cell-range-anchor',
      );
      const hostAtActive = active !== null && view.dom.children[active.blockIndex] === registration.host;
      const nodeSelected = registration.host.classList.contains('ProseMirror-selectednode');
      const selection = view.state.selection;
      const otherBlock = isNodeSelection(selection)
        && selection.node.type.name === 'structured_block'
        && selection.node.attrs.blockType !== 'table'
        && !blockGapCaretAfterBlock(view.state, selection.$from.index(0));
      const cellActive = active !== null
        && (hostAtActive
          || (blockIndex !== null && active.blockIndex === blockIndex)
          || paintedCell !== null);
      show = !otherBlock
        && !tableBubbleSuppressedByOutsideClick(view)
        && (nodeSelected || cellActive);
      syncTableHostChrome(registration, view);
    }
    registration.toolbar.setPortaledVisible(show);
    if (!show) {
      continue;
    }
    registration.onShow?.(view);
    const doc = view.dom.ownerDocument;
    if (globalToolbarEnabled(doc)) {
      presentFloatingBlockBubble(registration.toolbar, registration.host);
      return;
    }
    registration.toolbar.layout();
    const laidOutWidth = registration.toolbar.root.getBoundingClientRect().width;
    if (laidOutWidth > 0) {
      registration.toolbar.root.style.width = `${laidOutWidth}px`;
    }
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
  pointerLockTeardown.set(view, installBubblePointerLock(doc));
  const refresh = () => {
    syncPortaledBubbles(view);
    repositionFloatingBlockBubbles(doc);
  };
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
  pointerLockTeardown.get(view)?.();
  pointerLockTeardown.delete(view);
}