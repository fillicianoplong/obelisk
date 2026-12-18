import type { EditorView } from 'prosemirror-view';
import { mountBubbleInPortal } from './bubble-portal.js';
import type { BubbleToolbar } from './bubble-toolbar.js';
import { globalToolbarEnabled, parkBubble } from './global-toolbar-dock.js';
import { isNodeSelection, isTextSelection } from '../../editor/selection-kind.js';

export const FORMAT_TOOLBAR_ARIA = 'Document formatting';

const FLOATING_GAP_PX = 8;

const floatingBubbleHosts = new WeakMap<HTMLElement, HTMLElement>();
const floatingBubbleToolbars = new WeakMap<HTMLElement, BubbleToolbar>();

export function releaseFromGlobalDock(root: HTMLElement): void {
  if (root.classList.contains('bubble--docked')) {
    parkBubble(root);
  }
}

export function clearNonFormatDockedBubbles(doc: Document): void {
  const row = doc.querySelector('[data-global-toolbar-row]');
  if (!(row instanceof HTMLElement)) {
    return;
  }
  for (const child of [...row.children]) {
    if (!(child instanceof HTMLElement) || !child.classList.contains('bubble')) {
      continue;
    }
    if (child.classList.contains('text-format-bubble')
      || child.getAttribute('aria-label') === FORMAT_TOOLBAR_ARIA) {
      continue;
    }
    parkBubble(child);
  }
}

function ensureBubbleLayerOn(mount: HTMLElement): HTMLElement {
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

function layerForBlockHost(blockHost: HTMLElement): HTMLElement {
  const mount = blockHost.closest('.page-canvas, .pageless-canvas, .editor-host, [data-region="page"]')
    ?? blockHost.closest('.page-sheet, .pageless-sheet')
    ?? blockHost.closest('[data-region="page-editor"], .ProseMirror')
    ?? blockHost.ownerDocument.body;
  return ensureBubbleLayerOn(mount instanceof HTMLElement ? mount : blockHost.ownerDocument.body);
}

export function positionFloatingBubbleRoot(root: HTMLElement, blockHost: HTMLElement): void {
  const layer = layerForBlockHost(blockHost);
  const hostRect = blockHost.getBoundingClientRect();
  const layerRect = layer.getBoundingClientRect();
  const maxW = Math.max(hostRect.width, 200);
  root.style.maxWidth = `${maxW}px`;
  const toolbarHeight = root.offsetHeight > 0 ? root.offsetHeight : 36;
  const centerX = hostRect.left - layerRect.left + hostRect.width / 2;
  const roomAbove = hostRect.top - layerRect.top;
  const fitsAbove = roomAbove >= toolbarHeight + FLOATING_GAP_PX;
  let top = fitsAbove
    ? hostRect.top - layerRect.top - FLOATING_GAP_PX - toolbarHeight
    : hostRect.bottom - layerRect.top + FLOATING_GAP_PX;
  top = Math.max(FLOATING_GAP_PX, top);
  root.classList.toggle('bubble--below', !fitsAbove);
  root.style.left = `${centerX}px`;
  root.style.top = `${top}px`;
  root.style.transform = 'translateX(-50%)';
}

export function presentFloatingBlockBubble(toolbar: BubbleToolbar, blockHost: HTMLElement): void {
  const root = toolbar.root;
  releaseFromGlobalDock(root);
  root.classList.remove('bubble--docked', 'bubble--parked');
  for (const name of ['bottom', 'left', 'position', 'width']) {
    if (root.style.getPropertyValue(name) !== '') {
      root.style.removeProperty(name);
    }
  }
  mountBubbleInPortal(toolbar, blockHost);
  floatingBubbleHosts.set(root, blockHost);
  floatingBubbleToolbars.set(root, toolbar);
  toolbar.bindHost(blockHost);
  toolbar.layout();
  positionFloatingBubbleRoot(root, blockHost);
  const column = blockHost.closest('.page-sheet, .pageless-sheet');
  toolbar.syncHorizontalClamp(column instanceof HTMLElement ? column : null);
}

export function repositionFloatingBlockBubbles(doc: Document): void {
  for (const root of doc.querySelectorAll<HTMLElement>('.bubble-layer .bubble.bubble--portaled.bubble--shown')) {
    const host = floatingBubbleHosts.get(root);
    if (host !== undefined && host.isConnected) {
      positionFloatingBubbleRoot(root, host);
      const toolbar = floatingBubbleToolbars.get(root);
      const column = host.closest('.page-sheet, .pageless-sheet');
      toolbar?.syncHorizontalClamp(column instanceof HTMLElement ? column : null);
    }
  }
}

export function blockHostForToolbar(view: EditorView): HTMLElement | null {
  const { selection } = view.state;
  let pos: number | null = null;
  if (isNodeSelection(selection)) {
    pos = selection.from;
  } else if (isTextSelection(selection)) {
    try {
      pos = selection.$from.before(1);
    } catch {
      pos = null;
    }
  }
  if (pos === null || pos < 0) {
    return view.dom instanceof HTMLElement ? view.dom : null;
  }
  const nodeDom = view.nodeDOM(pos);
  if (nodeDom instanceof HTMLElement) {
    return nodeDom;
  }
  if (nodeDom !== null && nodeDom.parentElement instanceof HTMLElement) {
    return nodeDom.parentElement;
  }
  return view.dom instanceof HTMLElement ? view.dom : null;
}

export interface SyncBlockBubbleChromeOptions {
  blockHost?: HTMLElement | null;
  onLegacyLayout?: () => void;
}

/** Show a block-specific bubble: docked row only for the static format bar; float above the block when the global toolbar is on. */
export function syncBlockBubbleChrome(
  view: EditorView,
  toolbar: BubbleToolbar,
  visible: boolean,
  options: SyncBlockBubbleChromeOptions = {},
): void {
  const doc = view.dom.ownerDocument;
  toolbar.setPortaledVisible(visible);
  if (!visible) {
    releaseFromGlobalDock(toolbar.root);
    return;
  }
  if (!globalToolbarEnabled(doc)) {
    options.onLegacyLayout?.();
    return;
  }
  const host = options.blockHost ?? blockHostForToolbar(view);
  if (!(host instanceof HTMLElement)) {
    return;
  }
  const pageMount = host.closest('.page-sheet, .pageless-sheet, [data-region="page"], .page-canvas, .pageless-canvas');
  if (pageMount === null && options.onLegacyLayout !== undefined) {
    options.onLegacyLayout();
    return;
  }
  presentFloatingBlockBubble(toolbar, host);
}