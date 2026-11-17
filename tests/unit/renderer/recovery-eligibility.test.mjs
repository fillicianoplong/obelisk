import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const eligibilityUrl = new URL('../../../src/renderer/autosave/eligibility.ts', import.meta.url);
const modelUrl = new URL('../../../src/renderer/shell/tabs/model.ts', import.meta.url);

test('recoveryEligible covers any tab with unsaved edits', async () => {
  const { recoveryEligible, autosaveEligible } = await loadRenderer(eligibilityUrl);
  const { createTab } = await loadRenderer(modelUrl);
  const fresh = createTab(1);
  assert.equal(recoveryEligible(fresh), false);
  assert.equal(autosaveEligible(fresh), false);

  const edited = {
    ...fresh,
    revision: 1,
    savedView: fresh.savedView === 'pages' ? 'pageless' : 'pages',
  };
  assert.equal(recoveryEligible(edited), true);
  assert.equal(autosaveEligible(edited), false);

  const savedDirty = { ...edited, handle: 'file-handle', revision: 2 };
  assert.equal(recoveryEligible(savedDirty), true);
  assert.equal(autosaveEligible(savedDirty), true);

  const savedClean = { ...fresh, handle: 'file-handle', revision: 1 };
  assert.equal(recoveryEligible(savedClean), false);
});