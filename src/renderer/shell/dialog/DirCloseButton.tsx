import { createLucideIcon } from '../../icons/lucide-icon.js';

interface DirCloseButtonProps {
  onClick: () => void;
  'aria-label'?: string;
}

export function DirCloseButton({ onClick, 'aria-label': ariaLabel = 'Close' }: DirCloseButtonProps) {
  return (
    <button type="button" className="dir-close" aria-label={ariaLabel} onClick={onClick}>
      {createLucideIcon('X')}
    </button>
  );
}