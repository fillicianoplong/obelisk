import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { BandEdit } from '../../editor/header/PageBands.js';
import type { PageFieldFormat } from '../../editor/header/page-field.js';
import './band-toolbar.css';

const FORMATS: readonly { id: PageFieldFormat; label: string }[] = [
  { id: 'decimal', label: '1, 2, 3' },
  { id: 'roman', label: 'i, ii, iii' },
  { id: 'page-of-n', label: 'Page 1 of N' },
];

export interface BandToolbarProps {
  band: BandEdit;
  editing: boolean;
  onEnsureEdit: () => void;
  onInsertPageNumber: (format: PageFieldFormat) => void;
  onInsertPageCount: () => void;
  onClose: () => void;
}

export function BandToolbar({
  band,
  editing,
  onEnsureEdit,
  onInsertPageNumber,
  onInsertPageCount,
  onClose,
}: BandToolbarProps) {
  const menuId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const label = band.part === 'header' ? 'Header' : 'Footer';

  function runInsert(fn: () => void): void {
    if (!editing) {
      onEnsureEdit();
    }
    fn();
  }

  return (
    <div className="band-toolbar" data-region="band-toolbar" role="toolbar" aria-label={`${label} tools`}>
      <span className="band-toolbar-label">{label}</span>
      <span className="band-toolbar-divider" aria-hidden="true" />
      <MotionlessPageNumberMenu
        menuId={menuId}
        open={menuOpen}
        onOpenChange={setMenuOpen}
        onPick={(format: PageFieldFormat) => {
          runInsert(() => onInsertPageNumber(format));
          setMenuOpen(false);
        }}
      />
      <button
        type="button"
        className="band-toolbar-button"
        onClick={() => runInsert(onInsertPageCount)}
      >
        Page count
      </button>
      <span className="band-toolbar-divider" aria-hidden="true" />
      <button type="button" className="band-toolbar-button" data-insert-close onClick={onClose}>
        Close
      </button>
    </div>
  );
}

function MotionlessPageNumberMenu({
  menuId,
  open,
  onOpenChange,
  onPick,
}: {
  menuId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (format: PageFieldFormat) => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [box, setBox] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const button = buttonRef.current;
    if (!open || button === null) {
      return;
    }
    const rect = button.getBoundingClientRect();
    const menuHeight = 96;
    const roomBelow = window.innerHeight - rect.bottom;
    const top = roomBelow >= menuHeight ? rect.bottom : Math.max(0, rect.top - menuHeight);
    setBox({ left: Math.max(0, rect.left), top });
  }, [open]);
  return (
    <span className="band-toolbar-number-wrap">
      <button
        ref={buttonRef}
        type="button"
        className="band-toolbar-button"
        data-insert-page-number
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => onOpenChange(!open)}
      >
        Page number
        <span aria-hidden="true"> ▾</span>
      </button>
      {open && box !== null ? createPortal(
        <div
          id={menuId}
          className="band-toolbar-menu"
          role="menu"
          style={{ left: box.left, top: box.top }}
        >
          {FORMATS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className="band-toolbar-menu-item"
              data-field-format={item.id}
              onMouseDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onPick(item.id);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>,
        document.body,
      ) : null}
    </span>
  );
}