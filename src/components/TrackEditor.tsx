import { useEffect, useMemo, useRef, useState } from 'react';
import {
  draftLyricLines,
  formatLrcTime,
  looksLikeLrc,
  parseLrc,
  toLrc,
  type LyricLine,
  type LyricMatch,
  type Track,
  type TrackEdits,
} from '@shared/types';
import { engine, usePlayer, type EditorTab } from '../state/player';
import { pickCoverImage } from '../utils/artwork';
import { formatTime } from '../utils/format';
import { IconClose, IconDisc, IconPause, IconPlay, IconTrash } from './icons';
import { LyricFinder } from './LyricFinder';
import { LyricSync } from './LyricSync';
import './trackeditor.css';

/** What the lyrics tab is showing besides the plain list of lines. */
type LyricPanel = 'list' | 'paste' | 'find' | 'sync';

const MAX_LYRIC_FILE_BYTES = 2 * 1024 * 1024;

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable));
}

/** Turns pasted or imported text into editable lines, keeping any timestamps. */
function linesFromText(text: string): LyricLine[] {
  if (looksLikeLrc(text)) return parseLrc(text);
  return text
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => ({ time: -1, text: t }));
}

interface Draft {
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  trackNo: string;
  year: string;
  genre: string;
  artwork: string | null;
  lines: LyricLine[];
}

function toDraft(track: Track): Draft {
  return {
    title: track.title,
    artist: track.artist,
    album: track.album,
    albumArtist: track.albumArtist,
    trackNo: track.trackNo == null ? '' : String(track.trackNo),
    year: track.year == null ? '' : String(track.year),
    genre: track.genre,
    artwork: track.artwork,
    lines: draftLyricLines(track.lyrics, track.syncedLyrics),
  };
}

/** Shell: resolves the track, so the editor itself never deals with null. */
export function TrackEditor(): JSX.Element | null {
  const editingId = usePlayer((s) => s.editingId);
  const library = usePlayer((s) => s.library);
  const track = useMemo(() => library.find((t) => t.id === editingId) ?? null, [library, editingId]);
  if (!editingId || !track) return null;
  // Keyed so switching tracks starts a fresh draft instead of leaking state.
  return <TrackEditorPanel key={track.id} track={track} />;
}

