import { useEffect, useId, useRef } from 'react';
import { KEYBOARD_SHORTCUT_SECTIONS } from './reference.js';
import { ShortcutKeys } from './ShortcutKeys.js';

interface ShortcutsDialogProps {
  onClose: () => void;
}

export function ShortcutsDialog({ onClose }: ShortcutsDialogProps) {
  const titleId = useId();
  const hintId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  return (
    <div className="dir-backdrop dir-backdrop--shortcuts">
      <div
        className="dir-dialog dir-dialog--form dir-dialog--shortcuts"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={hintId}
        data-shortcuts-dialog=""
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="dir-header">
          <div className="dir-header-main">
            <h2 id={titleId} className="dir-title">Keyboard shortcuts</h2>
          </div>
        </div>
        <p id={hintId} className="dir-hint">Shortcuts for menu commands and moving around the window.</p>
        <div className="dir-shortcuts-body" tabIndex={0}>
          <div className="dir-shortcuts-colhead" aria-hidden="true">
            <span>Action</span>
            <span className="dir-shortcuts-colhead-keys">Keys</span>
          </div>
          {KEYBOARD_SHORTCUT_SECTIONS.map((section) => (
            <section key={section.title} className="dir-shortcuts-section" aria-labelledby={`${titleId}-${section.title}`}>
              <h3 id={`${titleId}-${section.title}`} className="dir-section-h">{section.title}</h3>
              <ul className="dir-shortcuts-list">
                {section.rows.map((row) => (
                  <li key={`${section.title}-${row.action}-${row.keys}`} className="dir-shortcuts-row">
                    <span className="dir-shortcuts-action">{row.action}</span>
                    <ShortcutKeys keys={row.keys} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div className="dir-footer dir-footer--end">
          <div className="dir-actions">
            <button
              ref={closeRef}
              type="button"
              className="dir-btn"
              onClick={onClose}
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}