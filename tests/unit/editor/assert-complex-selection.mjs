import assert from 'node:assert/strict';
import { NodeSelection } from 'prosemirror-state';

/** Complex blocks (table, drawing, diagram, …) select as a whole node after insert. */
export function assertComplexBlockSelected(state, blockPosAtIndex, blockIndex) {
  assert.ok(
    state.selection instanceof NodeSelection,
    `expected NodeSelection on block index ${blockIndex}`,
  );
  assert.equal(state.selection.from, blockPosAtIndex(state.doc, blockIndex));
}