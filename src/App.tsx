import { useEffect } from 'react';
import { Sidebar } from './components/Sidebar';
import { Stage } from './components/Stage';
import { TitleBar } from './components/TitleBar';
import { TrackEditor } from './components/TrackEditor';
import { Transport } from './components/Transport';
import { UpdateNotice } from './components/UpdateNotice';
import { startMediaSession } from './state/mediaSession';
import { startPersistence } from './state/persistence';
import { usePlayer } from './state/player';
import { startShortcuts } from './state/shortcuts';
import './styles/app.css';

export function App(): JSX.Element {
  const sidebarVisible = usePlayer((s) => s.sidebarVisible);
  const immersive = usePlayer((s) => s.immersive);
  const fullscreen = usePlayer((s) => s.fullscreen);
  const hydrated = usePlayer((s) => s.hydrated);
  const error = usePlayer((s) => s.error);
  const setError = usePlayer((s) => s.setError);

  useEffect(() => {
    let disposed = false;
    const stops: Array<() => void> = [];

    void window.onyx.loadState().then((state) => {
      if (disposed) return;
      usePlayer.getState().hydrate(state);
      stops.push(startPersistence());
    });

    stops.push(startShortcuts());
    stops.push(startMediaSession());
    stops.push(window.onyx.onScanProgress((p) => usePlayer.getState().setScan(p.done ? null : p)));
    stops.push(window.onyx.window.onFullScreenChange((on) => usePlayer.getState().setFullscreen(on)));
    stops.push(
      window.onyx.onOpenPaths(async (paths) => {
        const result = await window.onyx.importPaths(paths);
        const added = usePlayer.getState().addImported(result);
        const first = added[0] ?? result.tracks[0];
        if (first) usePlayer.getState().playTrack(first.id);
      }),
    );

    void window.onyx.window.isFullScreen().then((on) => usePlayer.getState().setFullscreen(on));

    return () => {
      disposed = true;
      for (const stop of stops) stop();
    };
  }, []);

  // Errors are transient notices, not modal walls.
  useEffect(() => {
    if (!error) return;
    const t = window.setTimeout(() => setError(null), 5200);
    return () => window.clearTimeout(t);
  }, [error, setError]);

  const chromeHidden = immersive || fullscreen;

  return (
    <div className={`app${chromeHidden ? ' is-immersive' : ''}${hydrated ? '' : ' is-loading'}`}>
      {!chromeHidden && <TitleBar />}
      <main className="app-body">
        {sidebarVisible && !chromeHidden && <Sidebar />}
        <Stage />
      </main>
      {!fullscreen && <Transport />}
      <TrackEditor />
      <UpdateNotice />

      {error && (
        <div className="toast" role="status">
          <span className="micro">Playback</span>
          <p>{error}</p>
        </div>
      )}
    </div>
  );
}
