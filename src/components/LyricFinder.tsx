import { useMemo, useState } from 'react';
import type { LyricMatch } from '@shared/types';
import { formatTime } from '../utils/format';

interface Props {
  title: string;
  artist: string;
  duration: number;
  onPick(match: LyricMatch): void;
  onCancel(): void;
}

/** Results this close to the track's length are almost certainly the same recording. */
const SAME_LENGTH_SEC = 3;

export function LyricFinder({ title, artist, duration, onPick, onCancel }: Props): JSX.Element {
  const [queryTitle, setQueryTitle] = useState(title);
  const [queryArtist, setQueryArtist] = useState(artist === 'Unknown Artist' ? '' : artist);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [matches, setMatches] = useState<LyricMatch[] | null>(null);

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setMessage('');
    const res = await window.onyx.findLyrics({ title: queryTitle, artist: queryArtist });
    setBusy(false);
    setMatches(res.matches);
    if (!res.ok) setMessage(res.reason ?? 'The search failed.');
    else if (!res.matches.length) setMessage('Nothing found. Try a shorter title.');
  }

  // Timed lyrics at the right length first, since those need no further work.
  const ranked = useMemo(() => {
    const score = (m: LyricMatch) => {
      const timed = m.syncedLyrics ? 0 : 1;
      const off = duration && m.duration ? Math.abs(m.duration - duration) : 60;
      return timed * 1000 + off;
    };
    return (matches ?? []).filter((m) => !m.instrumental).sort((a, b) => score(a) - score(b));
  }, [matches, duration]);

  return (
    <div className="finder">
      <form className="finder-form" onSubmit={search}>
        <input value={queryTitle} onChange={(e) => setQueryTitle(e.target.value)} placeholder="Song title" spellCheck={false} />
        <input value={queryArtist} onChange={(e) => setQueryArtist(e.target.value)} placeholder="Artist" spellCheck={false} />
        <button className="ed-btn micro is-primary" type="submit" disabled={busy || !queryTitle.trim()}>
          {busy ? 'Searching' : 'Search'}
        </button>
        <button className="ed-btn micro" type="button" onClick={onCancel}>
          Cancel
        </button>
      </form>
      <p className="finder-note">Searching sends this title and artist to lrclib.net. Nothing else leaves your PC.</p>

      {message && <p className="finder-message">{message}</p>}

      <div className="finder-results">
        {ranked.map((m) => {
          const close = duration > 0 && m.duration > 0 && Math.abs(m.duration - duration) <= SAME_LENGTH_SEC;
          return (
            <button key={m.id} className="finder-row" onClick={() => onPick(m)}>
              <span className="finder-main">
                <span className="finder-title">{m.title}</span>
                <span className="finder-sub">
                  {m.artist}
                  {m.album ? ` · ${m.album}` : ''}
                </span>
              </span>
              <span className={`finder-length${close ? ' is-close' : ''}`}>
                {m.duration ? formatTime(m.duration) : ''}
              </span>
              <span className={`finder-badge micro${m.syncedLyrics ? ' is-timed' : ''}`}>
                {m.syncedLyrics ? 'Timed' : 'Plain'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
