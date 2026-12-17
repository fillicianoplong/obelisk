import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { LiveMenuContext } from '../menus/apply.js';
import { noteLiveSelection } from '../menus/live-editor.js';
import type { MenuPoint } from '../menus/place-menu.js';
import {
  applyContextMenuHostPoint,
  placeContextMenuAtPointer,
  provisionalContextMenuPoint,
} from './context-menu-placement.js';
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

function sessionClosed(session: MenuSession): boolean {
  return session.menuId === null && session.panels.length === 0 && !session.keyboard;
}

function pageEditor(): HTMLElement | null {
  const page = document.querySelector('[data-region="page-editor"]');
  return page instanceof HTMLElement ? page : null;
}

function keepsEditedSelection(id: string): boolean {
  return id === 'edit-cut'
    || id === 'edit-copy'
    || id === 'insert-link'
    || id === 'block-delete'
    || id.startsWith('spell-replace:');
}

function restoreEditorFocus(tabId: string, target: ContextMenuRequestDetail, keepSelection: boolean): void {
  dispatchContextMenuRestoreFocus({
    tabId,
    selectionAnchor: target.selectionAnchor,
    selectionHead: target.selectionHead,
    keepSelection,
    gripBlockIndices: target.gripBlockIndices,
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
  const [flyoutLayerNode, setFlyoutLayerNode] = useState<HTMLDivElement | null>(null);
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
          && (host?.contains(active) === true || flyoutLayerNode?.contains(active) === true)
        ) {
          active.blur();
        }
        const keepSelection = (result.command !== null && keepsEditedSelection(result.command))
          || (current.target.gripBlockIndices?.length ?? 0) > 1;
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
      setFlyoutLayerNode(null);
    }
  }, [open]);

  useLayoutEffect(() => {
    if (open === null) {
      placedPoint.current = null;
      return;
    }
    const host = hostRef.current;
    if (host === null) {
      return;
    }
    applyContextMenuHostPoint(
      host,
      provisionalContextMenuPoint(open.target.clientX, open.target.clientY, window),
      window,
    );
  }, [open]);

  useLayoutEffect(() => {
    if (open === null) {
      return undefined;
    }
    const host = hostRef.current;
    if (host === null || flyoutLayerNode === null) {
      return undefined;
    }
    const place = (): void => {
      const current = openRef.current;
      if (current === null) {
        return;
      }
      const nextPlaced = placeContextMenuAtPointer(
        host,
        current.target.clientX,
        current.target.clientY,
        placedPoint.current,
        window,
      );
      if (nextPlaced !== null) {
        placedPoint.current = nextPlaced;
      }
    };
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
  }, [flyoutLayerNode, open, entries]);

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

  return createPortal(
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
        ref={setFlyoutLayerNode}
        data-region="context-menu-flyouts"
      />
      {flyoutLayerNode !== null ? (
        <MenuItems
          ownerId={CONTEXT_MENU_ID}
          label={CONTEXT_MENU_LABEL}
          entries={entries}
          depth={0}
          panels={open.session.panels}
          variant="context"
          flyoutLayer={flyoutLayerNode}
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
    </div>,
    document.body,
  );
}