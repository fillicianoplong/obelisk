import { app, type BrowserWindow } from 'electron';
import { relaunchAfterCrash } from './crash-relaunch.js';

let quitting = false;
let userDataDir = '';

export function setCrashRelaunchUserData(dir: string): void {
  userDataDir = dir;
}

export function markProcessQuitting(): void {
  quitting = true;
}

export function processIsQuitting(): boolean {
  return quitting;
}

export function installMainProcessLifecycle(mainWindowRef: () => BrowserWindow | null): void {
  const fatal = (label: string, detail: string): void => {
    if (quitting) {
      return;
    }
    quitting = true;
    console.error(`${label} ${detail}`);
    const window = mainWindowRef();
    if (window !== null && !window.isDestroyed()) {
      window.destroy();
    }
    if (userDataDir.length > 0) {
      relaunchAfterCrash(userDataDir);
      return;
    }
    app.exit(1);
  };

  app.on('child-process-gone', (_event, details) => {
    if (details.type === 'GPU' && details.reason !== 'clean-exit') {
      fatal('Child process gone:', `type=${details.type} reason=${details.reason} exitCode=${details.exitCode}`);
    }
  });

  process.on('uncaughtException', (error) => {
    fatal('Uncaught exception:', error instanceof Error ? error.stack ?? error.message : String(error));
  });

  process.on('unhandledRejection', (reason) => {
    fatal('Unhandled rejection:', reason instanceof Error ? reason.stack ?? reason.message : String(reason));
  });

  app.on('will-quit', () => {
    quitting = true;
    app.releaseSingleInstanceLock();
  });
}

export function handleRendererProcessGone(
  window: BrowserWindow,
  details: { reason: string; exitCode: number },
): void {
  if (quitting) {
    return;
  }
  quitting = true;
  console.error(
    `Renderer process gone: reason=${details.reason} exitCode=${details.exitCode}`,
  );
  if (!window.isDestroyed()) {
    window.destroy();
  }
  if (userDataDir.length > 0) {
    relaunchAfterCrash(userDataDir);
    return;
  }
  app.exit(1);
}