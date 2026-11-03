import { app, BrowserWindow, dialog, globalShortcut, ipcMain, shell } from 'electron';
import { existsSync, promises as fsPromises } from 'node:fs';
import path from 'node:path';
import {
  AUDIO_EXTENSIONS,
  type ImportResult,
  type MediaCommand,
  type PersistedState,
  type TrackEdits,
} from '../shared/types';
import { PACK_EXTENSION } from '../shared/portable';
import { ingestDataUrl } from './covers';
import { findLyrics } from './lyricsLookup';
import { exportPack, writeSidecar } from './portable';
import { startUpdater, stopUpdater } from './updater';
import { importPaths } from './library';
import { registerAudioProtocol, registerAudioSchemePrivileges } from './protocol';
import { loadState, saveState } from './store';

// Chromium's media session drives the Windows SMTC overlay (album art + now
// playing in the volume flyout) and hardware media key routing.
app.commandLine.appendSwitch('enable-features', 'HardwareMediaKeyHandling,MediaSessionService');
// A local player must be able to resume playback from a media key or a restored
// session, neither of which counts as a page gesture.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// The test harness clears and rebuilds the library, and persistence writes that
// straight back to disk. Sharing userData with the real app therefore means a
// verification run overwrites whatever the user actually had — so automation
// gets its own profile directory, decided before anything can read the old one.
if (process.env.ONYX_AUTOMATION) {
  app.setPath('userData', path.join(app.getPath('temp'), 'onyx-automation-profile'));
}

registerAudioSchemePrivileges();

