export interface AccessibilityDefect {
  controlId: string;
  message: string;
}

export function logAccessibilityDefects(defects: readonly AccessibilityDefect[]): readonly AccessibilityDefect[] {
  for (const defect of defects) {
    console.error(`[a11y] ${defect.controlId}: ${defect.message}`);
  }
  return defects;
}