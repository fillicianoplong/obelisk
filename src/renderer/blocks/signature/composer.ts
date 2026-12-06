import { pageThemeIsDark } from '../../../shared/drawing/colors.js';
import {
  paintSignatureStrokes,
  signatureStrokeForTool,
  type SignatureInkTool,
} from './signature-paint.js';
import { pngFromStrokes, pngFromTypedText, type SignatureStroke, type SignatureStrokePoint } from './raster.js';

type ComposerMode = 'draw' | 'type' | 'image';

const PAD_HEIGHT = 96;

/**
 * Inline signature maker: draw, type in the script font, or pick an image.
 * The signature line itself stays on the block, under this area.
 */
export class SignatureComposer {
  readonly root: HTMLElement;

  private readonly onBytes: (bytes: Uint8Array) => void;

  private readonly strokes: SignatureStroke[] = [];

  private readonly canvas: HTMLCanvasElement;

  private readonly typeInput: HTMLInputElement;

  private readonly error: HTMLElement;

  private readonly panels: Record<ComposerMode, HTMLElement>;

  private activeStroke: SignatureStroke | null = null;

  private drawInkTool: SignatureInkTool = 'pen';

  constructor(doc: Document, onBytes: (bytes: Uint8Array) => void) {
    this.onBytes = onBytes;
    this.root = doc.createElement('div');
    this.root.className = 'signature-composer';
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', 'Create a signature');

    const tabs = doc.createElement('div');
    tabs.className = 'signature-composer-tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Create signature by');

