import { useEffect, useRef } from 'react';
import { DirModal } from '../dialog/DirModal.js';
import { CONFLICT_CHOICES, CONFLICT_MESSAGE, CONFLICT_TITLE } from './save.js';
import type { ConflictChoice } from './save.js';

interface SaveConflictProps {
  onChoose: (choice: ConflictChoice) => void;
}

export function SaveConflict({ onChoose }: SaveConflictProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
  }, []);
  return (
    <DirModal onEscape={() => onChoose('cancel')}>
      <div
        className="dir-dialog dir-dialog--alert"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="save-conflict-title"
        aria-describedby="save-conflict-text"
        data-save-conflict=""
      >
        <h2 id="save-conflict-title" className="dir-title">{CONFLICT_TITLE}</h2>
        <p id="save-conflict-text" className="dir-body-text">{CONFLICT_MESSAGE}</p>
        <div className="dir-footer dir-footer--end">
          <div className="dir-actions">
            {CONFLICT_CHOICES.map((item) => (
              <button
                key={item.choice}
                type="button"
                className="dir-btn"
              data-save-choice={item.choice}
              ref={item.choice === 'cancel' ? cancelRef : undefined}
              onClick={() => onChoose(item.choice)}
            >
              {item.label}
            </button>
            ))}
          </div>
        </div>
      </div>
    </DirModal>
  );
}
