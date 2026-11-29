const MODIFIERS = ['Ctrl', 'Shift', 'Alt', 'Meta'] as const;

const KEY_LABELS: Readonly<Record<string, string>> = {
  comma: ',',
};

/** Split a menu shortcut string into keycap labels (for example Ctrl+Shift+S). */
export function shortcutKeyParts(keys: string): readonly string[] {
  const parts: string[] = [];
  let rest = keys.trim();
  while (rest.length > 0) {
    let matched = false;
    for (const modifier of MODIFIERS) {
      const prefix = `${modifier}+`;
      if (rest.startsWith(prefix)) {
        parts.push(modifier);
        rest = rest.slice(prefix.length);
        matched = true;
        break;
      }
    }
    if (!matched) {
      parts.push(rest);
      break;
    }
  }
  return parts;
}

export function keycapLabel(part: string): string {
  return KEY_LABELS[part] ?? part;
}