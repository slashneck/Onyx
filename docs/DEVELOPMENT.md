# Developing ONYX

## Running it

```bash
npm install
```

Development (Vite dev server + hot reload, Electron attached):

```bash
npm run dev
```

Production build, then launch:

```bash
npm start
```

## Packaging a release

```bash
npm run release
```

Runs the full pipeline: clean `dist/`/`release/`, rebuild the icon, build with source maps
and dev conveniences stripped, obfuscate the output, verify the obfuscation actually
happened (`scripts/assert-obfuscated.js` — hard gate, aborts packaging on failure), then
produce both `release/ONYX Setup <version>.exe` (NSIS installer) and
`release/ONYX-<version>-win.zip` (flat zip, executable at the root — this is what an
external updater would download and extract).

`npm run package` builds only the unpacked folder, no installer/zip, for quick local testing.

> If `npm install` fails to fetch the Electron binary, the cached zip usually landed in
> `%LOCALAPPDATA%\electron\Cache`. Re-run `node node_modules/electron/install.js`, or
> extract that zip into `node_modules/electron/dist` and put `electron.exe` in
> `node_modules/electron/path.txt`.
>
> If `electron-builder` fails extracting `winCodeSign` with "Cannot create symbolic link:
> A required privilege is not held", it's trying to unpack two macOS `.dylib` symlinks that
> need Developer Mode or admin to create — irrelevant on Windows. Extract the archive
> yourself into the stable cache path so the builder skips the step:
> ```bash
> node_modules/7zip-bin/win/x64/7za.exe x "$LOCALAPPDATA/electron-builder/Cache/winCodeSign/<hash>.7z" -o"$LOCALAPPDATA/electron-builder/Cache/winCodeSign/winCodeSign-2.6.0"
> ```

## Formats

`mp3` · `flac` · `wav` · `m4a` · `ogg` (plus `opus`, `aac`, `oga`)

Decoding is Chromium's, so anything Chrome plays, ONYX plays. Tags, duration, bitrate and
embedded cover art are read with `music-metadata` in the main process.

## Visualizers

Eight modes, switchable from the picker at the top right of the stage or with `1`–`8`:

| Mode | What it does |
| --- | --- |
| **Spectrum** | Log-spaced frequency bars on a reflective floor, with falling peak caps |
| **Particles** | Beat-driven particle field; each transient fires a burst and a shockwave |
| **Waveform** | The live waveform with its recent history receding beneath it |
| **Radial** | Mirrored circular spectrum around a breathing core, with expanding beat rings |
| **Cascade** | Scrolling spectrogram of the last few seconds |
| **Orbits** | A satellite per band group, orbiting a core that breathes with the bass |
| **VU** | Stereo analogue meters with spring-and-damper needle ballistics |
| **Lyrics** | Timed lyrics that follow the track — the active line is lit, neighbours fall away |

Cascade is the one mode that can leave monochrome: press `C` for a spectrogram heat
palette. Every other mode ignores the setting and stays black and white by design.

## Editing tags, cover art and lyrics

Hover any track and hit the pencil (or press `E` for the playing track) to open the editor.

- **Details** — title, artist, album/EP, album artist, track number, year, genre, and cover
  art from any local image (downscaled to 640px before storage).
- **Lyrics** — paste plain lines or a whole `.lrc`. To time them, press play and hit **Set**
  on each line as it lands; the active line highlights live so you can see the sync
  drifting. `Shift ±0.25` nudges every stamp at once, a timestamp jumps playback to that
  line, and **Copy LRC** exports the result.

**Audio files are never modified.** Edits are stored as an override layer applied on top of
whatever the file's real tags say — `Revert to file tags` drops them. Writing tags back into
the file would need a separate writer per container (ID3, Vorbis comments, MP4 atoms) and a
bad write corrupts the file, so it's deliberately not done.

### Portable metadata

Overrides don't live only in app state, because that made them a single point of failure —
lose the state file and the work is gone. They travel two ways, both defined in
`shared/portable.ts` and implemented in `electron/portable.ts`:

- **Sidecar** — `<file>.onyx.json` written next to the audio on every save. Picked up
  automatically on import, so edits survive a reinstall, a rebuilt library, or moving the
  folder to another machine. Writing is best-effort: a read-only folder must never make an
  edit look like it failed, since the edit is already safe in app state.
