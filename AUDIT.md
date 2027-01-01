# MVP gap audit

Audited against a real piano-roll editor's expected feature set: undo/redo,
velocity editing, quantize, multi-track support, export/import round-trip
fidelity, keyboard shortcuts. Done by reading the existing architecture
(`src/doc.ts`, `src/main.ts`, `src/ui/*`, `src/smf.ts`) and its 29-test suite
before changing anything.

## Already solid (verified, not touched)

- **Undo/redo model** (`MidiDoc.begin/commit/undo/redo`, whole-song snapshots,
  200-step cap) — correct and already tested (`tests/doc.test.ts`). The gap
  was that it had **zero UI or keyboard access**: no button anywhere, no
  `keydown` handler for Ctrl+Z/Ctrl+Y. Fixed below.
- **Velocity editing** (`VelocityField`, `MidiDoc.setVelocity`) — edits the
  selection or "next new note" default, tested.
- **Multi-track support** (`MidiDoc.addTrack/removeTrack/setProgram/
  setChannel`, `TrackList` UI with per-track mute/solo, ghost notes from
  other tracks behind the active one) — real, tested.
- **Export/import round-trip fidelity** (`src/smf.ts`): a real Standard MIDI
  File format-1 writer and reader. `tests/smf.test.ts` round-trips ticks,
  pitches, durations, velocities, across single/multiple tracks, chords,
  tempo, time signature and `ticksPerQuarter`, plus a format sanity check
  and a non-MIDI error path. No changes needed.

## Genuine gaps found and fixed

1. **Undo/redo was unreachable from the UI.** The model and its 2 existing
   tests (`tests/doc.test.ts`) proved the logic worked, but `src/main.ts`
   never called `doc.undo()`/`doc.redo()` from anywhere a user could reach —
   no button, no keyboard shortcut. Fixed: added Undo/Redo toolbar buttons
   (enabled/disabled live via `doc.canUndo`/`doc.canRedo`) plus Ctrl+Z /
   Ctrl+Shift+Z / Ctrl+Y global shortcuts (also honored while a number field
   has focus, since that's exactly when a user wants to back out a velocity
   edit).
2. **No quantize command at all.** `MidiDoc` had no method to snap existing
   notes to the beat grid after a free-hand drag — a genuinely missing
   piano-roll staple, not just a UI gap. Fixed: `MidiDoc.quantizeNotes(ids,
   grid)` snaps each note's start tick to the nearest grid multiple (keeps
   duration, never goes negative), wired to a toolbar "🧲 Quantize" button
   that quantizes the selection, or the whole current track if nothing is
   selected. Tests in `tests/doc.test.ts` cover rounding, the zero floor,
   and that only the targeted ids move.
3. **Keyboard shortcuts were limited to Delete/Backspace, and only while the
   canvas itself had focus.** Added, as global shortcuts guarded against
   hijacking text input (`isTyping()` check in `src/main.ts`): Ctrl/Cmd+Z
   undo, Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y redo, Ctrl/Cmd+A select-all-on-
   current-track (new `MidiDoc.selectAll()`), Escape clear-selection (new
   `MidiDoc.clearSelection()`), Space toggles play/stop. The existing
   canvas-scoped Delete/Backspace shortcut was left as-is.

Tests added: 5 new cases in `tests/doc.test.ts` (quantize rounding/floor/
id-scoping, selectAll, clearSelection) — 29 → 34 passing, `npm run
typecheck` clean.

## Explicitly out of scope (honest, not silently dropped)

- **Copy/paste of notes.** No clipboard model exists (`MidiDoc` has no
  `clipboard` field or `paste(atTick)` method). A real implementation needs
  a decision on paste-target semantics (paste at playhead vs. at the
  original relative offset vs. at the mouse) that's a genuine design choice,
  not a one-line fix — left undone rather than rushed.
- **Arrow-key nudging of selected notes** (semitone/tick stepping). Same
  reasoning: needs a decision on step size (grid-snapped vs. 1 tick, Shift
  for coarse) that deserves its own pass, not a bolt-on.
- **Quantize strength/swing** (partial quantize, e.g. "50% toward the grid")
  and **quantizing note duration**, not just onset. The fix above does the
  standard "fix the onset, keep the length" behavior; strength/swing is a
  separate, more opinionated feature.
- **Sample-accurate/synth playback.** `src/playback.ts` is explicitly a
  placeholder (Web Audio oscillators) per the README's own "Dependency plan"
  section, pending `avioweave/midi-player` shipping a real API. Not this
  repo's gap to fix.
- **Per-note controller/pitch-bend/aftertouch data.** `src/smf.ts`'s reader
  explicitly skips these event types on import (see `readTrackBody`) because
  `MidiDoc`'s note model has nowhere to store them. A file round-tripped
  through this editor will silently drop that data. This is a real fidelity
  gap for files that use those features, but fixing it means extending the
  core note/track data model, not a contained edit — documented here rather
  than attempted as a rushed addition.
