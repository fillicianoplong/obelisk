import { useEffect, useId, useRef } from 'react';
import type { ExportFormat } from '../../../shared/ipc/types.js';
import { DirModal } from '../dialog/DirModal.js';
import { DirCloseButton } from '../dialog/DirCloseButton.js';

const EXPORT_CHOICES: readonly { format: ExportFormat; label: string }[] = [
  { format: 'pdf', label: 'PDF' },
  { format: 'docx', label: 'Word' },
  { format: 'markdown', label: 'Markdown' },
];

interface ExportDialogProps {
  onCancel: () => void;
  onChoose: (format: ExportFormat) => void;
}

export function ExportDialog({ onCancel, onChoose }: ExportDialogProps) {
  const titleId = useId();
  const hintId = useId();
  const firstRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  return (
    <DirModal onEscape={onCancel}>
      <div
        className="dir-dialog dir-dialog--compact"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={hintId}
        data-export-dialog=""
      >
        <div className="dir-header">
          <div className="dir-header-main">
            <h2 id={titleId} className="dir-title">Export</h2>
          </div>
          <DirCloseButton onClick={onCancel} />
        </div>
        <p id={hintId} className="dir-hint">Choose a format. Your Obelisk document file is not changed.</p>
        <div className="dir-format-list" role="group" aria-label="Export format">
          {EXPORT_CHOICES.map((choice, index) => (
            <button
              key={choice.format}
              ref={index === 0 ? firstRef : undefined}
              type="button"
              className="dir-btn"
              data-export-format={choice.format}
              onClick={() => onChoose(choice.format)}
            >
              {choice.label}…
            </button>
          ))}
        </div>
        <div className="dir-footer dir-footer--end">
          <div className="dir-actions">
            <button type="button" className="dir-btn" onClick={onCancel}>Cancel</button>
          </div>
        </div>
      </div>
    </DirModal>
  );
}