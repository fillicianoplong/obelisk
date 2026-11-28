import type { DocumentMessage } from '../ipc/types.js';

export function documentUsesFormula(document: DocumentMessage): boolean {
  for (const block of document.blocks) {
    if (block !== null && typeof block === 'object' && 'type' in block) {
      const type = (block as { type?: string }).type;
      if (type === 'formula' || type === 'equation') {
        return true;
      }
    }
  }
  return false;
}