import { useEffect, useState } from 'react';
import { currentTrack, usePlayer } from '../state/player';
import { formatTechnical } from '../utils/format';
import { IconClose, IconMaximize, IconMinimize, IconRestore, IconSidebar } from './icons';
import './titlebar.css';

export function TitleBar(): JSX.Element {
  const track = usePlayer(currentTrack);
  const sidebarVisible = usePlayer((s) => s.sidebarVisible);
  const setSidebar = usePlayer((s) => s.setSidebar);
  const scan = usePlayer((s) => s.scan);
  const [maximized, setMaximized] = useState(false);
  const [version, setVersion] = useState('');

  useEffect(() => {
    void window.onyx.getVersion().then(setVersion);
  }, []);

  useEffect(() => {
    const onResize = () => setMaximized(window.outerWidth >= screen.availWidth - 4);
    window.addEventListener('resize', onResize);
    onResize();
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const technical = track ? formatTechnical(track.format, track.sampleRate, track.bitrate) : '';

  return (
    <header className="titlebar drag">
      <div className="tb-left">
        <div className="brand">
          <span className="brand-mark" />
          <span className="brand-name">Onyx</span>
          {version && <span className="brand-version">{version}</span>}
        </div>
        <button
          className={`tb-icon${sidebarVisible ? ' is-on' : ''}`}
          onClick={() => setSidebar(!sidebarVisible)}
          title="Toggle library (B)"
        >
          <IconSidebar width={14} height={14} />
        </button>
      </div>

      <div className="tb-center micro">
        {scan && !scan.done ? (
          <span className="tb-scan">
            Scanning {scan.scanned}/{scan.total}
          </span>
        ) : (
          technical
        )}
      </div>

      <div className="tb-right">
        <button className="win-btn" onClick={() => window.onyx.window.minimize()} title="Minimize">
          <IconMinimize width={12} height={12} />
        </button>
        <button
          className="win-btn"
          onClick={() => {
            window.onyx.window.toggleMaximize();
            setMaximized((m) => !m);
          }}
          title="Maximize"
        >
          {maximized ? <IconRestore width={12} height={12} /> : <IconMaximize width={12} height={12} />}
        </button>
        <button className="win-btn is-close" onClick={() => window.onyx.window.close()} title="Close">
          <IconClose width={12} height={12} />
        </button>
      </div>
    </header>
  );
}