- **`.onyxpack`** — a zip holding the audio plus the manifest. Dropping one into ONYX
  behaves exactly like dropping the song, cover and lyrics included. This is the "send a
  track to someone" path.

Both are **untrusted input** — a pack can come from anyone — so `parseSidecar` validates and
clamps rather than trusting the JSON: string lengths are capped, numeric ranges checked,
artwork restricted to raster MIME types (an SVG cover would be a needless script vector),
and only the two expected zip entries are read, by exact name, so nothing can traverse out
of the import directory.

## Keyboard

| Key | Action |
| --- | --- |
| `Space` | Play / pause |
| `←` `→` | Seek ∓5s |
| `Shift`+`←` `→` | Previous / next track |
| `↑` `↓` | Volume |
| `M` | Mute |
| `S` | Shuffle |
| `R` | Cycle repeat (off → all → one) |
| `B` | Toggle the library panel |
| `V` / `Shift`+`V` | Next / previous visualizer |
| `1`–`8` | Jump to a visualizer |
| `C` | Colour palette (Cascade only) |
| `E` | Edit the playing track |
| `I` | Immersive mode |
| `F` | Fullscreen |
| `Ctrl`+`F` | Focus search |
| `Esc` | Leave fullscreen / immersive / editor |

Hardware media keys (play/pause, next, previous) work while the app is running, and the
track, artist and album art appear in the Windows volume flyout via the media session.

## Architecture

```
electron/          main process
  main.ts          window, IPC, media keys, single instance
  protocol.ts       onyx-media:// — serves local files with byte-range support
  library.ts        folder walking + tag parsing
  store.ts          atomic JSON persistence
shared/types.ts     the contract between main and renderer
src/
  audio/            Web Audio graph and the per-frame analysis
  visualizer/        the engine: types, shared drawing helpers, registry, modes/
  state/            store, persistence, media session, shortcuts
  components/        React UI
```

### The visualizer engine

A mode is a self-contained module. It receives a canvas surface and one `AudioFrame`, and
draws exactly one frame. It knows nothing about playback, the library, or the other modes.

```ts
export interface Visualizer {
  id: string;
  name: string;
  blurb: string;
  supportsColor?: boolean;
  configure?(options: VisualizerOptions): void;
  init?(surface: Surface): void;
  draw(surface: Surface, frame: AudioFrame): void;
  dispose?(): void;
}
```

`AudioFrame` carries the time-domain samples, a perceptually spaced `bands` array with its
`peaks`, band energies (`bass`/`mid`/`treble`), overall `level`/`loudness`, per-channel VU
and peak readings, a decaying `beat` envelope with a one-frame `beatHit`, tempo
(`bpm`/`beatPhase`/`beatConfidence`), `centroid`, `stereoWidth`, `silent`, and playback
`position` for modes that follow the track (like Lyrics).

### How the analysis is calibrated

Details that are easy to get subtly wrong, and why they're the way they are:

- **8192-point FFT, float data.** At 4096 there were fewer than three bins under the whole
  28–60 Hz range, so the lowest bars all read the same bin and moved in lockstep.
  `getFloatFrequencyData` avoids the 8-bit quantisation of the byte API.
- **Bands integrate power across fractional bin edges.** Partial bins at the edges are
  weighted by overlap, and a band narrower than one bin is interpolated rather than snapped.
  That's what removed the stair-stepping across the bottom two octaves.
- **+3 dB/octave pink tilt.** Music averages a roughly -3 dB/octave spectrum, so a
  physically flat analyser always looks bass-heavy. The tilt makes pink noise read flat,
  which is the standard calibration — and it replaced a hand-tuned fudge factor.
- **Two dB ranges, deliberately.** Bands map -92..-12 dBFS; loudness and peak meters map
  -60..0. A single narrow band is far quieter than the whole signal, so reusing the band
  ceiling for meters pins them at maximum on any normally-mastered track.
- **The analyser's own smoothing is off.** It would blunt exactly the frame-to-frame change
  onset detection measures. Display smoothing happens in the engine instead, where it's
  time-based with separate attack and release — so behaviour no longer depends on whether
  the display runs at 60 or 144 Hz. `approach()` in `visualizer/draw.ts` is the same idea
  for modes.
