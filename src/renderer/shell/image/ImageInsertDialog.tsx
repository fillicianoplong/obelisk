import { useCallback, useId, useRef, useState, type DragEvent } from 'react';
import { DirModal } from '../dialog/DirModal.js';
import { inspectImageBytes } from '../../clipboard/image-bytes.js';

export interface ImageInsertDialogProps {
  onCancel: () => void;
  onInsertBytes: (bytes: Uint8Array) => void | Promise<void>;
}

export function ImageInsertDialog({ onCancel, onInsertBytes }: ImageInsertDialogProps) {
  const titleId = useId();
  const errorId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [link, setLink] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const acceptBytes = useCallback(async (bytes: Uint8Array) => {
    setError(null);
    const inspected = inspectImageBytes(bytes);
    if (inspected === null) {
      setError('That file is not a supported image (PNG, JPEG, GIF, or WebP).');
      return;
    }
    setBusy(true);
    try {
      await onInsertBytes(bytes);
    } finally {
      setBusy(false);
    }
  }, [onInsertBytes]);

  const openFile = () => {
    fileInputRef.current?.click();
  };

  const onFiles = async (files: FileList | null) => {
    if (files === null || files.length === 0) {
      return;
    }
  const file = files[0]!;
  const buffer = await file.arrayBuffer();
    await acceptBytes(new Uint8Array(buffer));
  };

  const onLinkSearch = async () => {
    const trimmed = link.trim();
    if (trimmed.length === 0) {
      setError('Paste an image link.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const response = await fetch(trimmed);
      if (!response.ok) {
        setError('Could not download that image.');
        return;
      }
      const buffer = await response.arrayBuffer();
      await acceptBytes(new Uint8Array(buffer));
    } catch {
      setError('Could not download that image.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <DirModal onEscape={onCancel}>
      <div className="dir-dialog dir-dialog--image-insert" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="dir-dialog-header">
          <h2 className="dir-dialog-title" id={titleId}>
            Insert image
          </h2>
        </header>
        <div className="dir-dialog-body">
          <div
            className={`image-insert-drop${dragOver ? ' image-insert-drop--active' : ''}`}
            onDragOver={(event: DragEvent) => {
              event.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(event: DragEvent) => {
              event.preventDefault();
              setDragOver(false);
              void onFiles(event.dataTransfer.files);
            }}
          >
            <p className="image-insert-drop-text">
              Drag an image here or{' '}
              <button type="button" className="image-insert-link" onClick={openFile} disabled={busy}>
                upload a file
              </button>
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              hidden
              onChange={(event) => {
                void onFiles(event.target.files);
                event.target.value = '';
              }}
            />
          </div>
          <p className="image-insert-or" aria-hidden="true">
            OR
          </p>
          <div className="image-insert-link-row">
            <input
              type="url"
              className="image-insert-url"
              placeholder="Paste image link"
              value={link}
              onChange={(event) => setLink(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void onLinkSearch();
                }
              }}
            />
            <button type="button" className="page-setup-button" onClick={() => void onLinkSearch()} disabled={busy}>
              Add
            </button>
          </div>
          {error !== null ? (
            <p className="dir-dialog-error" id={errorId} role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <footer className="dir-dialog-footer">
          <button type="button" className="page-setup-button" onClick={onCancel}>
            Cancel
          </button>
        </footer>
      </div>
    </DirModal>
  );
}
