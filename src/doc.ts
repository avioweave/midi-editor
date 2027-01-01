// The editor's document model: a General MIDI song (tracks, notes, tempo, time
// signature), the current selection, and undo/redo over whole-song snapshots.
//
// Design note: this is written fresh for General MIDI, not ported from
// GameMaker: Sandbox Edition's CMF-specific MusicDoc (which tracks FM
// instrument bytes, a rhythm-mode flag, and plays through an OPL2 emulator).
// The *shape* of a few operations (begin/commit undo gestures, a velocity
// field that edits either the selection or "the next new note") borrows that
// editor's interaction design, credited in the README. Everything below —
// the note/track/song data model itself, tick-based (not ms-based) timing,
// and the per-track GM `program`/`channel` fields — is designed for Standard
// MIDI Files, which have no FM/SBI/rhythm-mode concept at all.

export interface MidiNote {
  id: number;
  /** Start time, in MIDI ticks (ticksPerQuarter-relative), >= 0. */
  startTick: number;
  /** Length, in ticks, >= 1. */
  durationTick: number;
  /** MIDI note number 0-127 (60 = middle C). */
  pitch: number;
  /** Note-on velocity 1-127 (0 is "note off" in the wire format, never stored). */
  velocity: number;
}

export interface MidiTrack {
  name: string;
  /** General MIDI program number 0-127 (GM1 patch set; see gm.ts for names). */
  program: number;
  /** MIDI channel 0-15. Channel 9 is the General MIDI percussion channel by convention. */
  channel: number;
  notes: MidiNote[];
}

export interface MidiSong {
  ticksPerQuarter: number;
  tempoBpm: number;
  timeSigNum: number;
  timeSigDen: number;
  /** Where the song is considered to end/loop (ticks); defaults to the last note-off. */
  endTick: number;
  tracks: MidiTrack[];
}

export function newSong(): MidiSong {
  return {
    ticksPerQuarter: 480,
    tempoBpm: 120,
    timeSigNum: 4,
    timeSigDen: 4,
    endTick: 0,
    tracks: [{ name: 'Track 1', program: 0, channel: 0, notes: [] }],
  };
}

/** The song's last note-off tick (0 if there are no notes). */
export function lastEventTick(song: MidiSong): number {
  let last = 0;
  for (const t of song.tracks) for (const n of t.notes) last = Math.max(last, n.startTick + n.durationTick);
  return last;
}

/** Effective end: the explicit endTick, or the last note-off, whichever is later. */
export function effectiveEnd(song: MidiSong): number {
  return Math.max(song.endTick, lastEventTick(song));
}

type Change = 'song' | 'track' | 'selection';

interface Step {
  song: MidiSong;
}

function clone<T>(v: T): T {
  // structuredClone is available in Node 18+ and every modern browser.
  return typeof structuredClone === 'function' ? structuredClone(v) : (JSON.parse(JSON.stringify(v)) as T);
}

/**
 * The editable document: a song plus undo/redo, selection and "current track".
 * Mirrors the GameMaker editor's begin()/commit() gesture shape (one undo step
 * per user gesture, not per micro-edit) but snapshots the whole song (simple,
 * correct, and cheap at the note counts a hand-edited MIDI file reaches) rather
 * than diffing bytes.
 */
export class MidiDoc {
  song: MidiSong;
  track = 0;
  selection = new Set<number>();
  /** Velocity used for new notes (and reported for "tried" notes); the last one set. */
  velocity = 100;

  private nextId = 1;
  private undoStack: Step[] = [];
  private redoStack: Step[] = [];
  private pending?: Step;
  private listeners = new Set<(c: Change) => void>();

  constructor(song: MidiSong = newSong()) {
    this.song = song;
    for (const t of song.tracks) for (const n of t.notes) this.nextId = Math.max(this.nextId, n.id + 1);
  }

  on(fn: (c: Change) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(c: Change): void {
    for (const fn of this.listeners) fn(c);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Call before a gesture that may change the song. */
  begin(): void {
    this.pending = { song: clone(this.song) };
  }

  /** Call after the gesture; pushes the undo step if anything actually changed. */
  commit(): void {
    if (!this.pending) return;
    this.undoStack.push(this.pending);
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.pending = undefined;
    this.redoStack = [];
    this.song.endTick = Math.max(this.song.endTick, lastEventTick(this.song));
    this.emit('song');
  }

  /** A gesture that changed nothing: forget its undo step. */
  discard(): void {
    this.pending = undefined;
  }

  /** Clears undo/redo history (e.g. right after loading a different file). */
  resetHistory(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.pending = undefined;
  }

  /** Runs fn as one undo step. */
  edit<T>(fn: () => T): T {
    this.begin();
    const result = fn();
    this.commit();
    return result;
  }

  undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push({ song: clone(this.song) });
    this.song = clone(prev.song);
    this.selection.clear();
    this.emit('song');
  }

  redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push({ song: clone(this.song) });
    this.song = clone(next.song);
    this.selection.clear();
    this.emit('song');
  }

