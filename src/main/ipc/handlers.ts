import type { InvokeChannel } from '../../shared/ipc/channels.js';
import { ipcError, type IpcErrorResult } from '../../shared/ipc/errors.js';
import type { RequestMap, ResultMap } from '../../shared/ipc/types.js';
import type { ExportService } from '../export/service.js';
import type { FileService } from '../file/service.js';
import type { SessionHandlerOptions } from './session.js';
import { handleSessionLaunchPlan, handleSessionSet } from './session.js';
import { handleRecentsList, handleRecentsOpen } from './recents.js';
import type { RecentsStore } from '../recents/store.js';
import type { PrintService } from '../print/service.js';

export type IpcHandler<C extends InvokeChannel> = (
  request: RequestMap[C],
) => ResultMap[C] | Promise<ResultMap[C]>;

export type IpcHandlerMap = { [C in InvokeChannel]: IpcHandler<C> };

function notReady(channel: InvokeChannel): IpcErrorResult {
  return ipcError('NOT_IMPLEMENTED', `${channel} is not available yet.`);
}

export function createStubHandlers(): IpcHandlerMap {
  return {
    'file:open': () => notReady('file:open'),
    'file:save': (_request) => notReady('file:save'),
    'file:saveAs': (_request) => notReady('file:saveAs'),
    'file:image': (_request) => notReady('file:image'),
    'session:set': (_request) => notReady('session:set'),
    'session:launchPlan': () => notReady('session:launchPlan'),
    'export:run': (_request) => notReady('export:run'),
    'print:run': (_request) => notReady('print:run'),
    'prefs:get': (_request) => notReady('prefs:get'),
    'prefs:set': (_request) => notReady('prefs:set'),
    'sig:list': () => notReady('sig:list'),
    'sig:get': (_request) => notReady('sig:get'),
    'sig:save': (_request) => notReady('sig:save'),
    'sig:delete': (_request) => notReady('sig:delete'),
    'recovery:put': (_request) => notReady('recovery:put'),
    'recovery:list': () => notReady('recovery:list'),
    'recovery:restore': (_request) => notReady('recovery:restore'),
    'recovery:drop': (_request) => notReady('recovery:drop'),
    'link:open': (_request) => notReady('link:open'),
    'spell:add': (_request) => notReady('spell:add'),
    'spell:check': (_request) => notReady('spell:check'),
    'spell:suggest': (_request) => notReady('spell:suggest'),
    'clipboard:read': () => notReady('clipboard:read'),
    'clipboard:write': () => notReady('clipboard:write'),
    'file:launchWait': () => notReady('file:launchWait'),
    'image:pick': () => notReady('image:pick'),
    'recents:list': () => notReady('recents:list'),
    'recents:open': (_request) => notReady('recents:open'),
    'menu:popup': (_request) => notReady('menu:popup'),
  };
}

// file:open shows the dialog and decodes. file:save and file:saveAs write.
// A handle main did not issue is refused before anything is read or written.
export function createAppHandlers(
  files: FileService,
  exports: ExportService,
  session?: SessionHandlerOptions,
  recents?: RecentsStore,
  printing?: PrintService,
): IpcHandlerMap {
  return {
    ...createStubHandlers(),
    'file:open': () => files.openFromDialog(),
    'file:save': (request) => files.save(request),
    'file:saveAs': (request) => files.saveAs(request),
    'session:set': (request) => {
      if (session === undefined) {
        return files.retainOpenHandles(request.handles);
      }
      return handleSessionSet(request, session, request.flush === true);
    },
    'session:launchPlan': () => (
      session === undefined
        ? notReady('session:launchPlan')
        : handleSessionLaunchPlan(session)
    ),
    'recents:list': () => (recents === undefined ? notReady('recents:list') : handleRecentsList(recents)),
    'recents:open': (request) => (
      recents === undefined
        ? notReady('recents:open')
        : handleRecentsOpen(request, recents, files)
    ),
    'export:run': (request) => {
      if (request.handle !== null) {
        const blocked = files.guardHandle(request.handle);
        if (blocked) {
          return blocked;
        }
      }
      return exports.run(request);
    },
    'print:run': (request) => {
      if (printing === undefined) {
        return notReady('print:run');
      }
      return printing.run(request);
    },
  };
}
