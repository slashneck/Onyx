import { app, BrowserWindow, ipcMain } from 'electron';
// Named import on purpose: electron-updater is CommonJS with no default export,
// so a default import compiles to `require(...).default`, which is undefined.
import { autoUpdater } from 'electron-updater';
import type { UpdateStatus } from '../shared/types';

/** Re-check this often while the app stays open. */
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

let timer: NodeJS.Timeout | null = null;
let latest: UpdateStatus = { state: 'idle' };

function publish(window: BrowserWindow | null, status: UpdateStatus): void {
  latest = status;
  if (window && !window.isDestroyed()) window.webContents.send('onyx:update-status', status);
}

/**
 * Background updates from GitHub releases.
 *
 * Downloads happen on their own; installing waits for the user, because
 * restarting a music player out from under someone mid-track is rude.
 */
export function startUpdater(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('onyx:update-status', () => latest);
  ipcMain.handle('onyx:install-update', () => {
    if (latest.state !== 'ready') return false;
    // isSilent = false so the installer still shows, isForceRunAfter = true so
    // the app comes back up afterwards.
    autoUpdater.quitAndInstall(false, true);
    return true;
  });
  ipcMain.handle('onyx:check-for-update', async () => {
    if (!app.isPackaged) return { state: 'unsupported' } satisfies UpdateStatus;
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      publish(getWindow(), { state: 'error', message: err instanceof Error ? err.message : 'check failed' });
    }
    return latest;
  });

  // An unpackaged build has no update metadata to compare against, and the
  // test harness must never reach out to the network.
  if (!app.isPackaged || process.env.ONYX_AUTOMATION) {
    latest = { state: 'unsupported' };
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => publish(getWindow(), { state: 'checking' }));
  autoUpdater.on('update-not-available', () => publish(getWindow(), { state: 'idle' }));
  autoUpdater.on('update-available', (info) =>
    publish(getWindow(), { state: 'downloading', version: info?.version, percent: 0 }),
  );
  autoUpdater.on('download-progress', (progress) =>
    publish(getWindow(), { state: 'downloading', percent: Math.round(progress?.percent ?? 0) }),
  );
  autoUpdater.on('update-downloaded', (info) => publish(getWindow(), { state: 'ready', version: info?.version }));
  autoUpdater.on('error', (err) =>
    publish(getWindow(), { state: 'error', message: err instanceof Error ? err.message : String(err) }),
  );

  const check = () => {
    autoUpdater.checkForUpdates().catch(() => {
      // Offline or GitHub unreachable: not worth surfacing, we retry later.
    });
  };

  // Give the window a moment to come up before touching the network.
  setTimeout(check, 8000);
  timer = setInterval(check, CHECK_INTERVAL_MS);
}

export function stopUpdater(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