function TrackEditorPanel({ track }: { track: Track }): JSX.Element {
  const edits = usePlayer((s) => s.edits);
  const openEditor = usePlayer((s) => s.openEditor);
  const writeSidecars = usePlayer((s) => s.writeSidecars);
  const setWriteSidecars = usePlayer((s) => s.setWriteSidecars);
  const setError = usePlayer((s) => s.setError);
  const applyEdits = usePlayer((s) => s.applyEdits);
  const revertEdits = usePlayer((s) => s.revertEdits);
  const playing = usePlayer((s) => s.playing);
  const currentId = usePlayer((s) => s.currentId);
  const toggle = usePlayer((s) => s.toggle);
  const playTrack = usePlayer((s) => s.playTrack);
  const seek = usePlayer((s) => s.seek);

  const [tab, setTab] = useState<EditorTab>(() => usePlayer.getState().editorTab);
  const [draft, setDraft] = useState<Draft>(() => toDraft(track));
  const [panel, setPanel] = useState<LyricPanel>('list');
  const [bulk, setBulk] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);
  const [confirmClose, setConfirmClose] = useState(false);
  const activeRowRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const savedRef = useRef(JSON.stringify(draft));

  // Live clock for the sync tab.
  useEffect(() => {
    const tick = () => setNow(engine.heardPosition());
    tick();
    const id = window.setInterval(tick, 90);
    return () => window.clearInterval(id);
  }, []);

  // Keep the line being sung in view while syncing.
  useEffect(() => {
    if (tab === 'lyrics') activeRowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [now, tab]);

  const latestLinesRef = useRef(draft.lines);
  latestLinesRef.current = draft.lines;

  const isCurrent = currentId === track.id;
  const hasOverrides = Boolean(edits[track.id] && Object.keys(edits[track.id]).length);
  const timed = draft.lines.filter((l) => l.time >= 0);
  const activeIndex = timed.length
    ? timed.reduce((best, line, i) => (line.time <= now ? i : best), -1)
    : -1;

  const patch = (next: Partial<Draft>) => setDraft((d) => ({ ...d, ...next }));

  function close() {
    openEditor(null);
  }

  /** Closing with unsaved work asks first, because a synced song is real effort. */
  function requestClose() {
    if (JSON.stringify(draft) === savedRef.current) close();
    else setConfirmClose(true);
  }

  // Runs in the capture phase so the app's own Esc handling can't discard a draft.
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;
  const playPauseRef = useRef(() => undefined as void);
  playPauseRef.current = () => {
    if (usePlayer.getState().currentId === track.id) toggle();
    else playTrack(track.id);
  };
  const syncingRef = useRef(false);
  syncingRef.current = panel === 'sync';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (syncingRef.current) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        requestCloseRef.current();
      } else if (e.key === ' ' && !isTypingTarget(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        playPauseRef.current();
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, []);

  /**
   * Turns the draft into an override set. Only fields that actually differ from
   * the file's own tags are kept, so "revert" stays meaningful and state stays
   * small. `full` keeps every field regardless — an exported pack has to carry
   * the complete picture, since the receiver has no access to our base tags.
   */
  function buildEdits(full = false): TrackEdits {
    const numeric = (value: string): number | null => {
      const n = Number(value.trim());
      return value.trim() === '' || Number.isNaN(n) ? null : Math.round(n);
    };

    const base = usePlayer.getState().baseLibrary.find((t) => t.id === track.id);
    const next: TrackEdits = {};
    const put = <K extends keyof TrackEdits>(key: K, value: TrackEdits[K], original: unknown) => {
      next[key] = !full && JSON.stringify(value) === JSON.stringify(original) ? undefined : value;
    };

    put('title', draft.title.trim() || track.title, base?.title);
    put('artist', draft.artist.trim(), base?.artist);
    put('album', draft.album.trim(), base?.album);
    put('albumArtist', draft.albumArtist.trim(), base?.albumArtist);
    put('trackNo', numeric(draft.trackNo), base?.trackNo);
    put('year', numeric(draft.year), base?.year);
    put('genre', draft.genre.trim(), base?.genre);
    put('artwork', draft.artwork, base?.artwork);

    // A timed line with no text is a deliberate instrumental break.
    const sorted = draft.lines
      .filter((l) => l.time >= 0)
      .map((l) => ({ time: Number(l.time.toFixed(2)), text: l.text.trim() }))
      .sort((a, b) => a.time - b.time);
    put('syncedLyrics', sorted, base?.syncedLyrics);
    const text = draft.lines
      .map((l) => l.text.trim())
      .filter(Boolean)
      .join('\n');
    put('lyrics', text, base?.lyrics);

    return next;
  }

  /** Stores the draft without closing, so finished sync work is safe right away. */
  function commit() {
    applyEdits(track.id, buildEdits());
    savedRef.current = JSON.stringify(draft);
  }

  function save() {
    commit();
    close();
  }

  function revert() {
    revertEdits(track.id);
    const base = usePlayer.getState().baseLibrary.find((t) => t.id === track.id);
    const fresh = toDraft(base ?? track);
    setDraft(fresh);
    savedRef.current = JSON.stringify(fresh);
    setPanel('list');
  }

  /** Sync edits are in the draft by now, but state updates land after this call. */
  function finishSync(lines: LyricLine[]) {
    const synced = lines
      .filter((l) => l.time >= 0)
      .map((l) => ({ time: Number(l.time.toFixed(2)), text: l.text.trim() }))
      .sort((a, b) => a.time - b.time);
    const text = lines
      .map((l) => l.text.trim())
      .filter(Boolean)
      .join('\n');
    applyEdits(track.id, { syncedLyrics: synced, lyrics: text });
    savedRef.current = JSON.stringify({ ...draft, lines });
    setPanel('list');
  }

  function loadLines(lines: LyricLine[]) {
    patch({ lines });
    setPanel('list');
  }

  async function importFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_LYRIC_FILE_BYTES) {
      setError('That lyrics file is too large.');
      return;
    }
    const lines = linesFromText(await file.text());
    if (lines.length) loadLines(lines);
    else setError('No lyrics found in that file.');
  }

  function pickMatch(match: LyricMatch) {
    const lines = match.syncedLyrics ? parseLrc(match.syncedLyrics) : linesFromText(match.plainLyrics);
    if (lines.length) loadLines(lines);
    else setError('That result has no lyrics in it.');
  }

  async function exportSong() {
    setBusy(true);
    try {
      // Save first, so what ships matches what the library shows.
      applyEdits(track.id, buildEdits());
      const res = await window.onyx.exportPack({
        path: track.path,
        edits: buildEdits(true),
        suggestedName: `${draft.artist.trim() || track.artist} - ${draft.title.trim() || track.title}`,
        duration: track.duration,
      });
      if (res.ok) window.onyx.reveal(res.path);
      else if (res.reason && res.reason !== 'cancelled') setError(`Export failed: ${res.reason}`);
    } finally {
      setBusy(false);
    }
  }

  async function pickArtwork() {
    setBusy(true);
    try {
      const picked = await pickCoverImage();
      if (picked) patch({ artwork: picked });
    } catch {
      /* unreadable image — leave the current art alone */
    } finally {
      setBusy(false);
    }
  }

  function stampLine(index: number) {
    const time = engine.heardPosition();
    setDraft((d) => {
      const lines = d.lines.slice();
      lines[index] = { ...lines[index], time: Number(time.toFixed(2)) };
      return { ...d, lines };
    });
  }

  function nudgeAll(delta: number) {
    setDraft((d) => ({
      ...d,
      lines: d.lines.map((l) => (l.time >= 0 ? { ...l, time: Math.max(0, l.time + delta) } : l)),
    }));
  }

  function applyBulk() {
    loadLines(linesFromText(bulk));
    setBulk('');
  }

  function startSync() {
    if (!draft.lines.length) return;
    setPanel('sync');
  }

  return (
    <div className="editor-veil" onMouseDown={requestClose}>
      <div
        className="editor"
        onMouseDown={(e) => e.stopPropagation()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          setTab('lyrics');
          void importFile(e.dataTransfer.files[0]);
        }}
        role="dialog"
        aria-label="Edit track"
      >
        <header className="editor-head">
          <div>
            <div className="micro editor-eyebrow">Edit track</div>
            <h2>{track.title}</h2>
          </div>
          <button className="editor-x" onClick={requestClose} title="Close (Esc)">
            <IconClose width={13} height={13} />
          </button>
        </header>

        <div className="editor-tabs">
          <button className={`editor-tab micro${tab === 'details' ? ' is-on' : ''}`} onClick={() => setTab('details')}>
            Details
          </button>
          <button className={`editor-tab micro${tab === 'lyrics' ? ' is-on' : ''}`} onClick={() => setTab('lyrics')}>
            Lyrics {timed.length > 0 && <span className="tab-count">{timed.length}</span>}
          </button>
        </div>

        {tab === 'details' ? (
          <div className="editor-body">
            <div className="editor-art">
              <div className="art-preview">
                {draft.artwork ? <img src={draft.artwork} alt="" /> : <IconDisc width={26} height={26} />}
              </div>
              <div className="art-actions">
                <button className="ed-btn micro" onClick={pickArtwork} disabled={busy}>
                  Choose image
                </button>
                <button
                  className="ed-btn micro"
                  onClick={() => patch({ artwork: null })}
                  disabled={!draft.artwork || busy}
                >
                  Remove
                </button>
              </div>
            </div>

            <div className="editor-fields">
              <label className="field field-wide">
                <span className="micro">Title</span>
                <input value={draft.title} onChange={(e) => patch({ title: e.target.value })} />
              </label>
              <label className="field field-wide">
                <span className="micro">Artist</span>
                <input value={draft.artist} onChange={(e) => patch({ artist: e.target.value })} />
              </label>
              <label className="field field-wide">
                <span className="micro">Album / EP</span>
                <input value={draft.album} onChange={(e) => patch({ album: e.target.value })} />
              </label>
              <label className="field field-wide">
                <span className="micro">Album artist</span>
                <input value={draft.albumArtist} onChange={(e) => patch({ albumArtist: e.target.value })} />
              </label>
              <label className="field">
                <span className="micro">Track no.</span>
                <input value={draft.trackNo} inputMode="numeric" onChange={(e) => patch({ trackNo: e.target.value })} />
              </label>
              <label className="field">
                <span className="micro">Year</span>
                <input value={draft.year} inputMode="numeric" onChange={(e) => patch({ year: e.target.value })} />
              </label>
              <label className="field field-wide">
                <span className="micro">Genre</span>
                <input value={draft.genre} onChange={(e) => patch({ genre: e.target.value })} />
              </label>

              <div className="field field-wide readonly">
                <span className="micro">File</span>
                <p title={track.path}>{track.path}</p>
              </div>
            </div>
          </div>
        ) : (
          <div className="editor-body editor-lyrics">
            {panel === 'sync' ? (
              <LyricSync
                trackId={track.id}
                lines={draft.lines}
                onChange={(lines) => patch({ lines })}
                onDone={() => finishSync(latestLinesRef.current)}
              />
            ) : (
              <>
                <div className="sync-bar">
                  <button
                    className="sync-play"
                    onClick={() => (isCurrent ? toggle() : playTrack(track.id))}
                    title={isCurrent && playing ? 'Pause (Space)' : 'Play this track (Space)'}
                  >
                    {isCurrent && playing ? <IconPause width={12} height={12} /> : <IconPlay width={12} height={12} />}
                  </button>
                  <span className="sync-clock">{formatTime(now)}</span>
                  <div className="sync-spacer" />
                  <button className="ed-btn micro" onClick={() => setPanel(panel === 'find' ? 'list' : 'find')}>
                    Find lyrics
                  </button>
                  <button className="ed-btn micro" onClick={() => fileInputRef.current?.click()}>
                    Import file
                  </button>
                  <button className="ed-btn micro" onClick={() => setPanel(panel === 'paste' ? 'list' : 'paste')}>
                    Paste
                  </button>
                  <button
                    className="ed-btn micro is-primary"
                    onClick={startSync}
                    disabled={!draft.lines.length}
                    title="Time the lines by tapping along as the song plays"
                  >
                    Sync with keyboard
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".lrc,.txt"
                    hidden
                    onChange={(e) => {
                      void importFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </div>

                {panel === 'find' && (
                  <LyricFinder
                    title={draft.title}
                    artist={draft.artist}
                    duration={track.duration}
                    onPick={pickMatch}
                    onCancel={() => setPanel('list')}
                  />
                )}

                {panel === 'paste' && (
                  <div className="bulk">
                    <textarea
                      value={bulk}
                      onChange={(e) => setBulk(e.target.value)}
                      placeholder={'One line per row, or paste an .lrc:\n[00:12.40]First line\n[00:16.10]Second line'}
                      spellCheck={false}
                      autoFocus
                    />
                    <div className="bulk-actions">
                      <span className="micro">
                        {looksLikeLrc(bulk) ? 'Timestamps found, they will be kept' : 'Plain text, sync it afterwards'}
                      </span>
                      <button className="ed-btn micro is-primary" onClick={applyBulk} disabled={!bulk.trim()}>
                        Load lines
                      </button>
                    </div>
                  </div>
                )}

                {panel === 'list' && (
                  <>
                    <div className="lyric-rows">
                      {draft.lines.length === 0 && (
                        <div className="lyric-empty">
                          <p className="micro">No lyrics yet</p>
                          <span>
                            Find them online, import or drop an .lrc file here, or paste the text. A song.lrc beside the
                            audio file is picked up on its own.
                          </span>
                        </div>
                      )}
                      {draft.lines.map((line, i) => {
                        const timedIndex = timed.indexOf(line);
                        const isActive = timedIndex >= 0 && timedIndex === activeIndex;
                        return (
                          <div
                            key={i}
                            className={`lyric-row${isActive ? ' is-active' : ''}${line.time < 0 ? ' is-untimed' : ''}`}
                            ref={isActive ? activeRowRef : undefined}
                          >
                            <button
                              className="lyric-time"
                              onClick={() => line.time >= 0 && seek(line.time)}
                              title={line.time >= 0 ? 'Jump to this line' : 'Not timed yet'}
                            >
                              {line.time >= 0 ? formatLrcTime(line.time) : '--:--.--'}
                            </button>
                            <input
                              value={line.text}
                              placeholder={line.time >= 0 ? 'Instrumental break' : ''}
                              onChange={(e) => {
                                const text = e.target.value;
                                setDraft((d) => {
                                  const lines = d.lines.slice();
                                  lines[i] = { ...lines[i], text };
                                  return { ...d, lines };
                                });
                              }}
                            />
                            <button className="lyric-set micro" onClick={() => stampLine(i)} title="Stamp current time">
                              Set
                            </button>
                            <button
                              className="lyric-del"
                              onClick={() => setDraft((d) => ({ ...d, lines: d.lines.filter((_, j) => j !== i) }))}
                              title="Delete line"
                            >
                              <IconTrash width={11} height={11} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    <div className="lyric-foot">
                      <button
                        className="ed-btn micro"
                        onClick={() => setDraft((d) => ({ ...d, lines: [...d.lines, { time: -1, text: '' }] }))}
                      >
                        Add line
                      </button>
                      <button className="ed-btn micro" onClick={() => nudgeAll(-0.25)} disabled={!timed.length}>
                        Earlier
                      </button>
                      <button className="ed-btn micro" onClick={() => nudgeAll(0.25)} disabled={!timed.length}>
                        Later
                      </button>
                      <button
                        className="ed-btn micro"
                        onClick={() => navigator.clipboard?.writeText(toLrc(timed))}
                        disabled={!timed.length}
                        title="Copy as .lrc"
                      >
                        Copy LRC
                      </button>
                      <span className="micro lyric-count">
                        {timed.length} of {draft.lines.length} timed
                      </span>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {confirmClose && (
          <div className="editor-confirm">
            <span>You have unsaved changes.</span>
            <button className="ed-btn micro" onClick={() => setConfirmClose(false)}>
              Keep editing
            </button>
            <button className="ed-btn micro" onClick={close}>
              Discard
            </button>
            <button className="ed-btn micro is-primary" onClick={save}>
              Save
            </button>
          </div>
        )}

        <footer className="editor-foot">
          <button className="ed-btn micro" onClick={revert} disabled={!hasOverrides}>
            Revert to file tags
          </button>
          <button className="ed-btn micro" onClick={exportSong} disabled={busy} title="Bundle this song and its metadata into one shareable file">
            Export song…
          </button>
          <button
            className={`ed-btn micro${writeSidecars ? ' is-on' : ''}`}
            onClick={() => setWriteSidecars(!writeSidecars)}
            title="Keep a .onyx.json next to the audio file so these edits travel with it. The audio file itself is never modified."
          >
            {writeSidecars ? 'Saving beside file' : 'App only'}
          </button>
          <div className="editor-foot-space" />
          <div className="editor-foot-actions">
            <button className="ed-btn micro" onClick={requestClose}>
              Cancel
            </button>
            <button className="ed-btn micro is-primary" onClick={save}>
              Save
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
