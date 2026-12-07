import { createLucideIcon } from '../../icons/lucide-icon.js';
import type { SaveState } from './model.js';

interface SaveStateIconProps {
  state: SaveState;
}

const ICON_NAME: Record<SaveState, string> = {
  saved: 'CircleCheck',
  saving: 'RefreshCw',
  unsaved: 'Circle',
  'not-saved': 'Ban',
  'autosave-paused': 'TriangleAlert',
};

// Each state has its own Lucide shape. Color only rides along with the shape.
export function SaveStateIcon({ state }: SaveStateIconProps) {
  return createLucideIcon(ICON_NAME[state], {
    className: 'status-save-icon',
    'data-save-icon': state,
    ...(state === 'unsaved' ? { fill: 'currentColor' } : {}),
  });
}
