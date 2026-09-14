import { useEffect, useId, useRef, useState } from 'react';
import { ALT_TEXT_MAX_CHARS } from '../../../shared/schema/limits.js';

export interface ImageAltDraft {
  alt: string;
}

interface ImageAltDialogProps {
  draft: ImageAltDraft;
  onCancel: () => void;
  onSubmit: (alt: string) => void;
}

export function ImageAltDialog({ draft, onCancel, onSubmit }: ImageAltDialogProps) {
  const titleId = useId();
  const fieldId = useId();
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const [alt, setAlt] = useState(draft.alt);

  useEffect(() => {
    fieldRef.current?.focus();
    fieldRef.current?.select();
  }, []);

  function submit(): void {
    onSubmit(alt.slice(0, ALT_TEXT_MAX_CHARS));
  }

  return (
    <div className="picture-dialog-backdrop">
      <form
        className="picture-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-image-alt-dialog=""
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
      >
        <div className="picture-dialog-header">
          <h2 id={titleId} className="picture-dialog-title">Picture</h2>
          <button
            type="button"
            className="picture-dialog-close"
            aria-label="Close"
            data-image-alt-close=""
            onClick={onCancel}
          >
            ×
          </button>
        </div>
        <label className="picture-dialog-label" htmlFor={fieldId}>Description for screen readers</label>
        <textarea
          id={fieldId}
          ref={fieldRef}
          className="picture-dialog-field"
          rows={5}
          value={alt}
          maxLength={ALT_TEXT_MAX_CHARS}
          data-image-alt=""
          onChange={(event) => setAlt(event.target.value)}
        />
        <div className="picture-dialog-actions">
          <button type="button" className="picture-dialog-button" data-image-alt-cancel="" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="picture-dialog-button picture-dialog-button-primary" data-image-alt-ok="">
            OK
          </button>
        </div>
      </form>
    </div>
  );
}