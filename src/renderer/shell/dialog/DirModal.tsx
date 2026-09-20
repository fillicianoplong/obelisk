import { useEffect, useRef, type ReactNode } from 'react';
import {
  dialogPanelFromBackdrop,
  handleDialogTabKey,
  rememberActiveElement,
  restoreDialogFocus,
  setShellInertExcept,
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
    priorFocusRef.current = rememberActiveElement(doc);
    const releaseInert = setShellInertExcept(backdrop);

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onEscapeRef.current();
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

    backdrop.addEventListener('keydown', onKeyDown, true);
    return () => {
      backdrop.removeEventListener('keydown', onKeyDown, true);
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