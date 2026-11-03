import { app } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { PersistedState, Track } from '../shared/types';
import { collectUnusedCovers, ingestDataUrl } from './covers';
import { toMediaUrl } from './protocol';

const STATE_VERSION = 1;

function stateFile(): string {
  return path.join(app.getPath('userData'), 'onyx-state.json');
}

export async function loadState(): Promise<PersistedState | null> {
  try {
    const raw = await fs.readFile(stateFile(), 'utf8');
    const parsed = JSON.parse(raw) as PersistedState;
    if (parsed.version !== STATE_VERSION) return null;
    if (Array.isArray(parsed.library)) {
      // The playable URL is derived, not authoritative: re-mint it from the
      // path so a library saved by an older build stays playable.
      parsed.library = parsed.library
        .filter((t): t is Track => Boolean(t && typeof t.path === 'string'))
        .map((t) => ({ ...t, url: toMediaUrl(t.path) }));
    }
    await moveCoversOutOfState(parsed);
    return parsed;
  } catch {
    return null;
  }
}

/**
 * States written before 1.1 carry covers as base64. Moves those into the cover
 * cache, then clears out cached covers nothing refers to any more. This only
 * runs on a state file that parsed, so a damaged one can't empty the cache.
 */
async function moveCoversOutOfState(state: PersistedState): Promise<void> {
  const keep = new Set<string>();
  const cached = new Map<string, string | null>();

  const convert = async (art: string | null | undefined): Promise<string | null | undefined> => {
    if (typeof art !== 'string') return art;
    let url = art;
    if (art.startsWith('data:')) {
      if (!cached.has(art)) cached.set(art, await ingestDataUrl(art));
      url = cached.get(art) ?? '';
    }
    if (!url) return null;
    keep.add(url);
    return url;
  };

  for (const track of state.library ?? []) track.artwork = (await convert(track.artwork)) ?? null;
  for (const edit of Object.values(state.edits ?? {})) {
    if (edit.artwork !== undefined) edit.artwork = await convert(edit.artwork);
  }
  state.dotImage = (await convert(state.dotImage)) ?? null;
  await collectUnusedCovers(keep);
}

let writeChain: Promise<void> = Promise.resolve();

/** Atomic, serialized write — the renderer saves often. */
export function saveState(state: PersistedState): Promise<void> {
  writeChain = writeChain.then(async () => {
    const file = stateFile();
    const tmp = `${file}.tmp`;
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(tmp, JSON.stringify({ ...state, version: STATE_VERSION }), 'utf8');
    await fs.rename(tmp, file);
  });
  return writeChain.catch((err) => {
    console.error('[onyx] failed to persist state', err);
  });
}
