import { keycapLabel, shortcutKeyParts } from './keys.js';

interface ShortcutKeysProps {
  keys: string;
}

export function ShortcutKeys({ keys }: ShortcutKeysProps) {
  const parts = shortcutKeyParts(keys);
  return (
    <span className="dir-key-row">
      {parts.map((part, index) => (
        <span key={`${keys}-${index}-${part}`} className="dir-key-slot">
          {index > 0 ? <span className="dir-key-plus" aria-hidden="true">+</span> : null}
          <kbd className="dir-keycap">{keycapLabel(part)}</kbd>
        </span>
      ))}
    </span>
  );
}