    const drawPanel = doc.createElement('div');
    drawPanel.className = 'signature-composer-panel';
    const drawTools = doc.createElement('div');
    drawTools.className = 'signature-composer-draw-tools';
    drawTools.setAttribute('role', 'toolbar');
    drawTools.setAttribute('aria-label', 'Signature drawing tools');
    for (const tool of ['pen', 'highlighter'] as const) {
      const inkButton = doc.createElement('button');
      inkButton.type = 'button';
      inkButton.className = 'signature-composer-draw-tool';
      inkButton.textContent = tool === 'pen' ? 'Pen' : 'Highlighter';
      inkButton.setAttribute('aria-pressed', tool === this.drawInkTool ? 'true' : 'false');
      inkButton.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.drawInkTool = tool;
        for (const node of drawTools.querySelectorAll<HTMLButtonElement>('.signature-composer-draw-tool')) {
          node.setAttribute('aria-pressed', node === inkButton ? 'true' : 'false');
        }
      });
      drawTools.append(inkButton);
    }
    this.canvas = doc.createElement('canvas');
    this.canvas.className = 'signature-composer-pad';
    this.canvas.setAttribute('aria-label', 'Draw a signature');
    const useDraw = button(doc, 'Use drawing');
    useDraw.addEventListener('click', () => {
      void this.commitDrawing();
    });
    drawPanel.append(drawTools, this.canvas, useDraw);

    const typePanel = doc.createElement('div');
    typePanel.className = 'signature-composer-panel';
    typePanel.hidden = true;
    this.typeInput = doc.createElement('input');
    this.typeInput.type = 'text';
    this.typeInput.className = 'signature-composer-type';
    this.typeInput.setAttribute('aria-label', 'Typed signature');
    this.typeInput.autocomplete = 'off';
    this.typeInput.spellcheck = false;
    const useType = button(doc, 'Use typed signature');
    useType.addEventListener('click', () => {
      void this.commitTyped();
    });
    typePanel.append(this.typeInput, useType);

    const imagePanel = doc.createElement('div');
    imagePanel.className = 'signature-composer-panel signature-composer-drop';
    imagePanel.hidden = true;
    imagePanel.tabIndex = 0;
    const hint = doc.createElement('p');
    hint.className = 'signature-composer-hint';
    hint.textContent = 'Drag an image here, paste one, or ';
    const pick = doc.createElement('button');
    pick.type = 'button';
    pick.className = 'signature-composer-pick';
    pick.textContent = 'choose a file';
    hint.append(pick, doc.createTextNode('.'));
    const input = doc.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/gif,image/webp';
    input.hidden = true;
    imagePanel.append(hint, input);
    pick.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      input.click();
    });
    input.addEventListener('change', () => {
      const file = input.files?.item(0) ?? null;
      input.value = '';
      if (file !== null) {
        void this.readFile(file);
      }
    });
    imagePanel.addEventListener('dragover', (event) => {
      event.preventDefault();
      imagePanel.classList.add('signature-composer-drop--active');
    });
    imagePanel.addEventListener('dragleave', () => {
      imagePanel.classList.remove('signature-composer-drop--active');
    });
    imagePanel.addEventListener('drop', (event) => {
      event.preventDefault();
      event.stopPropagation();
      imagePanel.classList.remove('signature-composer-drop--active');
      const file = event.dataTransfer?.files.item(0) ?? null;
      if (file !== null) {
        void this.readFile(file);
      }
    });
    imagePanel.addEventListener('paste', (event) => {
      const file = event.clipboardData?.files.item(0) ?? null;
      if (file === null || !file.type.startsWith('image/')) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      void this.readFile(file);
    });

    this.panels = { draw: drawPanel, type: typePanel, image: imagePanel };
    const tabLabels: Record<ComposerMode, string> = {
      draw: 'Draw',
      type: 'Type',
      image: 'Image',
    };
    (['draw', 'type', 'image'] as const).forEach((mode) => {
      const tab = doc.createElement('button');
      tab.type = 'button';
      tab.className = 'signature-composer-tab';
      tab.setAttribute('role', 'tab');
      tab.dataset.mode = mode;
      tab.textContent = tabLabels[mode];
      tab.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.setMode(mode);
      });
      tabs.append(tab);
    });

    this.error = doc.createElement('p');
    this.error.className = 'signature-composer-error';
    this.error.setAttribute('role', 'alert');
    this.error.hidden = true;

    this.root.append(tabs, drawPanel, typePanel, imagePanel, this.error);
    this.bindPad();
    this.setMode('draw');
  }

  setError(message: string | null): void {
    if (message === null || message.length === 0) {
      this.error.hidden = true;
      this.error.textContent = '';
      return;
    }
    this.error.hidden = false;
    this.error.textContent = message;
  }

  private setMode(mode: ComposerMode): void {
    this.setError(null);
    (Object.keys(this.panels) as ComposerMode[]).forEach((key) => {
      this.panels[key].hidden = key !== mode;
    });
    for (const tab of this.root.querySelectorAll<HTMLButtonElement>('.signature-composer-tab')) {
      tab.setAttribute('aria-selected', tab.dataset.mode === mode ? 'true' : 'false');
    }
    if (mode === 'draw') {
      this.paint();
    }
  }

  private padSize(): { width: number; height: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      width: rect.width > 0 ? rect.width : 320,
      height: rect.height > 0 ? rect.height : PAD_HEIGHT,
    };
  }

  private async commitDrawing(): Promise<void> {
    const bytes = await pngFromStrokes(this.strokes, this.padSize());
    if (bytes === null) {
      this.setError('Draw a signature first.');
      return;
    }
    this.onBytes(bytes);
  }

  private async commitTyped(): Promise<void> {
    const fonts = this.root.ownerDocument.fonts;
    if (fonts !== undefined && typeof fonts.load === 'function') {
      try {
        await fonts.load('64px "Dancing Script"');
      } catch {
        // The canvas falls back to a generic face if the script font is not ready.
      }
    }
    const bytes = await pngFromTypedText(this.typeInput.value, this.padSize());
    if (bytes === null) {
      this.setError('Type a signature first.');
      return;
    }
    this.onBytes(bytes);
  }

  private async readFile(file: File): Promise<void> {
    if (!file.type.startsWith('image/')) {
      this.setError('Choose a PNG, JPEG, GIF, or WebP image.');
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    this.setError(null);
    this.onBytes(bytes);
  }

  private bindPad(): void {
    const point = (event: PointerEvent): SignatureStrokePoint => {
      const rect = this.canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    this.canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.canvas.setPointerCapture(event.pointerId);
      this.activeStroke = signatureStrokeForTool({ tool: this.drawInkTool, color: '', widthKey: 'medium' }, point(event));
      this.paint();
    });
    this.canvas.addEventListener('pointermove', (event) => {
      if (this.activeStroke === null) {
        return;
      }
      event.preventDefault();
      this.activeStroke.points.push(point(event));
      this.paint();
    });
    const finish = (event: PointerEvent): void => {
      if (this.activeStroke === null) {
        return;
      }
      event.preventDefault();
      const stroke = this.activeStroke;
      this.activeStroke = null;
      if (stroke.points.length >= 2) {
        this.strokes.push(stroke);
      }
      this.paint();
    };
    this.canvas.addEventListener('pointerup', finish);
    this.canvas.addEventListener('pointercancel', finish);
  }

  private paint(): void {
    const ctx = this.canvas.getContext('2d');
    if (ctx === null) {
      return;
    }
    const rect = this.canvas.getBoundingClientRect();
    const width = rect.width > 0 ? rect.width : 320;
    const height = rect.height > 0 ? rect.height : PAD_HEIGHT;
    const ratio = this.canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1;
    const pixelWidth = Math.max(1, Math.round(width * ratio));
    const pixelHeight = Math.max(1, Math.round(height * ratio));
    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const list = this.activeStroke === null ? this.strokes : [...this.strokes, this.activeStroke];
    const darkTheme = pageThemeIsDark(this.canvas.ownerDocument);
    paintSignatureStrokes(ctx, list, width, height, { darkTheme });
  }
}

function button(doc: Document, label: string): HTMLButtonElement {
  const node = doc.createElement('button');
  node.type = 'button';
  node.className = 'signature-composer-apply';
  node.textContent = label;
  return node;
}
