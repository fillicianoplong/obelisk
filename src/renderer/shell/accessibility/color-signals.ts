/** States that must not rely on color alone (NFR-19). */

export interface ColorSignalChannel {
  id: string;
  label: string;
  channels: readonly string[];
}

export const COLOR_SIGNAL_CHANNELS: readonly ColorSignalChannel[] = [
  {
    id: 'unsaved-tab',
    label: 'Unsaved tab',
    channels: ['disc mark on the tab', 'accessible name suffix "Unsaved changes"'],
  },
  {
    id: 'save-state',
    label: 'Save state in the status bar',
    channels: ['distinct save-state icon shape', 'text label such as Saved or Not saved'],
  },
  {
    id: 'selection',
    label: 'Text and block selection',
    channels: ['highlight fill', 'selection text colour'],
  },
  {
    id: 'find-match',
    label: 'Find matches',
    channels: ['highlight fill', 'match text colour'],
  },
  {
    id: 'error',
    label: 'Errors and warnings',
    channels: ['message text', 'icon shape for warnings'],
  },
];