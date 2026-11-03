import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type {
  ImportResult,
  LyricSearchResult,
  MediaCommand,
  NowPlayingPayload,
  OnyxApi,
  PersistedState,
  PortableResult,
  ScanProgress,
  UpdateStatus,
} from '../shared/types';

function subscribe<T>(channel: string, cb: (value: T) => void): () => void {
  const handler = (_e: IpcRendererEvent, value: T) => cb(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const api: OnyxApi = {
  getVersion: () => ipcRenderer.invoke('onyx:get-version') as Promise<string>,
  pickFiles: () => ipcRenderer.invoke('onyx:pick-files') as Promise<ImportResult>,
  pickFolder: () => ipcRenderer.invoke('onyx:pick-folder') as Promise<ImportResult>,
  importPaths: (paths) => ipcRenderer.invoke('onyx:import-paths', paths) as Promise<ImportResult>,
  writeSidecar: (payload) => ipcRenderer.invoke('onyx:write-sidecar', payload) as Promise<PortableResult>,
  exportPack: (payload) => ipcRenderer.invoke('onyx:export-pack', payload) as Promise<PortableResult>,
  reveal: (target) => ipcRenderer.send('onyx:reveal', target),
  getUpdateStatus: () => ipcRenderer.invoke('onyx:update-status') as Promise<UpdateStatus>,
  checkForUpdate: () => ipcRenderer.invoke('onyx:check-for-update') as Promise<UpdateStatus>,
  installUpdate: () => ipcRenderer.invoke('onyx:install-update') as Promise<boolean>,
  onUpdateStatus: (cb) => subscribe<UpdateStatus>('onyx:update-status', cb),
  // File.path was removed in Electron 32; this is the supported replacement.
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || null;
    } catch {
      return null;
    }
  },
  rescanFolders: (folders) => ipcRenderer.invoke('onyx:rescan-folders', folders) as Promise<ImportResult>,
  pickImage: () => ipcRenderer.invoke('onyx:pick-image') as Promise<string | null>,
  storeCover: (dataUrl) => ipcRenderer.invoke('onyx:store-cover', dataUrl) as Promise<string | null>,
  findLyrics: (query) => ipcRenderer.invoke('onyx:find-lyrics', query) as Promise<LyricSearchResult>,
  loadState: () => ipcRenderer.invoke('onyx:load-state') as Promise<PersistedState | null>,
  saveState: (state) => ipcRenderer.invoke('onyx:save-state', state) as Promise<void>,
  updateNowPlaying: (payload: NowPlayingPayload) => ipcRenderer.send('onyx:now-playing', payload),
  onMediaCommand: (cb) => subscribe<MediaCommand>('onyx:media-command', cb),
  onScanProgress: (cb) => subscribe<ScanProgress>('onyx:scan-progress', cb),
  onOpenPaths: (cb) => subscribe<string[]>('onyx:open-paths', cb),
  window: {
    minimize: () => ipcRenderer.send('onyx:window', 'minimize'),
    toggleMaximize: () => ipcRenderer.send('onyx:window', 'toggle-maximize'),
    close: () => ipcRenderer.send('onyx:window', 'close'),
    setFullScreen: (on) => ipcRenderer.invoke('onyx:set-fullscreen', on) as Promise<boolean>,
    isFullScreen: () => ipcRenderer.invoke('onyx:is-fullscreen') as Promise<boolean>,
    onFullScreenChange: (cb) => subscribe<boolean>('onyx:fullscreen', cb),
  },
};

contextBridge.exposeInMainWorld('onyx', api);

// Automation surface, only live when the app was started by the test harness.
contextBridge.exposeInMainWorld('onyxTest', {
  automation: Boolean(process.env.ONYX_AUTOMATION),
  capture: (file: string) => ipcRenderer.invoke('onyx:capture', file) as Promise<boolean>,
});
