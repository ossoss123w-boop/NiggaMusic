# Convx Music (Web Edition)

An open-source music player with a calm, Liquid Glass-inspired interface, built with React, TypeScript, Tailwind CSS, and the Web Audio API.

## Features

- **Real Web Audio Engine & 10-Band Parametric Equalizer**: Built-in polyphonic synthesis for curated tracks plus direct local audio file playback (MP3, FLAC, WAV, M4A, OGG) routed through a 10-band `BiquadFilterNode` EQ, preamp, spatial audio width, and live spectrum analyser.
- **Liquid Glass Interface**: Translucent frosted surfaces (`GlassTintTokens` & Cupertino-inspired controls), collapsible floating sidebar on desktop, floating capsule bottom navigation and mini player on mobile, pure black OLED dark mode, daylight light mode, and customizable accent colors.
- **Now Playing Experience**: Artwork-reactive mesh gradient backdrop with Cover, synchronized timestamped Lyrics (click any line to seek), and interactive Up Next Queue views, plus playback speed and sleep timer controls.
- **Library & Discovery**: Listen Now with mood filters, Top Picks, New Releases, Speed Dial, Search with history, Radio stations, Playlists, Listen History, Replay Stats, and Sound Recognition.

## Development

```bash
npm install
npm run dev
```

Runs on `http://0.0.0.0:3000`.

## License

Licensed under the GNU General Public License v3.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
