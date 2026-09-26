import { useEffect, useRef, type ReactNode } from 'react';
import {
  dialogPanelFromBackdrop,
  handleDialogTabKey,
  htmlElement,
  rememberActiveElement,
  restoreDialogFocus,
  retainDialogFocus,
  setShellInertExcept,
  topmostDirModalBackdrop,
} from './modal.js';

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
    let pointerDownInPanel = false;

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

    function onWindowFocus(): void {
      if (!isTopmost()) {
        return;
      }
      retainDialogFocus(backdrop);
    }

    function onPointerDown(event: PointerEvent): void {
      if (!isTopmost()) {
        return;
      }
      const panel = dialogPanelFromBackdrop(backdrop);
      const pointerTarget = event.target;
      if (
        panel !== null
        && typeof pointerTarget === 'object'
        && pointerTarget !== null
        && htmlElement(pointerTarget as Element, doc)
        && panel.contains(pointerTarget as Element)
      ) {
        pointerDownInPanel = true;
        return;
      }
      if (event.target === backdrop) {
        pointerDownInPanel = false;
      }
    }

    function onPointerUp(event: PointerEvent): void {
      if (!isTopmost()) {
        return;
      }
      if (pointerDownInPanel) {
        pointerDownInPanel = false;
        return;
      }
      if (event.target === backdrop) {
        event.preventDefault();
        dismiss();
      }
    }

    function onPointerCancel(): void {
      pointerDownInPanel = false;
    }

    doc.addEventListener('keydown', onDocumentKeyDown, true);
    win.addEventListener('focus', onWindowFocus);
    backdrop.addEventListener('pointerdown', onPointerDown);
    backdrop.addEventListener('pointerup', onPointerUp);
    backdrop.addEventListener('pointercancel', onPointerCancel);
    queueMicrotask(() => {
      if (isTopmost()) {
        retainDialogFocus(backdrop);
      }
    });

    return () => {
      doc.removeEventListener('keydown', onDocumentKeyDown, true);
      win.removeEventListener('focus', onWindowFocus);
      backdrop.removeEventListener('pointerdown', onPointerDown);
      backdrop.removeEventListener('pointerup', onPointerUp);
      backdrop.removeEventListener('pointercancel', onPointerCancel);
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
    <div ref={backdropRef} className="dir-backdrop" data-dir-modal="">
      {children}
    </div>
  );
}