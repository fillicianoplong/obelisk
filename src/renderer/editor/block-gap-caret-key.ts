import type { EditorState } from 'prosemirror-state';
import { PluginKey } from 'prosemirror-state';

export type BlockGapCaretSide = 'before' | 'after';

export type BlockGapCaretState = {
  blockIndex: number;
  side: BlockGapCaretSide;
} | null;

export const blockGapCaretPluginKey = new PluginKey<BlockGapCaretState>('blockGapCaret');

export function blockGapCaretAfterBlock(state: EditorState, blockIndex: number): boolean {
  const gap = blockGapCaretPluginKey.getState(state) ?? null;
  return gap !== null && gap.blockIndex === blockIndex && gap.side === 'after';
}