- **Onset detection is log-domain spectral flux.** A linear-domain flux scales with absolute
  level, so on a loudness-war master every frame looks busy; a dB difference is a ratio, so
  a kick that doubles the low end reads the same at -20 or -6 dBFS. The threshold is an
  adaptive *median* — a mean gets dragged around by the spikes it's meant to detect.
- **`beatHit` is gated against the tempo grid.** Raw onsets stay sensitive because the tempo
  estimator needs every hat and sixteenth to correlate against, but only onsets landing near
  a predicted beat are reported as beats. Without that gate the beat-reactive modes fire
  seven to thirteen times a second and look frantic.
- **Tempo is autocorrelation over an 8 s onset envelope**, weighted by a log-normal prior
  around 120 BPM (a half-time lag correlates just as well on its own, so the prior is what
  prevents octave errors), with parabolic interpolation around the peak to beat the 10 ms
  grid quantisation. `npm run check:analysis` verifies this against synthetic tracks
  generated at a known BPM.
- **Analysis state resets on track change.** Tempo comes from an eight-second history, so
  without a reset a new track inherits the previous one's grid and can sit locked to the
  wrong tempo.

**To add a mode:** drop a file in `src/visualizer/modes/` exporting a factory, then add one
line to `VISUALIZERS` in `src/visualizer/registry.ts`. Nothing else in the app changes.

Everything is grayscale by design — `src/visualizer/draw.ts` only exposes a `white(alpha)`
helper, and embedded cover art is desaturated in CSS.

## Notes on things that bite

- **Custom protocol, not `file://`.** The path is base64url-encoded into
  `onyx-media://local/<token>`. As a *standard* scheme, Chromium normalizes
  `scheme:///C:/…` into host `c` and destroys the drive letter. The handler implements
  `Range` so seeking inside large FLAC/WAV files doesn't buffer the whole file, and sends
  `Cache-Control: no-store` so a deleted or replaced file can't be served from cache.
- **Persisted URLs are re-derived from the path on load.** The URL is derived data; a
  library saved by an older build stays playable.
- **Canvas trails erase alpha (`destination-out`), never paint black.** Repeatedly
  painting a translucent black over a canvas asymptotes at a residue that never clears —
  it freezes into a static haze. Cascade learned this the hard way and now expresses
  depth purely through a composite gradient.
- **State saving is debounced *and* throttled.** `timeupdate` fires several times a second
  during playback; a pure debounce means nothing is ever written while music is playing.
- **Beat detection uses spectral flux, not raw bass energy.** Watching bass energy against
  its own average only works when the kick sits in near-silence — on a heavily compressed
  master the bass band is permanently hot and nothing crosses the threshold. Flux (the
  summed frame-to-frame rise across the whole spectrum) keys off "something new started"
  instead, which survives that kind of mastering.
- **`putImageData` replaces pixels, it doesn't composite.** Writing low-alpha noise
  straight onto a canvas with it erases whatever was underneath. Anywhere ONYX layers
  generated grain/texture, it goes through a scratch canvas and `drawImage` instead.

## Testing

The app drives itself for verification via `window.__onyxDebug`, only installed when the
main process is started with `ONYX_AUTOMATION` set — normal runs expose nothing.

```bash
node scripts/make-test-audio.js ./test-audio   # deterministic synthetic tracks
npm run shots                                   # screenshots + analyser stats, all modes
npm run check:analysis                          # tempo vs known BPM, metering, silence
npm run check:portable                          # sidecar + .onyxpack round trip
npm run check:formats                           # real-file decode + metadata (point at your own files)
npm run check:persistence                       # two-phase relaunch check
```

Automation runs in **its own profile directory** (`%TEMP%\onyx-automation-profile`), chosen
before anything reads the real one. It has to: the harness clears and rebuilds the library
and persistence writes that straight to disk, so sharing a profile with the real app means a
verification run silently destroys whatever library the user actually had.

`scripts/automation/` also holds `profile.js` (canvas luminance profile over time). The
persistence check runs in two phases — `ONYX_PHASE=1 npm run check:persistence` sets state
and exits, then `ONYX_PHASE=2 npm run check:persistence` asserts it came back and prints
PASS/FAIL.

## Marketing captures

`npm run store` drives the real app through a wholly fictional demo library (invented
artists, procedurally generated cover art, one synthesized audio bed) and composes
1920×1080 store frames into `store/`. Nothing in that library refers to real files, artists,
or anyone's actual music — see `src/demoLibrary.ts`.