const DEV_SERVER = process.env.ONYX_DEV_SERVER;
let mainWindow: BrowserWindow | null = null;
/** Paths handed to us before the renderer was ready (file association / CLI). */
let pendingOpenPaths: string[] = [];

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function devIconPath(): string | undefined {
  if (app.isPackaged) return undefined;
  const file = path.join(__dirname, '../../build/icon.ico');
  return existsSync(file) ? file : undefined;
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 940,
    minHeight: 600,
    show: false,
    backgroundColor: '#000000',
    // Only needed unpackaged; a packaged build takes its icon from the exe.
    icon: devIconPath(),
    frame: false,
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    if (pendingOpenPaths.length) {
      mainWindow?.webContents.send('onyx:open-paths', pendingOpenPaths);
      pendingOpenPaths = [];
    }
    // Dev-only automation hook used by the screenshot harness.
    const script = process.env.ONYX_AUTOMATION;
    if (script && mainWindow) {
      const win = mainWindow;
      const fail = (err: unknown) => {
        console.error('[onyx] automation failed', err);
        app.exit(1);
      };
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const run = require(script) as (ctx: { win: BrowserWindow; app: typeof app }) => Promise<void>;
        run({ win, app }).catch(fail);
      } catch (err) {
        // Thrown here it would become a modal dialog that blocks the run.
        fail(err);
      }
    }
  });

  if (DEV_SERVER || process.env.ONYX_AUTOMATION) {
    mainWindow.webContents.on('console-message', (_e, level, message) => {
      console.log(`[renderer:${level}] ${message}`);
    });
  }

  const send = (channel: string, ...args: unknown[]) => mainWindow?.webContents.send(channel, ...args);
  mainWindow.on('enter-full-screen', () => send('onyx:fullscreen', true));
  mainWindow.on('leave-full-screen', () => send('onyx:fullscreen', false));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Keep the app closed off from the web.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());

  if (DEV_SERVER) {
    mainWindow.loadURL(DEV_SERVER);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

function sendMediaCommand(cmd: MediaCommand): void {
  mainWindow?.webContents.send('onyx:media-command', cmd);
}

/**
 * Fallback for hosts where Chromium's hardware key handling doesn't bind.
 * The renderer de-dupes against media session actions fired in the same beat.
 */
function registerMediaKeys(): void {
  const bindings: Array<[string, MediaCommand]> = [
    ['MediaPlayPause', 'playpause'],
    ['MediaNextTrack', 'next'],
    ['MediaPreviousTrack', 'previous'],
    ['MediaStop', 'stop'],
  ];
  for (const [accel, cmd] of bindings) {
    try {
      globalShortcut.register(accel, () => sendMediaCommand(cmd));
    } catch {
      // Another app owns the key; media session handling still applies.
    }
  }
}

const EMPTY_IMPORT: ImportResult = { tracks: [], edits: {} };

function scanWithProgress(paths: string[]): Promise<ImportResult> {
  let lastSent = 0;
  return importPaths(paths, {
    onProgress: (scanned, total) => {
      const now = Date.now();
      if (scanned === total || now - lastSent > 80) {
        lastSent = now;
        mainWindow?.webContents.send('onyx:scan-progress', { scanned, total, done: scanned === total });
      }
    },
  });
}

function registerIpc(): void {
  ipcMain.handle('onyx:pick-files', async () => {
    if (!mainWindow) return EMPTY_IMPORT;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Add audio files',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Audio and ONYX packs', extensions: [...AUDIO_EXTENSIONS, PACK_EXTENSION] },
        { name: 'ONYX pack', extensions: [PACK_EXTENSION] },
      ],
    });
    if (res.canceled || !res.filePaths.length) return EMPTY_IMPORT;
    return scanWithProgress(res.filePaths);
  });

  ipcMain.handle('onyx:pick-folder', async () => {
    if (!mainWindow) return EMPTY_IMPORT;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Add a music folder',
      properties: ['openDirectory', 'multiSelections'],
    });
    if (res.canceled || !res.filePaths.length) return EMPTY_IMPORT;
    return scanWithProgress(res.filePaths);
  });

  ipcMain.handle('onyx:import-paths', async (_e, paths: string[]) => {
    if (!Array.isArray(paths) || !paths.length) return EMPTY_IMPORT;
    return scanWithProgress(paths);
  });

  ipcMain.handle('onyx:rescan-folders', async (_e, folders: string[]) => {
    if (!Array.isArray(folders) || !folders.length) return EMPTY_IMPORT;
    return scanWithProgress(folders);
  });

  // Write the travelling copy of a track's edits next to the audio file.
  ipcMain.handle('onyx:write-sidecar', async (_e, payload: { path: string; edits: TrackEdits; duration?: number }) => {
    if (!payload || typeof payload.path !== 'string') return { ok: false, path: '', reason: 'bad request' };
    return writeSidecar(payload.path, payload.edits ?? {}, payload.duration);
  });

  // Bundle a song plus its metadata into one shareable file.
  ipcMain.handle(
    'onyx:export-pack',
    async (
      _e,
      payload: { path: string; edits: TrackEdits; suggestedName: string; duration?: number; destination?: string },
    ) => {
      if (!mainWindow || !payload || typeof payload.path !== 'string') {
        return { ok: false, path: '', reason: 'bad request' };
      }
      // The test harness supplies a destination so the round-trip can be
      // verified without a save dialog. Ignored unless automation is driving.
      if (payload.destination && process.env.ONYX_AUTOMATION) {
        return exportPack(payload.path, payload.edits ?? {}, payload.destination, payload.duration);
      }
      const safeName = (payload.suggestedName || path.basename(payload.path))
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
        .slice(0, 120);
      const res = await dialog.showSaveDialog(mainWindow, {
        title: 'Export song with metadata',
        defaultPath: `${safeName}.${PACK_EXTENSION}`,
        filters: [{ name: 'ONYX pack', extensions: [PACK_EXTENSION] }],
      });
      if (res.canceled || !res.filePath) return { ok: false, path: '', reason: 'cancelled' };
      return exportPack(payload.path, payload.edits ?? {}, res.filePath, payload.duration);
    },
  );

  ipcMain.on('onyx:reveal', (_e, target: string) => {
    if (typeof target === 'string' && target) shell.showItemInFolder(target);
  });

  ipcMain.handle('onyx:store-cover', (_e, dataUrl: string) =>
    typeof dataUrl === 'string' ? ingestDataUrl(dataUrl) : null,
  );

  // Only ever runs when the user presses the search button in the editor.
  ipcMain.handle('onyx:find-lyrics', (_e, query: { title?: unknown; artist?: unknown }) =>
    findLyrics(String(query?.title ?? ''), String(query?.artist ?? '')),
  );

  // Cover art replacement. The image is read here and handed over as a data
  // url; the renderer downscales it before it goes anywhere near saved state.
  ipcMain.handle('onyx:pick-image', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose cover art',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }],
    });
    if (res.canceled || !res.filePaths.length) return null;
    const file = res.filePaths[0];
    try {
      const stat = await fsPromises.stat(file);
      if (stat.size > 24 * 1024 * 1024) return null;
      const data = await fsPromises.readFile(file);
      const ext = path.extname(file).slice(1).toLowerCase();
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
      return `data:${mime};base64,${data.toString('base64')}`;
    } catch {
      return null;
    }
  });

  ipcMain.handle('onyx:get-version', () => app.getVersion());

  ipcMain.handle('onyx:load-state', () => loadState());
  ipcMain.handle('onyx:save-state', (_e, state: PersistedState) => saveState(state));

  ipcMain.on('onyx:window', (_e, action: string) => {
    if (!mainWindow) return;
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'close') mainWindow.close();
    else if (action === 'toggle-maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    }
  });

  ipcMain.handle('onyx:set-fullscreen', (_e, on: boolean) => {
    mainWindow?.setFullScreen(Boolean(on));
    return mainWindow?.isFullScreen() ?? false;
  });
  ipcMain.handle('onyx:is-fullscreen', () => mainWindow?.isFullScreen() ?? false);

  // Renderer pushes now-playing so the taskbar/window title stays in sync.
  ipcMain.on('onyx:now-playing', (_e, payload: { title: string; artist: string; playing: boolean }) => {
    if (!mainWindow) return;
    const label = payload?.title ? `${payload.title} — ${payload.artist || 'Unknown Artist'}` : 'ONYX';
    mainWindow.setTitle(payload?.title ? `${label} · ONYX` : 'ONYX');
  });

  // Test hook: capture the window to a PNG on disk.
  ipcMain.handle('onyx:capture', async (_e, file: string) => {
    if (!mainWindow) return false;
    const image = await mainWindow.webContents.capturePage();
    await require('node:fs').promises.writeFile(file, image.toPNG());
    return true;
  });
}

function collectCliPaths(argv: string[]): string[] {
  const openable = [...AUDIO_EXTENSIONS, PACK_EXTENSION];
  return argv.slice(1).filter((a) => !a.startsWith('-') && openable.some((ext) => a.toLowerCase().endsWith(`.${ext}`)));
}

app.on('second-instance', (_event, argv) => {
  const paths = collectCliPaths(argv);
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    if (paths.length) mainWindow.webContents.send('onyx:open-paths', paths);
  }
});

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (mainWindow) mainWindow.webContents.send('onyx:open-paths', [filePath]);
  else pendingOpenPaths.push(filePath);
});

app.whenReady().then(() => {
  registerAudioProtocol();
  registerIpc();
  registerMediaKeys();
  pendingOpenPaths = collectCliPaths(process.argv);
  createWindow();
  // A failure in the updater must never stop the player from starting.
  try {
    startUpdater(() => mainWindow);
  } catch (err) {
    console.error('[onyx] updater failed to start', err);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopUpdater();
});
app.on('window-all-closed', () => app.quit());
