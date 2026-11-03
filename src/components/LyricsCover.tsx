import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { activeLyricIndex, plainLyricLines, type Track } from '@shared/types';
import { engine, usePlayer } from '../state/player';
import { IconDisc } from './icons';
import './lyricscover.css';

/** Where the current line sits, as a share of the column's height. */
const FOCUS_POINT = 0.38;
/** How long after scrolling by hand the view takes back over. */
const MANUAL_SCROLL_MS = 3500;
const POSITION_POLL_MS = 80;

/** The big cover and details on the left, lyrics following along on the right. */
export function LyricsCover({ track }: { track: Track }): JSX.Element {
  const seek = usePlayer((s) => s.seek);
  const openEditor = usePlayer((s) => s.openEditor);

  const timed = track.syncedLyrics;
  const plain = timed.length ? [] : plainLyricLines(track.lyrics);
  const hasLyrics = timed.length > 0 || plain.length > 0;

  const [active, setActive] = useState(-1);
  const [shift, setShift] = useState(0);
  const [manual, setManual] = useState(0);
  const columnRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const manualTimer = useRef<number>();

  useEffect(() => {
    if (!timed.length) return;
    const tick = () => setActive(activeLyricIndex(timed, engine.heardPosition()));
    tick();
    const id = window.setInterval(tick, POSITION_POLL_MS);
    return () => window.clearInterval(id);
  }, [timed]);

  useEffect(() => () => window.clearTimeout(manualTimer.current), []);

  // Glide the list so the current line stays at the focus point.
  useLayoutEffect(() => {
    const measure = () => {
      const column = columnRef.current;
      const list = listRef.current;
      if (!column || !list || !timed.length) return;
      const line = list.children[Math.max(0, active)] as HTMLElement | undefined;
      if (!line) return;
      setShift(column.clientHeight * FOCUS_POINT - (line.offsetTop + line.offsetHeight / 2));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (columnRef.current) observer.observe(columnRef.current);
    return () => observer.disconnect();
  }, [active, timed]);

  const onWheel = (e: React.WheelEvent) => {
    if (!timed.length) return;
    setManual((m) => m - e.deltaY);
    window.clearTimeout(manualTimer.current);
    manualTimer.current = window.setTimeout(() => setManual(0), MANUAL_SCROLL_MS);
  };

  const details = [
    track.album && track.album !== 'Unknown Album' ? track.album : '',
    track.year ? String(track.year) : '',
  ].filter(Boolean);

  return (
    <div className={`cover-view${hasLyrics ? '' : ' is-solo'}`}>
      {track.artwork && <img className="cover-backdrop" src={track.artwork} alt="" />}
      <div className="cover-shade" />

      <div className="cover-side">
        <div className="cover-art">
          {track.artwork ? <img src={track.artwork} alt="" /> : <IconDisc width={64} height={64} />}
        </div>
        <div className="cover-title">{track.title}</div>
        <div className="cover-artist">{track.artist}</div>
        {details.length > 0 && <div className="cover-album">{details.join(' · ')}</div>}
      </div>

      {hasLyrics ? (
        <div className={`cover-lyrics${timed.length ? '' : ' is-plain'}`} ref={columnRef} onWheel={onWheel}>
          <div
            className={`cover-lines${manual ? ' is-manual' : ''}`}
            ref={listRef}
            style={timed.length ? { transform: `translateY(${shift + manual}px)` } : undefined}
          >
            {timed.length
              ? timed.map((line, i) => (
                  <button
                    key={i}
                    className={`cover-line${i === active ? ' is-active' : i < active ? ' is-past' : ''}`}
                    onClick={() => seek(line.time)}
                  >
                    {line.text || '♪'}
                  </button>
                ))
              : plain.map((text, i) => (
                  <div key={i} className="cover-line is-static">
                    {text}
                  </div>
                ))}
          </div>
        </div>
      ) : (
        <button className="cover-add micro" onClick={() => openEditor(track.id, 'lyrics')}>
          Add lyrics
        </button>
      )}
    </div>
  );
}
