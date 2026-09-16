import { app } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { PersistedState, Track } from '../shared/types';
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
    return parsed;
  } catch {
    return null;
  }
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
