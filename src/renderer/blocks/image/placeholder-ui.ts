import { NodeSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { preferredClipboardImageIndex } from '../../../shared/clipboard-image-types.js';

function imageFilesFromTransfer(data: DataTransfer): File[] {
  const files: File[] = [];
  const list = data.files;
  if (list !== undefined) {
    for (let index = 0; index < list.length; index += 1) {
      const file = list.item(index);
      if (file !== null && file.type.startsWith('image/')) {
        files.push(file);
      }
    }
  }
  if (files.length === 0) {
    const items = data.items;
    if (items !== undefined) {
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        if (item === undefined || item.kind !== 'file' || !item.type.startsWith('image/')) {
          continue;
        }
        const file = item.getAsFile();
        if (file !== null) {
          files.push(file);
        }
      }
    }
  }
  const preferred = preferredClipboardImageIndex(files.map((file) => file.type));
  if (preferred <= 0) {
    return files;
  }
  return [files[preferred], ...files.slice(0, preferred), ...files.slice(preferred + 1)];
}

export function transferHasImage(data: DataTransfer | null): boolean {
  if (data === null) {
    return false;
  }
  const files = data.files;
  if (files !== undefined) {
    for (let index = 0; index < files.length; index += 1) {
      const file = files.item(index);
      if (file !== null && file.type.startsWith('image/')) {
        return true;
      }
    }
  }
  const items = data.items;
  if (items === undefined) {
    return false;
  }
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (item !== undefined && item.kind === 'file' && item.type.startsWith('image/')) {
      return true;
    }
  }
  return false;
}

export async function imageBytesFromTransfer(data: DataTransfer | null): Promise<Uint8Array | null> {
  if (data === null) {
    return null;
  }
  const files = imageFilesFromTransfer(data);
  if (files.length > 0) {
    return new Uint8Array(await files[0].arrayBuffer());
  }
  return null;
}

export interface ImagePlaceholderUi {
  root: HTMLElement;
  destroy: () => void;
  setError: (message: string | null) => void;
}

/**
 * Empty image block: drag-and-drop, a file picker, and paste.
 * Paste is taken while this area is focused or the block is selected.
 */
export function createImagePlaceholderUi(
  view: EditorView,
  isActive: () => boolean,
  onBytes: (bytes: Uint8Array) => void,
): ImagePlaceholderUi {
  const doc = view.dom.ownerDocument;
  const root = doc.createElement('div');
  root.className = 'image-placeholder';
  root.tabIndex = 0;
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Add an image');

  const text = doc.createElement('p');
  text.className = 'image-placeholder-text';
  text.append('Drag an image here, paste one, or ');
  const pick = doc.createElement('button');
  pick.type = 'button';
  pick.className = 'image-placeholder-pick';
  pick.textContent = 'choose a file';
  text.append(pick);
  text.append('.');

  const input = doc.createElement('input');
  input.type = 'file';
  input.accept = 'image/png,image/jpeg,image/gif,image/webp';
  input.hidden = true;
  input.setAttribute('aria-label', 'Choose an image file');

  const error = doc.createElement('p');
  error.className = 'image-placeholder-error';
  error.setAttribute('role', 'alert');
  error.hidden = true;

  root.append(text, input, error);

  const setError = (message: string | null): void => {
    if (message === null || message.length === 0) {
      error.hidden = true;
      error.textContent = '';
      return;
    }
    error.hidden = false;
    error.textContent = message;
  };

  const takeBytes = (bytes: Uint8Array | null, emptyMessage: string): void => {
    if (bytes === null) {
      setError(emptyMessage);
      return;
    }
    setError(null);
    onBytes(bytes);
  };

  pick.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    input.click();
  });
  input.addEventListener('change', () => {
    const file = input.files?.item(0) ?? null;
    input.value = '';
    if (file === null) {
      return;
    }
    void file.arrayBuffer().then((buffer) => {
      takeBytes(new Uint8Array(buffer), 'Choose an image file.');
    });
  });

  root.addEventListener('dragover', (event) => {
    event.preventDefault();
    event.stopPropagation();
    root.classList.add('image-placeholder--active');
  });
  root.addEventListener('dragleave', () => {
    root.classList.remove('image-placeholder--active');
  });
  root.addEventListener('drop', (event) => {
    event.preventDefault();
    event.stopPropagation();
    root.classList.remove('image-placeholder--active');
    void imageBytesFromTransfer(event.dataTransfer).then((bytes) => {
      takeBytes(bytes, 'Drop a PNG, JPEG, GIF, or WebP image.');
    });
  });
  root.addEventListener('paste', (event) => {
    if (!transferHasImage(event.clipboardData)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void imageBytesFromTransfer(event.clipboardData).then((bytes) => {
      takeBytes(bytes, 'Paste a PNG, JPEG, GIF, or WebP image.');
    });
  });
  root.addEventListener('mousedown', (event) => {
    const target = event.target;
    if (target instanceof Element && target.closest('button, input') !== null) {
      return;
    }
    event.preventDefault();
    root.focus();
  });

  const onEditorPaste = (event: ClipboardEvent): void => {
    if (!isActive() || !transferHasImage(event.clipboardData)) {
      return;
    }
    const target = event.target;
    const onPlaceholder = target instanceof Node && root.contains(target);
    const focused = doc.activeElement === root;
    if (!onPlaceholder && !focused && !blockSelected(view, root)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void imageBytesFromTransfer(event.clipboardData).then((bytes) => {
      if (bytes === null || !isActive()) {
        return;
      }
      setError(null);
      onBytes(bytes);
    });
  };
  view.dom.addEventListener('paste', onEditorPaste, true);

  return {
    root,
    setError,
    destroy() {
      view.dom.removeEventListener('paste', onEditorPaste, true);
    },
  };
}

function blockSelected(view: EditorView, root: HTMLElement): boolean {
  if (!(view.state.selection instanceof NodeSelection)) {
    return false;
  }
  let pos: number;
  try {
    pos = view.posAtDOM(root, 0);
  } catch {
    return false;
  }
  if (pos < 0) {
    return false;
  }
  const { from, to } = view.state.selection;
  return from <= pos && pos < to;
}
