import { useMemo, useState } from 'react';
import type { Track } from '@shared/types';
import { usePlayer, type SortKey } from '../state/player';
import { coverAtSize } from '../utils/artwork';
import { formatTime } from '../utils/format';
import { IconEdit, IconFile, IconFolder, IconSearch, IconTrash } from './icons';
import './sidebar.css';

const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'added', label: 'Added' },
  { key: 'title', label: 'Title' },
  { key: 'artist', label: 'Artist' },
  { key: 'album', label: 'Album' },
  { key: 'duration', label: 'Length' },
];

function sortTracks(tracks: Track[], key: SortKey): Track[] {
  const copy = [...tracks];
  const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
  switch (key) {
    case 'title':
      return copy.sort((a, b) => byText(a.title, b.title));
    case 'artist':
      return copy.sort((a, b) => byText(a.artist, b.artist) || byText(a.album, b.album) || (a.trackNo ?? 0) - (b.trackNo ?? 0));
    case 'album':
      return copy.sort((a, b) => byText(a.album, b.album) || (a.trackNo ?? 0) - (b.trackNo ?? 0));
    case 'duration':
      return copy.sort((a, b) => a.duration - b.duration);
    default:
      return copy.sort((a, b) => a.addedAt - b.addedAt);
  }
}

function PlayingBars(): JSX.Element {
  return (
    <span className="playing-bars" aria-hidden>
      <i />
      <i />
      <i />
    </span>
  );
}

function TrackRow({
  track,
  index,
  isCurrent,
  playing,
  onPlay,
  onRemove,
  onEdit,
  removeLabel,
}: {
  track: Track;
  index: number;
  isCurrent: boolean;
  playing: boolean;
  onPlay: () => void;
  onRemove: () => void;
  onEdit: () => void;
  removeLabel: string;
}): JSX.Element {
  return (
    <div className={`track-row${isCurrent ? ' is-current' : ''}`} onDoubleClick={onPlay} onClick={onPlay}>
      <div className="tr-art">
        {track.artwork ? (
          <img src={coverAtSize(track.artwork, 96) ?? undefined} alt="" loading="lazy" />
        ) : (
          <span className="tr-art-fallback">{index + 1}</span>
        )}
        {isCurrent && playing && (
          <span className="tr-art-playing">
            <PlayingBars />
          </span>
        )}
      </div>
      <div className="tr-main">
        <div className="tr-title">{track.title}</div>
        <div className="tr-artist">
          {track.artist}
          {track.album && track.album !== 'Unknown Album' ? ` — ${track.album}` : ''}
        </div>
      </div>
      <div className="tr-dur">{track.duration ? formatTime(track.duration) : '—'}</div>
      <div className="tr-actions">
        <button
          className="tr-action"
          title="Edit tags, cover and lyrics"
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
        >
          <IconEdit width={12} height={12} />
        </button>
        <button
          className="tr-action"
          title={removeLabel}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <IconTrash width={12} height={12} />
        </button>
      </div>
    </div>
  );
}

export function Sidebar(): JSX.Element {
  const library = usePlayer((s) => s.library);
  const queue = usePlayer((s) => s.queue);
  const currentId = usePlayer((s) => s.currentId);
  const playing = usePlayer((s) => s.playing);
  const view = usePlayer((s) => s.view);
  const search = usePlayer((s) => s.search);
  const sort = usePlayer((s) => s.sort);
  const setView = usePlayer((s) => s.setView);
  const setSearch = usePlayer((s) => s.setSearch);
  const setSort = usePlayer((s) => s.setSort);
  const playTrack = usePlayer((s) => s.playTrack);
  const removeTrack = usePlayer((s) => s.removeTrack);
  const removeFromQueue = usePlayer((s) => s.removeFromQueue);
  const addImported = usePlayer((s) => s.addImported);
  const openEditor = usePlayer((s) => s.openEditor);
  const [busy, setBusy] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);

  const byId = useMemo(() => new Map(library.map((t) => [t.id, t])), [library]);

  const visible = useMemo(() => {
    const source = view === 'queue' ? (queue.map((id) => byId.get(id)).filter(Boolean) as Track[]) : library;
    const q = search.trim().toLowerCase();
    const filtered = q
      ? source.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.artist.toLowerCase().includes(q) ||
            t.album.toLowerCase().includes(q),
        )
      : source;
    // The queue's order *is* the data — never re-sort it.
    return view === 'queue' ? filtered : sortTracks(filtered, sort);
  }, [view, queue, byId, library, search, sort]);

  const contextIds = useMemo(() => visible.map((t) => t.id), [visible]);

  async function addFiles() {
    setBusy(true);
    try {
      addImported(await window.onyx.pickFiles());
    } finally {
      setBusy(false);
    }
  }

  async function addFolder() {
    setBusy(true);
    try {
      addImported(await window.onyx.pickFolder());
    } finally {
      setBusy(false);
    }
  }

  const activeSort = SORTS.find((s) => s.key === sort) ?? SORTS[0];

  return (
    <aside className="sidebar">
      <div className="side-head">
        <div className="seg">
          <button className={`seg-btn micro${view === 'library' ? ' is-on' : ''}`} onClick={() => setView('library')}>
            Library
          </button>
          <button className={`seg-btn micro${view === 'queue' ? ' is-on' : ''}`} onClick={() => setView('queue')}>
            Queue
          </button>
        </div>
      </div>

      <div className="side-search">
        <IconSearch width={12} height={12} />
        <input
          data-onyx-search
          value={search}
          placeholder={library.length ? `Search ${library.length} tracks` : 'Search'}
          onChange={(e) => setSearch(e.target.value)}
        />
        {search && (
          <button className="search-clear micro" onClick={() => setSearch('')}>
            Clear
          </button>
        )}
      </div>

      <div className="side-sub micro">
        <span>{view === 'queue' ? 'Up next' : 'All tracks'}</span>
        <button
          className="sort-btn micro"
          onClick={() => setSortOpen((v) => !v)}
          disabled={view === 'queue'}
          title="Sort"
        >
          {view === 'queue' ? `${visible.length}` : `${activeSort.label} · ${visible.length}`}
        </button>
      </div>

      {sortOpen && view === 'library' && (
        <div className="sort-menu">
          {SORTS.map((s) => (
            <button
              key={s.key}
              className={`sort-item micro${s.key === sort ? ' is-on' : ''}`}
              onClick={() => {
                setSort(s.key);
                setSortOpen(false);
              }}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}

      <div className="track-list">
        {visible.length === 0 && (
          <div className="side-empty">
            <p className="micro">{library.length ? 'No matches' : 'Library is empty'}</p>
            <span>{library.length ? 'Try a different search.' : 'Add files or a folder to begin.'}</span>
          </div>
        )}
        {visible.map((track, i) => (
          <TrackRow
            key={track.id}
            track={track}
            index={i}
            isCurrent={track.id === currentId}
            playing={playing}
            onPlay={() => playTrack(track.id, contextIds)}
            onRemove={() => (view === 'queue' ? removeFromQueue(track.id) : removeTrack(track.id))}
            onEdit={() => openEditor(track.id)}
            removeLabel={view === 'queue' ? 'Remove from queue' : 'Remove from library'}
          />
        ))}
      </div>

      <div className="side-foot">
        <button className="add-btn micro" onClick={addFiles} disabled={busy}>
          <IconFile width={13} height={13} />
          Files
        </button>
        <button className="add-btn micro" onClick={addFolder} disabled={busy}>
          <IconFolder width={13} height={13} />
          Folder
        </button>
      </div>
    </aside>
  );
}
