import { createLucideIcon } from '../../icons/lucide-icon.js';

export function MenuChevron() {
  return createLucideIcon('ChevronRight', {
    className: 'menu-chevron',
    'aria-hidden': true,
    focusable: 'false',
  });
}

export function MenuCheck() {
  return createLucideIcon('Check', {
    className: 'menu-check-icon',
    'aria-hidden': true,
    focusable: 'false',
  });
}
