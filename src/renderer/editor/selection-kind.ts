import { NodeSelection, TextSelection } from 'prosemirror-state';

/** Safe {@link NodeSelection} check for async toolbar sync (avoids duplicate-module instanceof throws). */
export function isNodeSelection(selection: unknown): selection is NodeSelection {
  if (selection === null || typeof selection !== 'object') {
    return false;
  }
  try {
    return typeof NodeSelection === 'function' && selection instanceof NodeSelection;
  } catch {
    return false;
  }
}

export function isTextSelection(selection: unknown): selection is TextSelection {
  if (selection === null || typeof selection !== 'object') {
    return false;
  }
  try {
    return typeof TextSelection === 'function' && selection instanceof TextSelection;
  } catch {
    return false;
  }
}