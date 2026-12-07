import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadRenderer } from '../editor/load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('OBL-72: shell controls list a keyboard path (NFR-15)', async () => {
  const keyboardAuditUrl = new URL('../../../src/renderer/shell/accessibility/keyboard-audit.ts', import.meta.url);
  const defectsUrl = new URL('../../../src/renderer/shell/accessibility/defects.ts', import.meta.url);
  const { shellKeyboardDefects, SHELL_KEYBOARD_CONTROLS } = await loadRenderer(keyboardAuditUrl);
  const { logAccessibilityDefects } = await loadRenderer(defectsUrl);
  assert.ok(SHELL_KEYBOARD_CONTROLS.length >= 8);
  assert.deepEqual(shellKeyboardDefects(), []);
  const logged = logAccessibilityDefects([
    { controlId: 'sample', message: 'unit test defect' },
  ]);
  assert.equal(logged.length, 1);
});

test('OBL-72: a control with no keyboard path is logged as a defect (NFR-15)', async () => {
  const keyboardAuditUrl = new URL('../../../src/renderer/shell/accessibility/keyboard-audit.ts', import.meta.url);
  const { shellKeyboardDefects } = await loadRenderer(keyboardAuditUrl);
  const defects = shellKeyboardDefects([
    { id: 'broken', label: 'Broken control', paths: [] },
  ]);
  assert.deepEqual(defects, [{ controlId: 'broken', message: 'Broken control has no keyboard path' }]);
});

test('OBL-72: UC-02 and UC-05 keyboard steps are listed (AC-16)', async () => {
  const useCaseUrl = new URL('../../../src/renderer/shell/accessibility/use-case-keyboard.ts', import.meta.url);
  const { stepsForUseCase, USE_CASE_KEYBOARD_STEPS } = await loadRenderer(useCaseUrl);
  assert.ok(USE_CASE_KEYBOARD_STEPS.length >= 5);
  const write = stepsForUseCase('UC-02');
  assert.ok(write.some((step) => step.step.includes('New')));
  assert.ok(write.some((step) => step.keys.includes('Ctrl+S')));
  const exportSteps = stepsForUseCase('UC-05');
  assert.ok(exportSteps.some((step) => step.keys.includes('Ctrl+P')));
  assert.ok(exportSteps.some((step) => step.keys.includes('Ctrl+Shift+E')));
});

test('OBL-72: shell regions expose names and roles for Narrator (NFR-16)', async () => {
  const narratorUrl = new URL('../../../src/renderer/shell/accessibility/narrator-audit.ts', import.meta.url);
  const { narratorShellDefects, NARRATOR_SHELL_SPECS } = await loadRenderer(narratorUrl);
  const sources = {};
  for (const spec of NARRATOR_SHELL_SPECS) {
    sources[spec.sourceFile] = await readFile(path.join(root, spec.sourceFile), 'utf8');
  }
  assert.deepEqual(narratorShellDefects(sources), []);
});