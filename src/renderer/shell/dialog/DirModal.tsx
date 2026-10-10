import { useEffect, useRef, type ReactNode } from 'react';
import {
  dialogPanelFromBackdrop,
  handleDialogTabKey,
  rememberActiveElement,
  restoreDialogFocus,
  retainDialogFocus,
  setShellInertExcept,
  topmostDirModalBackdrop,
} from './modal.js';
import { installDialogDrag } from './dialog-drag.js';

interface DirModalProps {
  onEscape: () => void;
  children: ReactNode;
}

export function DirModal({ onEscape, children }: DirModalProps) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const priorFocusRef = useRef<Element | null>(null);
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  useEffect(() => {
    const node = backdropRef.current;
    if (node === null) {
      return undefined;
    }
    const backdrop: HTMLDivElement = node;
    const doc = backdrop.ownerDocument;
    const win = doc.defaultView;
    if (win === null) {
      return undefined;
    }
    priorFocusRef.current = rememberActiveElement(doc);
    const releaseInert = setShellInertExcept(backdrop);
    const releaseDrag = installDialogDrag(backdrop);

    function isTopmost(): boolean {
      return topmostDirModalBackdrop(doc) === backdrop;
    }

    function dismiss(): void {
      onEscapeRef.current();
    }

    function onDocumentKeyDown(event: KeyboardEvent): void {
      if (!isTopmost()) {
        return;
      }
      if (event.key === 'Escape') {
        if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        dismiss();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const panel = dialogPanelFromBackdrop(backdrop);
      if (panel !== null) {
        handleDialogTabKey(event, panel);
      }
    }

    function onWindowFocus(event: FocusEvent): void {
      if (!isTopmost()) {
        return;
      }
      // Element focus can surface on window in Electron. Only pull focus back
      // when the window itself is focused, such as after Alt+Tab.
      if (event.target !== win && event.target !== doc) {
        return;
      }
      retainingFromWindow = true;
      retainDialogFocus(backdrop, { takeFromBody: true });
      retainingFromWindow = false;
    }

    function onDocumentFocusIn(event: FocusEvent): void {
      if (!isTopmost() || retainingFromWindow) {
        return;
      }
      const target = event.target;
      const panel = dialogPanelFromBackdrop(backdrop);
      if (target === doc.body || target === doc.documentElement) {
        focusLeftPanel = true;
        return;
      }
      if (
        focusLeftPanel
        && panel !== null
        && target instanceof Node
        && panel.contains(target)
      ) {
        if (!doc.body.hasAttribute('tabindex')) {
          doc.body.tabIndex = -1;
        }
        doc.body.focus({ preventScroll: true });
      }
    }

    let retainingFromWindow = false;
    let focusLeftPanel = false;

    doc.addEventListener('keydown', onDocumentKeyDown, true);
    doc.addEventListener('focusin', onDocumentFocusIn, true);
    backdrop.addEventListener('keydown', onDocumentKeyDown, true);
    win.addEventListener('focus', onWindowFocus);
    queueMicrotask(() => {
      if (!isTopmost()) {
        return;
      }
      // Initial focus belongs in the dialog, but do not steal it back if the
      // user or a script has already moved it to the document body.
      const active = doc.activeElement;
      if (active === doc.body || active === doc.documentElement) {
        return;
      }
      retainDialogFocus(backdrop);
    });

    return () => {
      doc.removeEventListener('keydown', onDocumentKeyDown, true);
      doc.removeEventListener('focusin', onDocumentFocusIn, true);
      backdrop.removeEventListener('keydown', onDocumentKeyDown, true);
      win.removeEventListener('focus', onWindowFocus);
      releaseDrag();
      const prior = priorFocusRef.current;
      queueMicrotask(() => {
        if (backdrop.isConnected) {
          return;
        }
        releaseInert();
        restoreDialogFocus(prior, doc);
      });
    };
  }, []);

  return (
    <div ref={backdropRef} className="dir-layer dir-backdrop" data-dir-modal="">
      {children}
    </div>
  );
}