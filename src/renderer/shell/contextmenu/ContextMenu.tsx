import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LiveMenuContext } from '../menus/apply.js';
import { noteLiveSelection } from '../menus/live-editor.js';
import { clampedMenuPoint, menuPointOrReflip, readMenuViewport, type MenuPoint } from '../menus/place-menu.js';
import { watchWindowDisposition } from '../outside-press.js';
import {
  keyboardOpenContextMenu,
  pointerActivate,
  pointerDismissContextMenu,
  pointerHoverItem,
  pointerOpenContextMenu,
  reduceMenuKey,
} from '../menus/keyboard.js';
import { resetPageFocusToPointer } from '../page-focus.js';
import type { MenuResult, MenuSession } from '../menus/keyboard.js';
import type { AppMenu } from '../menus/model.js';
import { focusMenuItemId, MenuItems } from '../menus/MenuTree.js';
import {
  CONTEXT_MENU_DISMISS,
  CONTEXT_MENU_REQUEST,
  dispatchContextMenuRestoreFocus,
  type ContextMenuRequestDetail,
} from './events.js';
import { rememberSpellingTarget } from '../spellcheck/context.js';
import { contextMenuEntries } from './entries.js';
import { nativeMenuTemplate } from './native-template.js';

export const CONTEXT_MENU_ID = 'context';
export const CONTEXT_MENU_LABEL = 'Context menu';

interface ContextMenuProps {
  tabId: string;
  menuContext: LiveMenuContext;
  onCommand: (command: string) => void;
}

interface OpenState {
  target: ContextMenuRequestDetail;
  session: MenuSession;
}

function applyMenuPoint(host: HTMLElement, point: MenuPoint, viewport: { width: number; height: number }, margin = 8): void {
  host.style.setProperty('--context-menu-left', `${point.left}px`);
  host.style.setProperty('--context-menu-top', `${point.top}px`);
  host.style.setProperty('--menu-max-width', `${Math.max(0, viewport.width - margin * 2)}px`);
  host.style.setProperty('--menu-max-height', `${Math.max(0, viewport.height - margin * 2)}px`);
}

function sessionClosed(session: MenuSession): boolean {
  return session.menuId === null && session.panels.length === 0 && !session.keyboard;
}

function pageEditor(): HTMLElement | null {
  const page = document.querySelector('[data-region="page-editor"]');
  return page instanceof HTMLElement ? page : null;
}

function keepsEditedSelection(id: string): boolean {
  return id === 'edit-cut'
    || id === 'block-delete'
    || id.startsWith('spell-replace:');
}

function restoreEditorFocus(tabId: string, target: ContextMenuRequestDetail, keepSelection: boolean): void {
  dispatchContextMenuRestoreFocus({
    tabId,
    selectionAnchor: target.selectionAnchor,
    selectionHead: target.selectionHead,
    keepSelection,
  });
}

function finishContextMenuClose(): void {
  const page = pageEditor();
  if (page !== null) {
    resetPageFocusToPointer(page);
  }
  const view = page?.ownerDocument.defaultView;
  view?.requestAnimationFrame(() => {
    if (page?.isConnected === true) {
      resetPageFocusToPointer(page);
    }
  });
}

