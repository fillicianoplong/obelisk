import { evaluate, sleep, focusPage, STEP_TIMEOUT_MS } from '../electron-launch.mjs';

const EDITOR = '[data-region="page-editor"]';

export async function focusEditorSurface(client) {
  await focusPage(client);
  const point = await evaluate(
    client,
    `(() => {
      const editor = document.querySelector(${JSON.stringify(EDITOR)});
      if (!editor) return null;
      const rect = editor.getBoundingClientRect();
      return { x: Math.round(rect.left + 48), y: Math.round(rect.top + 48) };
    })()`,
  );
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1,
  });
  await sleep(120);
}

export async function pressEnter(client) {
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13,
  });
  await sleep(80);
}

export async function typeText(client, text) {
  await client.send('Input.insertText', { text });
  await sleep(60);
}

/** Types each line as its own paragraph (Enter between lines). */
export async function typeParagraphLines(client, lines) {
  await focusEditorSurface(client);
  for (let index = 0; index < lines.length; index += 1) {
    await typeText(client, lines[index]);
    if (index < lines.length - 1) {
      await pressEnter(client);
    }
  }
  await sleep(150);
}

export async function paragraphDomState(client) {
  return evaluate(
    client,
    `(() => {
      const editor = document.querySelector(${JSON.stringify(EDITOR)});
      const prose = document.querySelector('.ProseMirror');
      const paragraphs = editor ? [...editor.querySelectorAll(':scope > p')] : [];
      const prosePs = prose ? [...prose.querySelectorAll(':scope > p')] : [];
      const gaps = paragraphs.slice(0, -1).map((p, index) => (
        paragraphs[index + 1].getBoundingClientRect().top - p.getBoundingClientRect().bottom
      ));
      const selected = editor ? editor.querySelectorAll('.block-is-selected, [data-block-selected="true"]').length : 0;
      return {
        editorParagraphs: paragraphs.length,
        proseMirrorParagraphs: prosePs.length,
        gaps,
        aligns: paragraphs.map((p) => p.getAttribute('data-align') || 'left'),
        effectiveAfter: paragraphs.map((p) => p.getAttribute('data-effective-space-after')),
        selected,
        minGap: gaps.length ? Math.min(...gaps) : 0,
      };
    })()`,
  );
}

const GUTTER_STATE = `(() => {
  const gutter = document.querySelector('.block-handle');
  const rect = gutter ? gutter.getBoundingClientRect() : null;
  const blocks = [...document.querySelectorAll(${JSON.stringify(`${EDITOR} > p`)})];
  const gutterBlock = rect ? blocks.findIndex((block) => {
    const box = block.getBoundingClientRect();
    return Math.abs(box.top - rect.top) < 2;
  }) : -1;
  return {
    gutterShown: gutter !== null && !gutter.hidden && (rect?.height ?? 0) > 0,
    gutterBlock,
    selectedCount: document.querySelector('[data-region="page-editor"]')?.editorCommands?.selectedBlockCount?.() ?? 0,
  };
})()`;

async function setShiftHeld(client, held) {
  await client.send('Input.dispatchKeyEvent', {
    type: held ? 'keyDown' : 'keyUp',
    key: 'Shift',
    code: 'ShiftLeft',
    windowsVirtualKeyCode: 16,
  });
  await sleep(40);
}

async function mouseClick(client, point, { modifiers = 0, holdShift = false } = {}) {
  if (holdShift) {
    await setShiftHeld(client, true);
  }
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: point.x, y: point.y, button: 'none',
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1, modifiers,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1, modifiers,
  });
  if (holdShift) {
    await setShiftHeld(client, false);
  }
  await sleep(120);
}

async function lineMidpoint(client, blockIndex, dx = 24, anchor = 'mid') {
  return evaluate(
    client,
    `(() => {
      const blocks = [...document.querySelectorAll(${JSON.stringify(`${EDITOR} > p`)})];
      const block = blocks[${blockIndex}];
      if (!block) return null;
      const rect = block.getBoundingClientRect();
      const y = ${JSON.stringify(anchor)} === 'top'
        ? Math.round(rect.top + Math.min(14, rect.height / 4))
        : Math.round(rect.top + rect.height / 2);
      return { x: Math.round(rect.left + ${dx}), y };
    })()`,
  );
}

