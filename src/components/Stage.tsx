import { useEffect, useMemo, useRef, useState } from 'react';
import { plainLyricLines } from '@shared/types';
import { currentTrack, usePlayer } from '../state/player';
import { pickCoverImage } from '../utils/artwork';
import { DOT_SCENES, IMAGE_SCENE } from '../visualizer/dotScenes';
import { getVisualizer, VISUALIZERS } from '../visualizer/registry';
import type { VisualizerOptions } from '../visualizer/types';
import { IconCollapse, IconExpand } from './icons';
import { LyricsCover } from './LyricsCover';
import { VisualizerCanvas } from './VisualizerCanvas';
import './stage.css';

const IDLE_MS = 2600;
const NO_LINES: VisualizerOptions['lyrics'] = [];

export function Stage(): JSX.Element {
  const visualizerId = usePlayer((s) => s.visualizerId);
  const setVisualizer = usePlayer((s) => s.setVisualizer);
  const colorMode = usePlayer((s) => s.colorMode);
  const toggleColorMode = usePlayer((s) => s.toggleColorMode);
  const lyricsCoverLayout = usePlayer((s) => s.lyricsCoverLayout);
  const setLyricsCoverLayout = usePlayer((s) => s.setLyricsCoverLayout);
  const dotScene = usePlayer((s) => s.dotScene);
  const setDotScene = usePlayer((s) => s.setDotScene);
  const dotColor = usePlayer((s) => s.dotColor);
  const toggleDotColor = usePlayer((s) => s.toggleDotColor);
  const dotImage = usePlayer((s) => s.dotImage);
  const setDotImage = usePlayer((s) => s.setDotImage);
  const track = usePlayer(currentTrack);
  const library = usePlayer((s) => s.library);
  const fullscreen = usePlayer((s) => s.fullscreen);
  const immersive = usePlayer((s) => s.immersive);
  const setImmersive = usePlayer((s) => s.setImmersive);
  const addImported = usePlayer((s) => s.addImported);
  const playing = usePlayer((s) => s.playing);

  const [idle, setIdle] = useState(false);
  const [dropping, setDropping] = useState(false);
  const idleTimer = useRef<number>();

  // Chrome fades away while the music plays and the mouse is still.
  useEffect(() => {
    const wake = () => {
      setIdle(false);
      window.clearTimeout(idleTimer.current);
      idleTimer.current = window.setTimeout(() => setIdle(true), IDLE_MS);
    };
    wake();
    window.addEventListener('mousemove', wake);
    window.addEventListener('keydown', wake);
    return () => {
      window.clearTimeout(idleTimer.current);
      window.removeEventListener('mousemove', wake);
      window.removeEventListener('keydown', wake);
    };
  }, []);

  const hideChrome = idle && playing && (fullscreen || immersive);
  const isDots = visualizerId === 'dots';
  const isLyrics = visualizerId === 'lyrics';
  const showCover = isLyrics && lyricsCoverLayout && Boolean(track);
  const colorOn = isDots ? dotColor : colorMode;

  const lyricsText = track?.lyrics ?? '';
  const plainLyrics = useMemo(() => plainLyricLines(lyricsText), [lyricsText]);
  const options = useMemo<VisualizerOptions>(
    () => ({
      colorMode,
      lyrics: track?.syncedLyrics ?? NO_LINES,
      trackTitle: track?.title ?? '',
      plainLyrics,
      duration: track?.duration ?? 0,
      artwork: track?.artwork ?? null,
      dotScene,
      dotColor,
      dotImage,
    }),
    [colorMode, track, plainLyrics, dotScene, dotColor, dotImage],
  );

  async function chooseDotImage() {
    try {
      const picked = await pickCoverImage();
      if (picked) setDotImage(picked);
      if (picked || dotImage) setDotScene(IMAGE_SCENE);
    } catch {
      /* an unreadable image just leaves the current scene up */
    }
  }

  async function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDropping(false);
    const paths = Array.from(e.dataTransfer.files)
      .map((f) => window.onyx.pathForFile(f))
      .filter((p): p is string => Boolean(p));
    if (paths.length) addImported(await window.onyx.importPaths(paths));
  }

  return (
    <section
      className={`stage${hideChrome ? ' is-idle' : ''}${dropping ? ' is-dropping' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={handleDrop}
      onDoubleClick={() => void window.onyx.window.setFullScreen(!fullscreen)}
    >
      <VisualizerCanvas modeId={visualizerId} options={options} paused={showCover} />
      {showCover && track && <LyricsCover track={track} />}

      <div className="stage-overlay">
        <div className="stage-top">
          <div className={`stage-now${showCover ? ' is-hidden' : ''}`}>
            <div className="micro stage-now-label">{playing ? 'Now Playing' : track ? 'Paused' : 'Onyx'}</div>
            <div className="stage-now-title">{track ? track.title : 'Nothing loaded'}</div>
            {track && <div className="stage-now-sub">{track.artist}</div>}
          </div>

          <div className="mode-picker">
            {VISUALIZERS.map((v, i) => (
              <button
                key={v.id}
                className={`mode-btn micro${v.id === visualizerId ? ' is-on' : ''}`}
                onClick={() => setVisualizer(v.id)}
                title={`${v.blurb}  (${i + 1})`}
              >
                {v.name}
              </button>
            ))}
          </div>
        </div>

        <div className="stage-bottom">
          {isDots ? (
            <div className="scene-picker" title="Switch picture ([ and ])">
              {DOT_SCENES.map((scene) => (
                <button
                  key={scene.id}
                  className={`scene-btn micro${scene.id === dotScene ? ' is-on' : ''}`}
                  onClick={() =>
                    scene.id === IMAGE_SCENE && !dotImage ? void chooseDotImage() : setDotScene(scene.id)
                  }
                >
                  {scene.name}
                </button>
              ))}
              {dotScene === IMAGE_SCENE && dotImage && (
                <button className="scene-btn micro" onClick={() => void chooseDotImage()}>
                  Change
                </button>
              )}
            </div>
          ) : (
            <div className="micro stage-hint">
              {!showCover && track?.album && track.album !== 'Unknown Album' ? track.album : ''}
            </div>
          )}
          <div className="stage-actions">
            {isLyrics && track && (
              <button
                className={`stage-icon${lyricsCoverLayout ? ' is-on' : ''}`}
                onClick={() => setLyricsCoverLayout(!lyricsCoverLayout)}
                title="Big cover beside the lyrics (L)"
              >
                <span className="micro">Cover</span>
              </button>
            )}
            {getVisualizer(visualizerId).supportsColor && (
              <button
                className={`stage-icon${colorOn ? ' is-on' : ''}`}
                onClick={isDots ? toggleDotColor : toggleColorMode}
                title="Colour (C)"
              >
                <span className="micro">Color</span>
              </button>
            )}
            <button
              className="stage-icon"
              onClick={() => setImmersive(!immersive)}
              title="Immersive mode (I)"
            >
              {immersive ? <IconCollapse width={13} height={13} /> : <IconExpand width={13} height={13} />}
            </button>
            <button
              className="stage-icon"
              onClick={() => void window.onyx.window.setFullScreen(!fullscreen)}
              title="Fullscreen (F)"
            >
              <span className="micro">{fullscreen ? 'Exit' : 'Full'}</span>
            </button>
          </div>
        </div>
      </div>

      {!library.length && (
        <div className="stage-empty">
          <div className="empty-ring" />
          <h1>ONYX</h1>
          <p className="micro">Your music, on your machine.</p>
          <span>Drop files or a folder here, or use the buttons in the library panel.</span>
        </div>
      )}

      {dropping && (
        <div className="drop-veil">
          <span className="micro">Drop to add to library</span>
        </div>
      )}
    </section>
  );
}
