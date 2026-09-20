import { useEffect, useId, useRef } from 'react';
import { KEYBOARD_SHORTCUTS } from './reference.js';

interface ShortcutsDialogProps {
  onClose: () => void;
}

export function ShortcutsDialog({ onClose }: ShortcutsDialogProps) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  return (
    <div className="shortcuts-dialog-backdrop">
      <div
        className="shortcuts-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-shortcuts-dialog=""
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
      >
        <h2 id={titleId} className="shortcuts-dialog-title">Keyboard shortcuts</h2>
        <div className="shortcuts-dialog-scroll" tabIndex={0}>
          <table className="shortcuts-dialog-table">
            <thead>
              <tr>
                <th scope="col">Action</th>
                <th scope="col">Keys</th>
              </tr>
            </thead>
            <tbody>
              {KEYBOARD_SHORTCUTS.map((row) => (
                <tr key={`${row.group}-${row.action}-${row.keys}`}>
                  <td>
                    <span className="shortcuts-dialog-group">{row.group}</span>
                    {' — '}
                    {row.action}
                  </td>
                  <td className="shortcuts-dialog-keys">{row.keys}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="shortcuts-dialog-actions">
          <button
            ref={closeRef}
            type="button"
            className="shortcuts-dialog-button"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}