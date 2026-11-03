import { useEffect, useRef, useState } from 'react';
import { formatLrcTime, type LyricLine } from '@shared/types';
import { audio, engine, usePlayer } from '../state/player';
import { formatTime } from '../utils/format';

const SPEEDS = [1, 0.75, 0.5];
const UNDO_REWIND_SEC = 3;
const SEEK_STEP_SEC = 3;
const OFFSET_STEP_SEC = 0.05;
/** Tapping along lands a little after the word starts. This pulls stamps back. */
const DEFAULT_REACTION_SEC = 0.15;
const ROWS_BEFORE = 3;
const ROWS_AFTER = 5;

interface Props {
  trackId: string;
  lines: LyricLine[];
  onChange(lines: LyricLine[]): void;
  /** Leaving keeps the stamps, so an accidental Esc never costs any work. */
  onDone(): void;
}

/** A line can't start before the one above it, or saving would reorder the song. */
function earliestFor(lines: LyricLine[], index: number): number {
  for (let i = index - 1; i >= 0; i--) {
    if (lines[i].time >= 0) return lines[i].time + 0.01;
  }
  return 0;
}

/**
 * Timing by keyboard: the song plays, and each tap stamps the highlighted line
 * and moves to the next one. Nothing needs aiming at with a mouse.
 */