  // ---- note editing (each call is meant to run inside edit()/begin()..commit()) ----

  addNote(trackIndex: number, startTick: number, pitch: number, durationTick: number, velocity = this.velocity): MidiNote {
    const note: MidiNote = {
      id: this.nextId++,
      startTick: Math.max(0, Math.round(startTick)),
      durationTick: Math.max(1, Math.round(durationTick)),
      pitch: Math.max(0, Math.min(127, Math.round(pitch))),
      velocity: Math.max(1, Math.min(127, Math.round(velocity))),
    };
    this.song.tracks[trackIndex].notes.push(note);
    return note;
  }

  private findNote(id: number): { track: MidiTrack; note: MidiNote } | undefined {
    for (const track of this.song.tracks) {
      const note = track.notes.find((n) => n.id === id);
      if (note) return { track, note };
    }
    return undefined;
  }

  moveNote(id: number, startTick: number, pitch: number): void {
    const found = this.findNote(id);
    if (!found) return;
    found.note.startTick = Math.max(0, Math.round(startTick));
    found.note.pitch = Math.max(0, Math.min(127, Math.round(pitch)));
  }

  resizeNote(id: number, durationTick: number): void {
    const found = this.findNote(id);
    if (!found) return;
    found.note.durationTick = Math.max(1, Math.round(durationTick));
  }

  removeNotes(ids: Iterable<number>): void {
    const set = new Set(ids);
    for (const track of this.song.tracks) track.notes = track.notes.filter((n) => !set.has(n.id));
    for (const id of set) this.selection.delete(id);
  }

  setVelocity(ids: Iterable<number>, velocity: number): void {
    const v = Math.max(1, Math.min(127, Math.round(velocity)));
    const set = new Set(ids);
    for (const track of this.song.tracks) for (const n of track.notes) if (set.has(n.id)) n.velocity = v;
  }

  /**
   * Quantize: snaps each given note's start tick to the nearest multiple of
   * `grid` ticks (e.g. `ticksPerQuarter / 4` for a 16th-note grid). Duration
   * is left alone, matching the common "fix the onset, keep the length" DAW
   * behaviour, and never lets a note's start go negative.
   */
  quantizeNotes(ids: Iterable<number>, grid: number): void {
    const g = Math.max(1, Math.round(grid));
    const set = new Set(ids);
    for (const track of this.song.tracks) {
      for (const n of track.notes) {
        if (!set.has(n.id)) continue;
        n.startTick = Math.max(0, Math.round(n.startTick / g) * g);
      }
    }
  }

  // ---- selection ----

  /** Selects every note on the current track (e.g. for "select all" / quantize-all). */
  selectAll(): void {
    const track = this.song.tracks[this.track];
    if (!track) return;
    this.selection = new Set(track.notes.map((n) => n.id));
    this.emit('selection');
  }

  /** Clears the selection, if there is one. */
  clearSelection(): void {
    if (!this.selection.size) return;
    this.selection.clear();
    this.emit('selection');
  }

  // ---- tracks ----

  addTrack(program = 0, channel?: number): number {
    const used = new Set(this.song.tracks.map((t) => t.channel));
    const ch = channel ?? [...Array(16).keys()].find((c) => c !== 9 && !used.has(c)) ?? 0;
    this.song.tracks.push({ name: `Track ${this.song.tracks.length + 1}`, program, channel: ch, notes: [] });
    return this.song.tracks.length - 1;
  }

  removeTrack(index: number): void {
    if (this.song.tracks.length <= 1) return;
    this.song.tracks.splice(index, 1);
    if (this.track >= this.song.tracks.length) this.track = this.song.tracks.length - 1;
  }

  setProgram(trackIndex: number, program: number): void {
    this.song.tracks[trackIndex].program = Math.max(0, Math.min(127, Math.round(program)));
  }

  setChannel(trackIndex: number, channel: number): void {
    this.song.tracks[trackIndex].channel = Math.max(0, Math.min(15, Math.round(channel)));
  }

  renameTrack(trackIndex: number, name: string): void {
    this.song.tracks[trackIndex].name = name;
  }

  selectTrack(index: number): void {
    if (index === this.track) return;
    this.track = index;
    this.selection.clear();
    this.emit('track');
  }

  // ---- song-level settings ----

  setTempo(bpm: number): void {
    this.song.tempoBpm = Math.max(1, bpm);
  }

  setTimeSignature(num: number, den: number): void {
    this.song.timeSigNum = Math.max(1, Math.round(num));
    this.song.timeSigDen = Math.max(1, Math.round(den));
  }

  setEnd(tick: number): void {
    this.song.endTick = Math.max(0, Math.round(tick));
  }
}
