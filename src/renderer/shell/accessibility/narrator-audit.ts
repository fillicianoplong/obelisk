import type { AccessibilityDefect } from './defects.js';

export interface NarratorSpec {
  id: string;
  sourceFile: string;
  patterns: readonly RegExp[];
}

/** Regions and controls that Narrator must be able to name (NFR-16). */
export const NARRATOR_SHELL_SPECS: readonly NarratorSpec[] = [
  {
    id: 'menu-bar',
    sourceFile: 'src/renderer/shell/menus/MenuBar.tsx',
    patterns: [
      /data-region="menu-bar"/,
      /role="menubar"/,
      /aria-label=\{MENU_BAR_LABEL\}/,
    ],
  },
  {
    id: 'tab-strip',
    sourceFile: 'src/renderer/shell/tabs/TabStrip.tsx',
    patterns: [
      /data-region="tab-strip"/,
      /role="tablist"/,
      /aria-label=\{TABS_LABEL\}/,
      /aria-label="New tab"/,
    ],
  },
  {
    id: 'tab',
    sourceFile: 'src/renderer/shell/tabs/Tab.tsx',
    patterns: [/role="tab"/, /aria-label=\{tabAccessibleName/, /aria-label="Close tab"/],
  },
  {
    id: 'status-bar',
    sourceFile: 'src/renderer/shell/statusbar/StatusBar.tsx',
    patterns: [
      /data-region="status-bar"/,
      /role="status"/,
      /aria-label=\{STATUS_BAR_LABEL\}/,
    ],
  },
  {
    id: 'zoom-control',
    sourceFile: 'src/renderer/shell/statusbar/ZoomControl.tsx',
    patterns: [/aria-label=\{zoomAccessLabel/, /role="menu"/],
  },
  {
    id: 'save-state',
    sourceFile: 'src/renderer/shell/statusbar/SaveStateItem.tsx',
    patterns: [/data-save-state=/],
  },
  {
    id: 'save-state-icon',
    sourceFile: 'src/renderer/shell/statusbar/SaveStateIcon.tsx',
    patterns: [/data-save-icon/],
  },
];

export function narratorShellDefects(sourceByFile: Readonly<Record<string, string>>): AccessibilityDefect[] {
  const defects: AccessibilityDefect[] = [];
  for (const spec of NARRATOR_SHELL_SPECS) {
    const source = sourceByFile[spec.sourceFile];
    if (source === undefined) {
      defects.push({
        controlId: spec.id,
        message: `Missing source file ${spec.sourceFile} for Narrator audit`,
      });
      continue;
    }
    for (const pattern of spec.patterns) {
      if (!pattern.test(source)) {
        defects.push({
          controlId: spec.id,
          message: `Narrator spec ${pattern} failed in ${spec.sourceFile}`,
        });
      }
    }
  }
  return defects;
}