export function LyricSync({ trackId, lines, onChange, onDone }: Props): JSX.Element {
  const playing = usePlayer((s) => s.playing);
  const currentId = usePlayer((s) => s.currentId);

  const [cursor, setCursor] = useState(() => {
    const first = lines.findIndex((l) => l.time < 0);
    return first < 0 ? 0 : first;
  });
  const [reaction, setReaction] = useState(DEFAULT_REACTION_SEC);
  const [speed, setSpeed] = useState(1);
  const [now, setNow] = useState(0);

  // The key handler outlives renders, so it reads the latest values from here.
  const latest = useRef({ lines, cursor, reaction, speed, onChange, onDone });
  latest.current = { lines, cursor, reaction, speed, onChange, onDone };

  useEffect(() => {
    const id = window.setInterval(() => setNow(engine.heardPosition()), 60);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    audio.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    return () => {
      audio.playbackRate = 1;
    };
  }, []);

  // Start with the lead-in to the first line that still needs a time.
  useEffect(() => {
    const { lines: all, cursor: at } = latest.current;
    const previous = at > 0 ? all[at - 1].time : -1;
    if (usePlayer.getState().currentId === trackId) usePlayer.getState().seek(Math.max(0, previous - UNDO_REWIND_SEC));
    // A button keeping focus would turn Space into a click as well as a stamp.
    (document.activeElement as HTMLElement | null)?.blur?.();
  }, [trackId]);

  useEffect(() => {
    const start = () => {
      const player = usePlayer.getState();
      if (player.currentId !== trackId) {
        const { lines: all, cursor: at } = latest.current;
        const previous = at > 0 ? all[at - 1].time : -1;
        player.playTrack(trackId);
        usePlayer.getState().seek(Math.max(0, previous - UNDO_REWIND_SEC));
      } else {
        player.play();
      }
    };

    const stamp = () => {
      const { lines: all, cursor: at, reaction: lag, speed: rate } = latest.current;
      if (at >= all.length) return;
      // The player runs slower than real time here, so the reaction takes up
      // less of the track than it does on the clock.
      const time = Math.max(earliestFor(all, at), engine.heardPosition() - lag * rate);
      const next = all.slice();
      next[at] = { ...next[at], time: Number(time.toFixed(2)) };
      latest.current.onChange(next);
      setCursor(at + 1);
    };

    const undo = () => {
      const { lines: all, cursor: at } = latest.current;
      if (at <= 0) return;
      const back = at - 1;
      const stamped = all[back].time;
      const next = all.slice();
      next[back] = { ...next[back], time: -1 };
      latest.current.onChange(next);
      setCursor(back);
      // Back far enough to hear the line again, but not into the one before it.
      if (stamped >= 0) usePlayer.getState().seek(Math.max(earliestFor(all, back), stamped - UNDO_REWIND_SEC));
    };

    const insertBreak = () => {
      const { lines: all, cursor: at, reaction: lag, speed: rate } = latest.current;
      const time = Math.max(earliestFor(all, at), engine.heardPosition() - lag * rate);
      const next = all.slice();
      next.splice(at, 0, { time: Number(time.toFixed(2)), text: '' });
      latest.current.onChange(next);
      setCursor(at + 1);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const player = usePlayer.getState();
      const active = player.currentId === trackId && player.playing;
      const { lines: all, cursor: at, speed: rate } = latest.current;
      let handled = true;

      switch (e.key) {
        case ' ':
        case 'Enter':
          if (e.repeat) break;
          if (at >= all.length) latest.current.onDone();
          else if (active) stamp();
          else start();
          break;
        case 'Backspace':
          undo();
          break;
        case 'ArrowUp':
          setCursor(Math.max(0, at - 1));
          break;
        case 'ArrowDown':
          setCursor(Math.min(all.length, at + 1));
          break;
        case 'ArrowLeft':
          player.seekBy(-SEEK_STEP_SEC);
          break;
        case 'ArrowRight':
          player.seekBy(SEEK_STEP_SEC);
          break;
        case 'p':
        case 'P':
          if (active) player.pause();
          else start();
          break;
        case 'b':
        case 'B':
          if (active) insertBreak();
          break;
        case 's':
        case 'S':
          setSpeed(SPEEDS[(SPEEDS.indexOf(rate) + 1) % SPEEDS.length]);
          break;
        case 'Escape':
          latest.current.onDone();
          break;
        default:
          handled = false;
      }

      if (handled) {
        e.preventDefault();
        // Immediate, because the editor listens on the window too and would
        // otherwise close on the same Esc that just ended the sync.
        e.stopImmediatePropagation();
      }
    };

    // Capture, so the app's own shortcuts never see these keys while syncing.
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [trackId]);

  const restart = () => {
    onChange(lines.map((l) => ({ ...l, time: -1 })));
    setCursor(0);
    const player = usePlayer.getState();
    if (player.currentId === trackId) player.seek(0);
  };

  const done = cursor >= lines.length;
  const active = currentId === trackId && playing;
  const timedCount = lines.filter((l) => l.time >= 0).length;
  const first = Math.max(0, cursor - ROWS_BEFORE);
  const shown = lines.slice(first, cursor + ROWS_AFTER + 1);

  // Keeps Space meaning "stamp" after a click on one of these buttons.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();

  return (
    <div className="sync">
      <div className="sync-top">
        <span className="sync-clock">{formatTime(now)}</span>
        <span className="micro sync-progress">
          {timedCount} of {lines.length} timed
        </span>
        <div className="sync-spacer" />
        <button
          className="ed-btn micro"
          onMouseDown={keepFocus}
          onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}
          title="Slow the song down for fast sections (S)"
        >
          Speed {Math.round(speed * 100)}%
        </button>
        <div className="sync-offset" title="How far each tap is pulled back to allow for reaction time">
          <span className="micro">Tap offset</span>
          <button
            className="ed-btn micro"
            onMouseDown={keepFocus}
            onClick={() => setReaction((r) => Math.max(0, Number((r - OFFSET_STEP_SEC).toFixed(2))))}
          >
            −
          </button>
          <span className="sync-offset-value">{reaction.toFixed(2)}s</span>
          <button
            className="ed-btn micro"
            onMouseDown={keepFocus}
            onClick={() => setReaction((r) => Math.min(0.6, Number((r + OFFSET_STEP_SEC).toFixed(2))))}
          >
            +
          </button>
        </div>
        <button className="ed-btn micro" onMouseDown={keepFocus} onClick={restart} title="Clear every time and start over">
          Start over
        </button>
        <button className="ed-btn micro is-primary" onMouseDown={keepFocus} onClick={onDone}>
          Done
        </button>
      </div>

      <div className="sync-stack">
        {shown.map((line, i) => {
          const index = first + i;
          const state = index === cursor ? 'is-current' : index < cursor ? 'is-past' : 'is-next';
          return (
            <div key={index} className={`sync-line ${state}`}>
              <span className="sync-line-time">{line.time >= 0 ? formatLrcTime(line.time) : ''}</span>
              <span className="sync-line-text">{line.text || 'Instrumental break'}</span>
            </div>
          );
        })}
        {done && <div className="sync-finished">Every line has a time. Press Space to finish.</div>}
      </div>

      <div className="sync-legend micro">
        <span>
          <b>Space</b> {active ? 'stamp line' : 'start'}
        </span>
        <span>
          <b>Backspace</b> undo
        </span>
        <span>
          <b>↑ ↓</b> move line
        </span>
        <span>
          <b>← →</b> seek
        </span>
        <span>
          <b>B</b> break
        </span>
        <span>
          <b>S</b> speed
        </span>
        <span>
          <b>P</b> pause
        </span>
        <span>
          <b>Esc</b> done
        </span>
      </div>
    </div>
  );
}
