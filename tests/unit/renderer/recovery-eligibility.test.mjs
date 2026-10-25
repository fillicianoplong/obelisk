import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const eligibilityUrl = new URL('../../../src/renderer/autosave/eligibility.ts', import.meta.url);
const modelUrl = new URL('../../../src/renderer/shell/tabs/model.ts', import.meta.url);

test('recoveryEligible covers changed never-saved tabs only', async () => {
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

  const saved = { ...edited, handle: 'file-handle', revision: 2 };
  assert.equal(recoveryEligible(saved), false);
  assert.equal(autosaveEligible(saved), true);
});