export function ContextMenu({ tabId, menuContext, onCommand }: ContextMenuProps) {
  const [open, setOpen] = useState<OpenState | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const menuContextRef = useRef(menuContext);
  menuContextRef.current = menuContext;
  const hostRef = useRef<HTMLDivElement>(null);
  const placedPoint = useRef<MenuPoint | null>(null);
  const flyoutLayerRef = useRef<HTMLDivElement | null>(null);
  const [flyoutLayerReady, setFlyoutLayerReady] = useState(false);
  const onCommandRef = useRef(onCommand);
  onCommandRef.current = onCommand;

  const entries = useMemo(() => {
    if (open === null) {
      return [];
    }
    try {
      return contextMenuEntries(menuContext, open.target);
    } catch (error) {
      console.error('[obelisk:context-menu] failed to compose menu entries', error);
      return [];
    }
  }, [menuContext, open]);

  const menus: readonly AppMenu[] = useMemo(() => {
    if (entries.length === 0) {
      return [];
    }
    return [{
      id: CONTEXT_MENU_ID,
      label: CONTEXT_MENU_LABEL,
      accessKey: '',
      entries,
    }];
  }, [entries]);

  const applyRef = useRef<(result: MenuResult) => void>(() => {});

  applyRef.current = (result: MenuResult) => {
    if (result.command !== null) {
      onCommandRef.current(result.command);
    }
    const current = openRef.current;
    if (result.restoreFocus || (current !== null && sessionClosed(result.session))) {
      if (current !== null) {
        const active = document.activeElement;
        const host = hostRef.current;
        if (
          active instanceof HTMLElement
          && (host?.contains(active) === true || flyoutLayerRef.current?.contains(active) === true)
        ) {
          active.blur();
        }
        const keepSelection = result.command !== null && keepsEditedSelection(result.command);
        restoreEditorFocus(tabId, current.target, keepSelection);
        finishContextMenuClose();
      }
      setOpen(null);
      return;
    }
    if (current !== null && result.session !== current.session) {
      setOpen({ ...current, session: result.session });
    }
  };

  useEffect(() => {
    function onDismissRequest() {
      const current = openRef.current;
      if (current === null) {
        return;
      }
      applyRef.current(pointerDismissContextMenu(current.session));
    }
    window.addEventListener(CONTEXT_MENU_DISMISS, onDismissRequest);
    return () => {
      window.removeEventListener(CONTEXT_MENU_DISMISS, onDismissRequest);
    };
  }, []);

  useEffect(() => {
    function onRequest(event: Event) {
      if (!(event instanceof CustomEvent)) {
        return;
      }
      const detail = event.detail as ContextMenuRequestDetail;
      if (detail.tabId !== tabId) {
        return;
      }
      noteLiveSelection();
      rememberSpellingTarget(detail.spelling ?? null);
      if (!detail.keyboard) {
        void (async () => {
          const useDomMenu = window.obeliskE2e?.domContextMenu === true;
          if (useDomMenu) {
            const opened = pointerOpenContextMenu(CONTEXT_MENU_ID);
            setOpen({ target: detail, session: opened.session });
            return;
          }
          let items;
          try {
            items = nativeMenuTemplate(contextMenuEntries(menuContextRef.current, detail));
          } catch {
            return;
          }
          if (items.length === 0) {
            return;
          }
          const popup = window.obelisk?.['menu:popup'];
          if (typeof popup !== 'function') {
            const opened = pointerOpenContextMenu(CONTEXT_MENU_ID);
            setOpen({ target: detail, session: opened.session });
            return;
          }
          const popupX = typeof detail.screenX === 'number' ? detail.screenX : detail.clientX;
          const popupY = typeof detail.screenY === 'number' ? detail.screenY : detail.clientY;
          const result = await popup({ x: popupX, y: popupY, items });
          if (result.status !== 'ok') {
            return;
          }
          if (result.command !== null) {
            onCommandRef.current(result.command);
            restoreEditorFocus(tabId, detail, keepsEditedSelection(result.command));
            finishContextMenuClose();
            return;
          }
          restoreEditorFocus(tabId, detail, false);
          finishContextMenuClose();
        })();
        return;
      }
      const opened = keyboardOpenContextMenu(CONTEXT_MENU_ID);
      const payload = { target: detail, session: opened.session };
      queueMicrotask(() => {
        setOpen(payload);
      });
    }
    window.addEventListener(CONTEXT_MENU_REQUEST, onRequest);
    return () => {
      window.removeEventListener(CONTEXT_MENU_REQUEST, onRequest);
    };
  }, [tabId]);

  useLayoutEffect(() => {
    if (open === null) {
      return undefined;
    }
    function onKey(event: KeyboardEvent) {
      const current = openRef.current;
      if (event.isComposing || current === null) {
        return;
      }
      if (event.key === 'Escape') {
        applyRef.current(pointerDismissContextMenu(current.session));
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (menus.length === 0) {
        return;
      }
      const result = reduceMenuKey(menus, current.session, {
        type: event.type === 'keyup' ? 'keyup' : 'keydown',
        key: event.key,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        repeat: event.repeat,
      });
      applyRef.current(result);
      if (result.handled) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
    };
  }, [menus, open]);

  useEffect(() => {
    if (open === null) {
      flyoutLayerRef.current = null;
      setFlyoutLayerReady(false);
    }
  }, [open]);

  useLayoutEffect(() => {
    if (open === null) {
      return;
    }
    const layer = flyoutLayerRef.current;
    if (layer !== null) {
      setFlyoutLayerReady(true);
    }
  }, [open, entries]);

  useLayoutEffect(() => {
    if (open === null) {
      placedPoint.current = null;
      return;
    }
    const host = hostRef.current;
    if (host === null) {
      return;
    }
    const place = (): void => {
      const current = openRef.current;
      if (current === null) {
        return;
      }
      const panel = host.querySelector('.menu-panel--root');
      const box = (panel instanceof HTMLElement ? panel : host).getBoundingClientRect();
      if (box.height < 8 || box.width < 8) {
        return;
      }
      const viewport = readMenuViewport(window);
      const margin = 8;
      host.style.setProperty('--menu-max-width', `${Math.max(0, viewport.width - margin * 2)}px`);
      host.style.setProperty('--menu-max-height', `${Math.max(0, viewport.height - margin * 2)}px`);
      const fitted = (panel instanceof HTMLElement ? panel : host).getBoundingClientRect();
      const width = fitted.width > 0 ? fitted.width : box.width;
      const height = fitted.height > 0 ? fitted.height : box.height;
      const viewportLeft = window.visualViewport?.offsetLeft ?? 0;
      const viewportTop = window.visualViewport?.offsetTop ?? 0;
      const pointerClientX = typeof current.target.screenX === 'number'
        ? current.target.screenX - window.screenX - viewportLeft
        : current.target.clientX;
      const pointerClientY = typeof current.target.screenY === 'number'
        ? current.target.screenY - window.screenY - viewportTop
        : current.target.clientY;
      const next = clampedMenuPoint(
        pointerClientX,
        pointerClientY,
        width,
        height,
        viewport.width,
        viewport.height,
        margin,
      );
      const point = menuPointOrReflip(
        placedPoint.current,
        next,
        height,
        viewport.height,
        margin,
        width,
        viewport.width,
      );
      placedPoint.current = point;
      applyMenuPoint(host, point, viewport, margin);
    };
    if (!flyoutLayerReady) {
      return undefined;
    }
    place();
    const frame = window.requestAnimationFrame(() => {
      place();
    });
    const onResize = () => {
      placedPoint.current = null;
      place();
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
    };
  }, [flyoutLayerReady, open, entries]);

  useLayoutEffect(() => {
    if (open === null) {
      return;
    }
    const timer = window.setTimeout(() => {
      const current = openRef.current;
      if (current === null) {
        return;
      }
      const id = focusMenuItemId(current.session);
      if (id !== null) {
        document.getElementById(id)?.focus({ preventScroll: true });
      }
    }, 0);
    return () => {
      window.clearTimeout(timer);
    };
  }, [open]);

  useEffect(() => {
    if (open === null) {
      return undefined;
    }
    function isInsideMenu(target: Node): boolean {
      const host = hostRef.current;
      if (host?.contains(target)) {
        return true;
      }
      const layer = host?.querySelector('[data-region="context-menu-flyouts"]');
      if (layer?.contains(target)) {
        return true;
      }
      for (const flyout of document.querySelectorAll('[data-region="context-menu-flyouts"] .menu-flyout')) {
        if (flyout.contains(target)) {
          return true;
        }
      }
      return false;
    }
    function onOutsidePointer(event: Event) {
      const target = event.target;
      if (!(target instanceof Node) || isInsideMenu(target)) {
        return;
      }
      const current = openRef.current;
      if (current === null) {
        return;
      }
      applyRef.current(pointerDismissContextMenu(current.session));
    }
    const stopWindow = watchWindowDisposition(window, () => openRef.current !== null, () => {
      const current = openRef.current;
      if (current !== null) {
        applyRef.current(pointerDismissContextMenu(current.session));
      }
    });
    window.addEventListener('pointerdown', onOutsidePointer, true);
    window.addEventListener('mousedown', onOutsidePointer, true);
    return () => {
      stopWindow();
      window.removeEventListener('pointerdown', onOutsidePointer, true);
      window.removeEventListener('mousedown', onOutsidePointer, true);
    };
  }, [open]);

  if (open === null || entries.length === 0) {
    return null;
  }

  return (
    <div
      className="context-menu-host"
      data-region="context-menu"
      data-input={open.session.keyboard ? 'keyboard' : 'pointer'}
      data-context-kind={open.target.kind}
      data-context-block-type={open.target.blockType}
      ref={hostRef}
    >
      <div
        className="menu-flyout-layer"
        ref={flyoutLayerRef}
        data-region="context-menu-flyouts"
      />
      {flyoutLayerReady && flyoutLayerRef.current !== null ? (
      <MenuItems
        ownerId={CONTEXT_MENU_ID}
        label={CONTEXT_MENU_LABEL}
        entries={entries}
        depth={0}
        panels={open.session.panels}
        variant="context"
        flyoutLayer={flyoutLayerRef.current}
        rootPanel
        onActivate={(itemId) => {
          const current = openRef.current;
          if (current === null) {
            return;
          }
          applyRef.current(pointerActivate(menus, current.session, itemId));
        }}
        onHoverItem={(itemId, openSubmenu) => {
          const current = openRef.current;
          if (current === null) {
            return;
          }
          applyRef.current(pointerHoverItem(menus, current.session, itemId, openSubmenu !== false));
        }}
      />
      ) : null}
    </div>
  );
}