import { useState } from 'react';
import { currentTrack, usePlayer } from '../state/player';
import { coverAtSize } from '../utils/artwork';
import { formatTime } from '../utils/format';
import {
  IconDisc,
  IconNext,
  IconPause,
  IconPlay,
  IconPrev,
  IconRepeat,
  IconRepeatOne,
  IconShuffle,
  IconVolume,
  IconVolumeMuted,
} from './icons';
import { Slider } from './Slider';
import './transport.css';

export function Transport(): JSX.Element {
  const track = usePlayer(currentTrack);
  const playing = usePlayer((s) => s.playing);
  const position = usePlayer((s) => s.position);
  const duration = usePlayer((s) => s.duration);
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const toggle = usePlayer((s) => s.toggle);
  const next = usePlayer((s) => s.next);
  const previous = usePlayer((s) => s.previous);
  const seek = usePlayer((s) => s.seek);
  const setVolume = usePlayer((s) => s.setVolume);
  const toggleMute = usePlayer((s) => s.toggleMute);
  const toggleShuffle = usePlayer((s) => s.toggleShuffle);
  const cycleRepeat = usePlayer((s) => s.cycleRepeat);
  const setVisualizer = usePlayer((s) => s.setVisualizer);
  const setLyricsCoverLayout = usePlayer((s) => s.setLyricsCoverLayout);

  const [scrub, setScrub] = useState<number | null>(null);
  const shown = scrub ?? position;
  const effectiveDuration = duration || track?.duration || 0;

  return (
    <footer className="transport">
      <Slider
        className="seek"
        ariaLabel="Seek"
        value={shown}
        max={effectiveDuration}
        disabled={!track}
        onScrub={setScrub}
        onChange={(v) => {
          setScrub(null);
          seek(v);
        }}
      />

      <div className="transport-row">
        <div className="tp-track">
          <button
            className="tp-art"
            title="Show the big cover and lyrics (L)"
            onClick={() => {
              setVisualizer('lyrics');
              setLyricsCoverLayout(true);
            }}
          >
            {track?.artwork ? (
              <img src={coverAtSize(track.artwork, 96) ?? undefined} alt="" />
            ) : (
              <IconDisc width={16} height={16} />
            )}
          </button>
          <div className="tp-text">
            <div className="tp-title">{track ? track.title : 'Nothing playing'}</div>
            <div className="tp-sub">
              {track ? `${track.artist}${track.album && track.album !== 'Unknown Album' ? ` · ${track.album}` : ''}` : '—'}
            </div>
          </div>
        </div>

        <div className="tp-controls">
          <button
            className={`tp-btn is-small${shuffle ? ' is-on' : ''}`}
            onClick={toggleShuffle}
            title="Shuffle (S)"
          >
            <IconShuffle width={14} height={14} />
          </button>
          <button className="tp-btn" onClick={previous} title="Previous (Shift+←)" disabled={!track}>
            <IconPrev width={17} height={17} />
          </button>
          <button className="tp-play" onClick={toggle} title="Play / Pause (Space)">
            {playing ? <IconPause width={15} height={15} /> : <IconPlay width={15} height={15} />}
          </button>
          <button className="tp-btn" onClick={() => next()} title="Next (Shift+→)" disabled={!track}>
            <IconNext width={17} height={17} />
          </button>
          <button
            className={`tp-btn is-small${repeat !== 'off' ? ' is-on' : ''}`}
            onClick={cycleRepeat}
            title={`Repeat: ${repeat} (R)`}
          >
            {repeat === 'one' ? <IconRepeatOne width={14} height={14} /> : <IconRepeat width={14} height={14} />}
          </button>
        </div>

        <div className="tp-right">
          <div className="tp-time">
            <span>{formatTime(shown)}</span>
            <span className="tp-time-sep">/</span>
            <span className="tp-time-total">{formatTime(effectiveDuration)}</span>
          </div>
          <div className="tp-volume">
            <button className="tp-btn is-small" onClick={toggleMute} title="Mute (M)">
              {muted || volume === 0 ? <IconVolumeMuted width={14} height={14} /> : <IconVolume width={14} height={14} />}
            </button>
            <Slider
              className="vol-slider"
              ariaLabel="Volume"
              value={muted ? 0 : volume}
              max={1}
              onScrub={setVolume}
              onChange={setVolume}
            />
          </div>
        </div>
      </div>
    </footer>
  );
}
