# AvioWeave MIDI Editor

<img src="icon.svg" width="72" height="72" alt="icon" align="right">

A browser-based piano-roll editor for Standard MIDI Files (.mid) and General
MIDI: track list with a GM program picker, a piano-roll grid for the
selected track (add/move/delete/resize notes, velocity editing, quantize),
a song-level panel (tempo, time signature, length), undo/redo, keyboard
shortcuts, basic playback, and real Standard MIDI File load/save.

See [`AUDIT.md`](AUDIT.md) for an honest MVP-gap audit: what already worked
(undo/redo model, velocity editing, multi-track, SMF round-trip), what was
genuinely missing and got fixed (undo/redo's UI/keyboard access, quantize,
broader shortcuts), and what's still explicitly out of scope (copy/paste,
arrow-key nudge, per-note controller data).

Part of the [AvioWeave](https://github.com/avioweave) family.

**Live demo:** build `docs/` with `npm run build` and serve it (or enable
GitHub Pages on this repo) — `npm run dev` runs it locally with Vite.

## This is a new editor, not a port

[GameMaker: Sandbox Edition](https://github.com/lewismoten/GameMaker-SandboxEdition)
(Lewis Moten's own, separate DOS-game-preservation project) has a real,
working music editor for Sound Blaster `.CMF` files, built around FM
instruments (SBI settings), a drum/rhythm mode, and playback through
PlayIt-compatible code. It was read (read-only) as a **design and UX
reference** while building this repo — not copied.

**CMF/SBI/FM-instrument specifics are GameMaker Sandbox Edition's own, and
belong to Lewis Moten's separate project; none of that source text or that
format's logic is reproduced here.** Standard MIDI Files and General MIDI
are a different, publicly specified format with a different data model
(note on/off + velocity, a 128-entry fixed program list, no FM operators,
no rhythm-mode switch), so this repo's code — the song/note/track data
model, the Standard MIDI File reader/writer, the playback engine, and every
UI component — was designed and written fresh for that model.

### What's genuinely new here
- `src/doc.ts` — the `MidiDoc` document model (notes/tracks/tempo/time
  signature, selection, undo/redo over whole-song snapshots). Tick-based
  (not millisecond-based) timing throughout, chosen specifically so a
  write-then-read round trip is exact — a GM-specific design decision.
- `src/smf.ts` — a real Standard MIDI File (format 1) reader *and* writer.
  [`avioweave/midi-forge`](https://github.com/avioweave/midi-forge)'s
  `src/midi-export.ts` already has a tested SMF *writer*, but it's wired to
  its own ms-timed, fixed-role (`lead`/`harmony`/`bass`/`percussion`)
  `GeneratedSong` shape and has no reader — an editor needs to read back
  whatever a user assembles across an arbitrary number of tracks/programs,
  so this module was written against this repo's own `MidiSong` shape. The
  low-level byte mechanics (variable-length quantities, chunk headers,
  delta-time streams) are the SMF spec itself, so expect them to look
  structurally similar to any compliant writer — that's not duplication,
  there's only one correct way to encode those bytes.
- `src/gm.ts` — the General MIDI 1 program table and percussion key map (no
  FM/SBI equivalent exists to port).
- `src/playback.ts` — a Web Audio oscillator-based player (see "Playback" below).
- `src/ui/roll.ts`, `src/ui/tracks.ts`, `src/ui/instrument.ts`,
  `src/ui/songPanel.ts`, `src/ui/velocity.ts`, `src/ui/tabs.ts`,
  `src/ui/dom.ts` — all written fresh against `MidiDoc`, with their own
  canvas rendering, hit-testing and drag state machines.

### Interaction design deliberately borrowed from the GameMaker reference
The CMF editor's *UX patterns* (not its code) are genuinely good and
format-agnostic, so they were reused on purpose:
- **A small tool palette** (draw / select / erase / pan) for the piano roll,
  rather than one undifferentiated drag gesture.
- **Editing one track at a time**, with the other tracks shown faintly
  ("ghost notes") behind it, so a busy song stays readable.
- **A velocity field** that edits either the current selection or "the next
  new note" — the same input serves both jobs, which is a nice, discoverable
  affordance regardless of file format.
- **Three tabs — Song / Instruments / Settings** — splitting the actual
  note-editing workspace from per-track instrument assignment and from
  song-wide numbers (tempo, length). The *labels'* meaning differs: this
  editor's "Instruments" tab is just a General MIDI program picker per
  track, because GM has no per-instrument FM shaping to do.
- **One song-level settings panel** with tempo / time signature / length as
  separate small fields, each with its own explanatory hint, and an
  explicit "end at last note" action instead of asking the user to compute it.

Explicitly dropped from the reference (no GM equivalent): the drum-kit
("rhythm mode") toggle, FM instrument-shaping UI, SBI preset browser, and
"strip events the player ignores" housekeeping — all CMF/PlayIt-specific.

## Playback

[`avioweave/midi-player`](https://github.com/avioweave/midi-player) is the
AvioWeave family's dedicated MIDI playback engine (sample-based,
pitch-shifted GM-program voices, no third-party soundbank). As of this
writing its `main` branch holds a design README only — no shipped player
API yet (checked directly before building this). This repo currently plays
songs with a small `Player` class (`src/playback.ts`) built on plain Web
Audio oscillators (waveform chosen per General MIDI program family; a short
noise burst stands in for channel-10 percussion), so the editor is usable
and independently testable right now.

**Dependency plan:** once `avioweave/midi-player` ships a real `play(song,
fromTick)` / `stop()` API, swap `src/playback.ts`'s `Player` for a thin
wrapper around that package behind the same shape used by `src/main.ts`
and `src/ui/instrument.ts`'s "Try it" button — nothing else in this repo
needs to change.

## Using it

```bash
npm install
npm run dev        # local editor at the printed URL
npm run build      # static build into docs/ (ready for GitHub Pages)
npm test           # vitest: note editing, SMF round-trip, track/program assignment
npm run typecheck  # tsc --noEmit
```

As a library:

```ts
import { MidiDoc, newSong, writeSmf, readSmf, gmProgramName } from '@avioweave/midi-editor';

const doc = new MidiDoc(newSong());
doc.edit(() => doc.addNote(0, 0, 60, 480, 100)); // middle C, one beat, forte
const bytes = writeSmf(doc.song);                 // real .mid bytes
const reloaded = readSmf(bytes);                  // same notes back
```

## Keyboard shortcuts

- **Delete / Backspace** (piano roll focused): delete the selected notes.
- **Ctrl/Cmd+Z**: undo. **Ctrl/Cmd+Shift+Z** or **Ctrl/Cmd+Y**: redo.
- **Ctrl/Cmd+A**: select every note on the current track.
- **Escape**: clear the selection.
- **Space**: toggle play/stop.

Undo/redo are also available as toolbar buttons (disabled when there's
nothing to undo/redo), and quantize as a toolbar "🧲 Quantize" button.

## Tests

`npm test` runs 34 vitest cases:
- Note editing (`tests/doc.test.ts`): add/move/resize/delete, velocity on a
  subset of notes, range clamping, undo/redo, quantize, select-all/clear-
  selection, song-end tracking.
- Standard MIDI File round-trip (`tests/smf.test.ts`): write then re-read
  gives back the same ticks/pitches/durations/velocities, across single and
  multiple tracks, chords (simultaneous notes), tempo, time signature, and
  `ticksPerQuarter`; a format sanity check on the written header; and an
  error path for non-MIDI bytes.
- Track/program assignment (`tests/doc.test.ts`): adding a track picks a
  free, non-percussion channel by default; several new tracks get distinct
  channels; a program can be reassigned in place; the percussion channel can
  be assigned explicitly; the last track can't be removed.

## License

MIT.
