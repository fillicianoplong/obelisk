import { useEffect, useRef } from 'react';
import { DEFAULT_INK, type PenWidthKey } from '../../../shared/drawing/strokes.js';
import { DrawingToolbar, type DrawingToolbarToolState } from '../drawing/toolbar.js';

export interface SignatureInkToolbarProps {
  stateRef: React.MutableRefObject<DrawingToolbarToolState>;
  onChange: () => void;
  onClear: () => void;
}

export function SignatureInkToolbar({ stateRef, onChange, onClear }: SignatureInkToolbarProps) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) {
      return undefined;
    }
    const toolbar = new DrawingToolbar({
      inkOnly: true,
      ownerDocument: document,
      getState: () => stateRef.current,
      setState: (patch) => {
        stateRef.current = { ...stateRef.current, ...patch };
        onChange();
        toolbar.sync();
      },
      onUndo: () => {},
      onRedo: () => {},
      onClear: () => onClear(),
    });
    toolbar.root.classList.add('drawing-toolbar', 'signature-ink-toolbar');
    host.append(toolbar.root);
    return () => {
      toolbar.destroy();
    };
  }, [onChange, onClear, stateRef]);

  return <div ref={hostRef} className="signature-dialog-draw-toolbar" />;
}

export function defaultSignatureInkState(): DrawingToolbarToolState {
  return { tool: 'pen', color: DEFAULT_INK, widthKey: 'medium' satisfies PenWidthKey };
}