async function waitGutterOnBlock(client, blockIndex) {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  let last = null;
  while (Date.now() < deadline) {
    const point = await lineMidpoint(client, blockIndex, 24, 'top');
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x: point.x, y: point.y, button: 'none',
    });
    await sleep(40);
    last = await evaluate(client, GUTTER_STATE);
    if (last.gutterShown && last.gutterBlock === blockIndex) {
      return last;
    }
  }
  throw new Error(`gutter did not align to block ${blockIndex}: ${JSON.stringify(last)}`);
}

async function glide(client, from, to, steps = 8) {
  for (let step = 1; step <= steps; step += 1) {
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: Math.round(from.x + ((to.x - from.x) * step) / steps),
      y: Math.round(from.y + ((to.y - from.y) * step) / steps),
      button: 'none',
    });
    await sleep(20);
  }
  await sleep(80);
}

async function pressGutterGripForBlock(client, blockIndex, modifiers = 0) {
  const line = await lineMidpoint(client, blockIndex);
  const grip = await evaluate(
    client,
    `(() => {
      const grip = document.querySelector('.block-gutter-grip');
      if (!grip) return null;
      const rect = grip.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  if (!grip) {
    throw new Error('block gutter grip is missing');
  }
  await glide(client, line, grip, 6);
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: grip.x, y: grip.y, button: 'none',
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: grip.x, y: grip.y, button: 'left', clickCount: 1, modifiers,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: grip.x, y: grip.y, button: 'left', clickCount: 1, modifiers,
  });
}

/** Shift-clicks blocks fromIndex through toIndex via gutter grips (user-style block selection). */
export async function selectBlockRangeWithGutter(client, fromIndex, toIndex) {
  await focusPage(client);
  await setShiftHeld(client, true);
  await setShiftHeld(client, true);
  for (const blockIndex of [fromIndex, toIndex]) {
    await waitGutterOnBlock(client, blockIndex);
    await pressGutterGripForBlock(client, blockIndex, 8);
    await sleep(120);
  }
  await setShiftHeld(client, false);
  await setShiftHeld(client, false);
  await sleep(150);
  const state = await evaluate(client, GUTTER_STATE);
  if (state.selectedCount !== toIndex - fromIndex + 1) {
    throw new Error(`expected ${toIndex - fromIndex + 1} blocks selected, got ${state.selectedCount}`);
  }
}

export async function clickMenuBar(client, label) {
  const point = await evaluate(
    client,
    `(() => {
      const button = [...document.querySelectorAll('.menu-button')].find(
        (node) => (node.textContent || '').trim().startsWith(${JSON.stringify(label)}),
      );
      if (!button) return null;
      const rect = button.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  if (!point) {
    throw new Error(`${label} menu is missing`);
  }
  await mouseClick(client, point);
}

export async function clickMenuItem(client, labelPart) {
  const point = await evaluate(
    client,
    `(() => {
      const item = [...document.querySelectorAll('[role="menuitem"]')].find(
        (node) => (node.textContent || '').includes(${JSON.stringify(labelPart)}),
      );
      if (!item) return null;
      const rect = item.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  if (!point) {
    throw new Error(`menu item ${labelPart} is missing`);
  }
  await mouseClick(client, point);
}

async function pressAltChord(client, key, code, virtualKey) {
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'Alt', code: 'AltLeft', windowsVirtualKeyCode: 18, modifiers: 1,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key, code, windowsVirtualKeyCode: virtualKey, modifiers: 1,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key, code, windowsVirtualKeyCode: virtualKey, modifiers: 1,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'Alt', code: 'AltLeft', windowsVirtualKeyCode: 18, modifiers: 0,
  });
  await sleep(150);
}

async function pressKey(client, key, code, virtualKey) {
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: virtualKey });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: virtualKey });
  await sleep(120);
}

/** Format > Paragraph via Alt+O then A so block selection survives (mouse menu clears it). */
export async function openFormatParagraphDialog(client) {
  await focusPage(client);
  await pressAltChord(client, 'o', 'KeyO', 79);
  // With an empty selection the first enabled Format item is a submenu, which opens and takes the next key.
  const submenuOpen = await evaluate(client, `[...document.querySelectorAll('[role="menu"]')].filter((node) => !node.hidden && (node.id || '').startsWith('menu-panel')).length > 1`);
  if (submenuOpen) {
    await pressKey(client, 'ArrowLeft', 'ArrowLeft', 37);
  }
  await pressKey(client, 'a', 'KeyA', 65);
  await sleep(300);
}

export async function paragraphPitchMetrics(client) {
  return evaluate(
    client,
    `(() => {
      const paragraphs = [...document.querySelectorAll(${JSON.stringify(`${EDITOR} > p`)})];
      const lineTops = (block) => {
        const range = document.createRange();
        const tops = [];
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
          if (node.textContent && node.textContent.length > 0) {
            range.selectNodeContents(node);
            for (const rect of range.getClientRects()) {
              if (rect.height <= 0) {
                continue;
              }
              if (!tops.some((top) => Math.abs(top - rect.top) < 1)) {
                tops.push(rect.top);
              }
            }
          }
          node = walker.nextNode();
        }
        tops.sort((a, b) => a - b);
        return tops;
      };
      const median = (values) => {
        if (values.length === 0) {
          return 0;
        }
        const sorted = [...values].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 === 0
          ? (sorted[mid - 1] + sorted[mid]) / 2
          : sorted[mid];
      };
      const perBlock = paragraphs.map((block) => {
        const tops = lineTops(block);
        const linePitches = tops.slice(1).map((top, index) => top - tops[index]);
        return {
          lineCount: tops.length,
          medianLinePitch: median(linePitches),
        };
      });
      const gaps = paragraphs.slice(0, -1).map((p, index) => (
        paragraphs[index + 1].getBoundingClientRect().top - p.getBoundingClientRect().bottom
      ));
      return {
        perBlock,
        gaps,
        medianLinePitch: median(perBlock.filter((b) => b.lineCount >= 2).map((b) => b.medianLinePitch)),
        medianParagraphGap: median(gaps),
        minGap: gaps.length ? Math.min(...gaps) : 0,
      };
    })()`,
  );
}

async function flushSpacingPaint(client) {
  await evaluate(
    client,
    `(() => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    }))()`,
  );
  await sleep(80);
}

async function setDialogSpinByLabel(client, labelIncludes, text) {
  const point = await evaluate(
    client,
    `(() => {
      const field = [...document.querySelectorAll('.dir-paragraph-field-row')].find(
        (node) => (node.textContent || '').includes(${JSON.stringify(labelIncludes)}),
      );
      const spin = field?.querySelector('.dir-input');
      if (!(spin instanceof HTMLInputElement)) return null;
      const rect = spin.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  if (!point) {
    throw new Error(`dialog spin ${labelIncludes} missing`);
  }
  await mouseClick(client, point);
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17,
  });
  await client.send('Input.insertText', { text: String(text) });
  await sleep(80);
}

async function clickParagraphDialogOk(client) {
  await evaluate(client, `(() => {
    const ok = document.querySelector('[data-paragraph-dialog] .dir-btn--primary');
    if (!ok) throw new Error('paragraph dialog OK missing');
    ok.click();
  })()`);
  await sleep(400);
}

export async function applyParagraphDialogWholeDocumentAfterZero(client) {
  await openFormatParagraphDialog(client);
  await setDialogSpinByLabel(client, 'After', '0');
  await clickParagraphDialogOk(client);
  await flushSpacingPaint(client);
}

export async function applyParagraphDialogLineSpacingToSelection(client, rule) {
  await openFormatParagraphDialog(client);
  await evaluate(
    client,
    `(() => {
      const form = document.querySelector('[data-paragraph-dialog]');
      if (!form) throw new Error('paragraph dialog missing');
      const lineSelect = [...form.querySelectorAll('select.dir-select')].find(
        (select) => select.closest('.dir-paragraph-field-row')?.textContent?.includes('Line spacing'),
      );
      if (!(lineSelect instanceof HTMLSelectElement)) throw new Error('line spacing select missing');
      lineSelect.value = ${JSON.stringify(rule)};
      lineSelect.dispatchEvent(new Event('change', { bubbles: true }));
      const selected = [...form.querySelectorAll('input[type="radio"]')].find(
        (input) => input.parentElement?.textContent?.includes('Selected blocks'),
      );
      selected?.click();
    })()`,
  );
  await clickParagraphDialogOk(client);
  await flushSpacingPaint(client);
}

export async function applyParagraphDialogCenterToSelection(client) {
  await evaluate(
    client,
    `(() => {
      const form = document.querySelector('[data-paragraph-dialog]');
      if (!form) throw new Error('paragraph dialog missing');
      const align = form.querySelector('select.dir-select');
      if (align instanceof HTMLSelectElement) {
        align.value = 'center';
        align.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const selected = [...form.querySelectorAll('input[type="radio"]')].find(
        (input) => input.parentElement?.textContent?.includes('Selected blocks'),
      );
      selected?.click();
      const ok = form.querySelector('.dir-btn--primary');
      ok?.click();
    })()`,
  );
  await sleep(300);
}