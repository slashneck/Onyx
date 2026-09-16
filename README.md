<p align="center">
  <img src="docs/banner.png" alt="ONYX" width="100%">
</p>

<p align="center">
  <a href="https://github.com/slashneck/Onyx/releases/latest"><img src="https://img.shields.io/github/v/release/slashneck/Onyx?style=flat-square&label=release&color=f4f4f4&labelColor=161616" alt="Latest release"></a>
  <a href="https://github.com/slashneck/Onyx/releases"><img src="https://img.shields.io/github/downloads/slashneck/Onyx/total?style=flat-square&color=f4f4f4&labelColor=161616" alt="Downloads"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%26%2011-f4f4f4?style=flat-square&labelColor=161616" alt="Windows 10 and 11">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-f4f4f4?style=flat-square&labelColor=161616" alt="GPL 3.0"></a>
</p>

<p align="center">
  <a href="https://github.com/slashneck/Onyx/releases/latest"><b>Download for Windows</b></a>
  &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="#features">Features</a>
  &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="#visualizers">Visualizers</a>
  &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="#building">Build it yourself</a>
</p>

<br>

ONYX plays the music already sitting on your disk and gives it something worth looking at. The visualizers read the
audio as it plays, so what you see follows the track instead of looping a canned animation. Everything stays on your
machine. There is no account, no library to upload to, and nothing that talks to a server.

## Features

**Eight visualizers.** Spectrum, particles, waveform, radial, cascade, orbits, a stereo VU meter, and timed lyrics.
Press a number key to switch, or let one take the whole screen.

**Reads the audio properly.** Frequency bands are log spaced and tilted so a normal mix looks balanced rather than
bass heavy. Beat detection tracks tempo and locks to it, so the reactive modes move with the song and not with every
hi-hat.

**Plays what you already have.** mp3, flac, wav, m4a and ogg, from any folder. Drop in files or point it at a whole
music folder and it builds the library itself.

**Edit tags, covers and lyrics.** Change the title, artist, album or cover art on any track. Paste lyrics or a whole
.lrc file, then time each line by tapping a button as the song plays. Your audio files are never rewritten.

**Metadata that travels with the song.** Edits are stored beside the file, so they survive a reinstall, a rebuilt
library, or moving the folder to another drive. Export a track as one `.onyxpack` and whoever opens it gets the cover,
the lyrics and the tags with it.

**Fits into Windows.** Media keys work, and the track, artist and cover art show up in the volume flyout.

## Visualizers

| | |
|---|---|
| **Spectrum** | Log spaced bars on a reflective floor, with peak caps that hold and fall |
| **Particles** | A particle field driven by onsets, with a shockwave on every beat |
| **Waveform** | The live waveform with its recent history receding behind it |
| **Radial** | A mirrored circular spectrum that turns once per bar when the tempo is clear |
| **Cascade** | A scrolling spectrogram of the last few seconds, with an optional colour palette |
| **Orbits** | One satellite per frequency band, orbiting a core that moves with the bass |
| **VU** | Stereo needles with real 300 ms ballistics and separate peak lamps |
| **Lyrics** | Timed lyrics that follow the track, with the current line lit |

## Install

Download `ONYX-Setup` from the [latest release](https://github.com/slashneck/Onyx/releases/latest) and run it. It
installs for your Windows account only, so it does not ask for admin rights, and it keeps itself up to date.

The setup is not code signed, so Windows SmartScreen may say it protected your PC. Click **More info** and then
**Run anyway**. Every release lists the SHA-256 of its files.

You need Windows 10 or 11, 64 bit. If you would rather not install anything, the same release has a zip you can
unpack and run.

## Building

```bash
npm install
npm run dev      # dev build with hot reload
npm run release  # installer and zip in release/
```

Node 20 or newer, on Windows. [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) covers the architecture, how the visualizer
engine is put together, and how the audio analysis is calibrated.

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).

## Credits

Built by [slashneck](https://github.com/slashneck), together with Claude (Anthropic) as a co-author.
