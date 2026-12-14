import { app, BrowserWindow, clipboard, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron';
import { SpellHost } from '../spell/utility-host.js';
import { readInUtilityProcess } from '../codec/utility-host.js';
import { createExportService } from '../export/service.js';
import { createPrintService } from '../print/service.js';
import { registerElectronPdfBackend } from '../print/register.js';
import { createFileService } from '../file/service.js';
import { pickOpenDialogOwner, type OpenDialogOptions } from '../file/openDialog.js';
import type { ReplacePromptOptions, SaveDialogOptions, SaveDialogResult } from '../file/saveDialog.js';
import { ipcError } from '../../shared/ipc/errors.js';
import { openAllowedLink } from '../security/links.js';
import { readClipboardItems } from '../clipboard/read.js';
import { loadClipboardImageSource } from '../clipboard/original-image.js';
import { writeClipboardPayload } from '../clipboard/write.js';
import { waitForLaunchDelivery } from '../file/launch-delivery.js';
import { createRecoveryService } from '../recoveryStore/service.js';
import { handlePrefsGet, handlePrefsSet, type PrefsHandlerOptions } from './prefs.js';
import {
  handleSigDelete,
  handleSigGet,
  handleSigList,
  handleSigSave,
} from './sig.js';
import { bindIpcHandlers, type IpcMainLike } from './bind.js';
import { createAppHandlers } from './handlers.js';
import { imageOpenDialogOptions, pickImageFile } from '../images/pick.js';
import { createIpcRegistry } from './registry.js';
import { recentsStore } from '../recents/store.js';
import { preferencesStore } from '../preferences/store.js';
import { handleSessionSetBlocking } from './session.js';
import { flushAllSessionStores } from '../session/store.js';
import { parseInvokeRequest } from '../../shared/ipc/validate.js';
import { markProcessQuitting } from '../process-lifecycle.js';

function dialogOwner(): { window: BrowserWindow } | null {
  return pickOpenDialogOwner(
    BrowserWindow.getAllWindows().map((window) => ({
      destroyed: window.isDestroyed(),
      focused: window.isFocused(),
      window,
    })),
  );
}

function clipboardFilePath(): string {
  const clipboardEx = clipboard as {
    availableFormats?: () => string[];
    readBuffer?: (type: string) => Buffer;
  };
  try {
    const formats = typeof clipboardEx.availableFormats === 'function'
      ? clipboardEx.availableFormats()
      : [];
    if (formats.includes('FileNameW') && typeof clipboardEx.readBuffer === 'function') {
      return clipboardEx.readBuffer.call(clipboard, 'FileNameW').toString('ucs2').split('\0').join('').trim();
    }
  } catch {
    return '';
  }
  return '';
}

function fileDialogsCancelled(): boolean {
  return process.env.OBELISK_CANCEL_FILE_DIALOGS === '1';
}

async function showOpenDialog(options: OpenDialogOptions): Promise<{ canceled: boolean; filePaths: string[] }> {
  if (fileDialogsCancelled()) {
    return { canceled: true, filePaths: [] };
  }
  const owner = dialogOwner();
  const result = owner
    ? await dialog.showOpenDialog(owner.window, options)
    : await dialog.showOpenDialog(options);
  return { canceled: result.canceled, filePaths: result.filePaths };
}

async function showSaveDialog(options: SaveDialogOptions): Promise<SaveDialogResult> {
  if (fileDialogsCancelled()) {
    return { canceled: true, filePath: '' };
  }
  const owner = dialogOwner();
  const result = owner
    ? await dialog.showSaveDialog(owner.window, options)
    : await dialog.showSaveDialog(options);
  return { canceled: result.canceled, filePath: result.filePath };
}

async function confirmReplace(options: ReplacePromptOptions): Promise<boolean> {
  const owner = dialogOwner();
  const box = {
    type: 'warning' as const,
    title: options.title,
    message: options.message,
    buttons: [...options.buttons],
    cancelId: options.cancelId,
    defaultId: options.defaultId,
    noLink: true,
  };
  const result = owner
    ? await dialog.showMessageBox(owner.window, box)
    : await dialog.showMessageBox(box);
  return result.response === 0;
}

export function installIpc(
  ipc: IpcMainLike = wrapIpcMain(),
  prefsOptions?: Pick<PrefsHandlerOptions, 'onThemeChanged'>,
): ReturnType<typeof createFileService> {
  const userDataPath = app.getPath('userData');
  const recents = recentsStore(userDataPath);
  const preferenceStore = preferencesStore(userDataPath);
  const lastSaveDirectory = (): string | undefined => {
    const value = preferenceStore.getValue('lastFileDirectory');
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  };
  const rememberSaveDirectory = (directory: string): void => {
    if (directory.length > 0) {
      void preferenceStore.applyEntry({ key: 'lastFileDirectory', value: directory });
    }
  };
  const files = createFileService({
    showOpenDialog,
    showSaveDialog,
    confirmReplace,
    readObk: (filePath) => readInUtilityProcess(filePath),
    documentsDirectory: () => app.getPath('documents'),
    writer: app.getVersion(),
    privateAppData: [userDataPath],
    onDocumentOpened: (filePath, name) => {
      recents.touch(filePath, name);
    },
    lastSaveDirectory,
    rememberSaveDirectory,
  });
  const exports = createExportService({
    showExportDialog: showSaveDialog,
    confirmReplace,
    lookupHandle: (handle) => files.handles.lookup(handle),
    documentsDirectory: () => app.getPath('documents'),
    privateAppData: [userDataPath],
    platform: process.platform,
    lastSaveDirectory,
    rememberSaveDirectory,
  });
  registerElectronPdfBackend(__dirname);
  const printing = createPrintService({
    owner: () => {
      const window = BrowserWindow.getAllWindows().find((item) => !item.isDestroyed() && item.isVisible());
      return window ?? null;
    },
    showPrintWindow: (_printWindow, parent) => {
      if (parent !== null && !parent.isDestroyed()) {
        parent.focus();
      }
    },
  });
  const userData = () => app.getPath('userData');
  const recovery = createRecoveryService({
    userData,
    writer: app.getVersion(),
    readObk: (filePath) => readInUtilityProcess(filePath),
    privateAppData: [userData()],
  });
  const sessionOptions = { userData, files, recovery };
  const registry = createIpcRegistry(createAppHandlers(files, exports, sessionOptions, recents, printing));
  const spell = new SpellHost(userData, () => app.getAppPath());
  registry.setHandler('spell:add', async (request) => {
    try {
      await spell.add(request.word);
      return { status: 'ok' };
    } catch {
      return ipcError('NOT_IMPLEMENTED', 'The spelling dictionary is not available.');
    }
  });
  registry.setHandler('sig:list', () => handleSigList({ userData }));
  registry.setHandler('sig:get', (request) => handleSigGet(request, { userData }));
  registry.setHandler('sig:save', (request) => handleSigSave(request, { userData }));
  registry.setHandler('sig:delete', (request) => handleSigDelete(request, { userData }));
  registry.setHandler('spell:check', async (request) => {
    try {
      const misspelled = await spell.check(request.words);
      return { status: 'ok', misspelled };
    } catch {
      return ipcError('NOT_IMPLEMENTED', 'The spelling dictionary is not available.');
    }
  });
  registry.setHandler('image:pick', async () => pickImageFile({
    pickPath: async () => showOpenDialog(imageOpenDialogOptions()),
  }));
  registry.setHandler('recovery:put', (request) => recovery.put(request));
  registry.setHandler('recovery:list', () => recovery.list());
  registry.setHandler('recovery:restore', (request) => recovery.restore(request));
  registry.setHandler('recovery:drop', (request) => recovery.drop(request));
  registry.setHandler('file:launchWait', async () => {
    try {
      await waitForLaunchDelivery();
      return { status: 'ok' as const };
    } catch {
      return ipcError('EBUSY_EXHAUSTED', 'Launch paths could not finish opening.');
    }
  });
  registry.setHandler('menu:popup', async (request) => {
    const owner = BrowserWindow.getFocusedWindow()
      ?? BrowserWindow.getAllWindows().find((item) => !item.isDestroyed()) ?? null;
    if (owner === null || owner.isDestroyed()) {
      return ipcError('EACCES', 'The menu could not be opened.');
    }
    const { popupNativeMenu } = await import('../menus/native-popup.js');
    const command = await popupNativeMenu(
      owner,
      request.items,
      Math.round(request.x),
      Math.round(request.y),
    );
    return { status: 'ok' as const, command };
  });
  registry.setHandler('clipboard:write', async (request) => {
    try {
      await writeClipboardPayload(request);
      return { status: 'ok' as const };
    } catch {
      return ipcError('EACCES', 'The clipboard could not be written.');
    }
  });
  registry.setHandler('clipboard:read', async () => {
    try {
      const readNative = (): Uint8Array | null => {
        const clipboardEx = clipboard as {
          availableFormats?: () => string[];
          readBuffer?: (type: string) => Buffer;
          readImage?: () => Electron.NativeImage;
        };
        const formats = typeof clipboardEx.availableFormats === 'function'
          ? clipboardEx.availableFormats()
          : [];
        if (typeof clipboardEx.readBuffer === 'function') {
          for (const type of ['image/gif', 'image/webp']) {
            if (!formats.includes(type)) {
              continue;
            }
            const buffer = clipboardEx.readBuffer(type);
            if (buffer.byteLength > 0) {
              return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
            }
          }
        }
        if (typeof clipboardEx.readImage === 'function') {
          const image = clipboardEx.readImage();
          if (!image.isEmpty()) {
            const png = image.toPNG();
            return new Uint8Array(png.buffer, png.byteOffset, png.byteLength);
          }
        }
        return null;
      };
      const readOnce = async () => {
        const [plain, items] = await Promise.all([
          clipboard.readText().catch(() => ''),
          clipboard.read().catch(() => [] as Electron.ClipboardItem[]),
        ]);
        let native: Uint8Array | null = null;
        try {
          native = readNative();
        } catch {
          native = null;
        }
        return readClipboardItems(items, plain, native, {
          loadImageSource: loadClipboardImageSource,
          filePath: clipboardFilePath(),
        });
      };
      let payload = await readOnce();
      for (let attempt = 0; attempt < 6 && payload.text.length === 0 && payload.html.length === 0; attempt += 1) {
        await new Promise((resolve) => {
          setTimeout(resolve, 80);
        });
        payload = await readOnce();
      }
      return { status: 'ok', ...payload };
    } catch {
      return ipcError('EACCES', 'The clipboard could not be read.');
    }
  });
  registry.setHandler('spell:suggest', async (request) => {
    try {
      const result = await spell.suggest(request.word);
      return { status: 'ok', misspelled: result.misspelled, suggestions: result.suggestions };
    } catch {
      return ipcError('NOT_IMPLEMENTED', 'The spelling dictionary is not available.');
    }
  });
  registry.setHandler('link:open', (request) => openAllowedLink(request.address, {
    openExternal: (href) => shell.openExternal(href),
  }));
  const prefs: PrefsHandlerOptions = {
    userData,
    onThemeChanged: prefsOptions?.onThemeChanged,
  };
  registry.setHandler('prefs:get', (request) => handlePrefsGet(request, prefs));
  registry.setHandler('prefs:set', (request) => handlePrefsSet(request, prefs));
  let sessionFlushedForQuit = false;
  app.on('before-quit', (event) => {
    if (sessionFlushedForQuit) {
      return;
    }
    event.preventDefault();
    void flushAllSessionStores().finally(() => {
      sessionFlushedForQuit = true;
      markProcessQuitting();
      app.quit();
    });
  });
  app.on('will-quit', () => {
    spell.shutdown();
  });
  bindIpcHandlers(ipc, registry);
  ipcMain.on('session:set-sync', (event, raw) => {
    const parsed = parseInvokeRequest('session:set', [raw]);
    if (!parsed.ok) {
      event.returnValue = ipcError('INVALID_ARGUMENT', 'The session payload was invalid.');
      return;
    }
    const request = parsed.request as import('../../shared/ipc/types.js').SessionSetRequest;
    event.returnValue = handleSessionSetBlocking(request, sessionOptions);
  });
  return files;
}

function wrapIpcMain(): IpcMainLike {
  return {
    handle(channel, listener) {
      ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => listener(event, ...args));
    },
  };
}
