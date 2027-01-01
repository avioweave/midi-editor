import { describe, it, expect } from 'vitest';
import { MidiDoc, newSong, lastEventTick, effectiveEnd } from '../src/doc';

describe('MidiDoc note editing', () => {
  it('adds a note and reports it on the right track', () => {
    const doc = new MidiDoc(newSong());
    doc.edit(() => doc.addNote(0, 480, 60, 240, 90));
    expect(doc.song.tracks[0].notes).toHaveLength(1);
    const n = doc.song.tracks[0].notes[0];
    expect(n).toMatchObject({ startTick: 480, pitch: 60, durationTick: 240, velocity: 90 });
  });

  it('moves a note by id', () => {
    const doc = new MidiDoc(newSong());
    const note = doc.edit(() => doc.addNote(0, 0, 60, 240));
    doc.edit(() => doc.moveNote(note.id, 960, 64));
    const n = doc.song.tracks[0].notes[0];
    expect(n.startTick).toBe(960);
    expect(n.pitch).toBe(64);
  });

  it('resizes a note', () => {
    const doc = new MidiDoc(newSong());
    const note = doc.edit(() => doc.addNote(0, 0, 60, 240));
    doc.edit(() => doc.resizeNote(note.id, 960));
    expect(doc.song.tracks[0].notes[0].durationTick).toBe(960);
  });

  it('removes notes by id, including from selection', () => {
    const doc = new MidiDoc(newSong());
    const a = doc.edit(() => doc.addNote(0, 0, 60, 240));
    const b = doc.edit(() => doc.addNote(0, 240, 64, 240));
    doc.selection.add(a.id).add(b.id);
    doc.edit(() => doc.removeNotes([a.id]));
    expect(doc.song.tracks[0].notes.map((n) => n.id)).toEqual([b.id]);
    expect(doc.selection.has(a.id)).toBe(false);
    expect(doc.selection.has(b.id)).toBe(true);
  });

  it('sets velocity on a set of notes without touching others', () => {
    const doc = new MidiDoc(newSong());
    const a = doc.edit(() => doc.addNote(0, 0, 60, 240, 50));
    const b = doc.edit(() => doc.addNote(0, 240, 64, 240, 50));
    doc.edit(() => doc.setVelocity([a.id], 127));
    expect(doc.song.tracks[0].notes.find((n) => n.id === a.id)!.velocity).toBe(127);
    expect(doc.song.tracks[0].notes.find((n) => n.id === b.id)!.velocity).toBe(50);
  });

  it('clamps pitch and velocity to valid MIDI ranges', () => {
    const doc = new MidiDoc(newSong());
    doc.edit(() => doc.addNote(0, -10, 200, -5, 999));
    const n = doc.song.tracks[0].notes[0];
    expect(n.startTick).toBe(0);
    expect(n.pitch).toBe(127);
    expect(n.durationTick).toBe(1);
    expect(n.velocity).toBe(127);
  });

  it('undo reverts a note add, redo reapplies it', () => {
    const doc = new MidiDoc(newSong());
    doc.edit(() => doc.addNote(0, 0, 60, 240));
    expect(doc.song.tracks[0].notes).toHaveLength(1);
    doc.undo();
    expect(doc.song.tracks[0].notes).toHaveLength(0);
    doc.redo();
    expect(doc.song.tracks[0].notes).toHaveLength(1);
  });

  it('undo stack coalesces nothing across separate edit() calls (one gesture = one step)', () => {
    const doc = new MidiDoc(newSong());
    doc.edit(() => doc.addNote(0, 0, 60, 240));
    doc.edit(() => doc.addNote(0, 240, 62, 240));
    expect(doc.song.tracks[0].notes).toHaveLength(2);
    doc.undo();
    expect(doc.song.tracks[0].notes).toHaveLength(1);
    doc.undo();
    expect(doc.song.tracks[0].notes).toHaveLength(0);
  });

  it('a discarded gesture does not create an undo step', () => {
    const doc = new MidiDoc(newSong());
    doc.begin();
    doc.discard();
    expect(doc.canUndo).toBe(false);
  });

  it('tracks the effective song end as the last note-off', () => {
    const doc = new MidiDoc(newSong());
    doc.edit(() => doc.addNote(0, 1000, 60, 500));
    expect(lastEventTick(doc.song)).toBe(1500);
    expect(effectiveEnd(doc.song)).toBe(1500);
    doc.edit(() => doc.setEnd(3000));
    expect(effectiveEnd(doc.song)).toBe(3000);
  });

  it('quantizes a note start to the nearest grid tick without touching duration', () => {
    const doc = new MidiDoc(newSong());
    const note = doc.edit(() => doc.addNote(0, 103, 60, 240)); // 103 -> nearest 120-tick grid is 120
    doc.edit(() => doc.quantizeNotes([note.id], 120));
    const n = doc.song.tracks[0].notes[0];
    expect(n.startTick).toBe(120);
    expect(n.durationTick).toBe(240);
  });

  it('quantize never moves a note to a negative start', () => {
    const doc = new MidiDoc(newSong());
    const note = doc.edit(() => doc.addNote(0, 40, 60, 240)); // 40 -> nearest 120-tick grid is 0
    doc.edit(() => doc.quantizeNotes([note.id], 120));
    expect(doc.song.tracks[0].notes[0].startTick).toBe(0);
  });

  it('quantize only moves the notes in the given id set', () => {
    const doc = new MidiDoc(newSong());
    const a = doc.edit(() => doc.addNote(0, 50, 60, 240));
    const b = doc.edit(() => doc.addNote(0, 50, 64, 240));
    doc.edit(() => doc.quantizeNotes([a.id], 120));
    expect(doc.song.tracks[0].notes.find((n) => n.id === a.id)!.startTick).toBe(0);
    expect(doc.song.tracks[0].notes.find((n) => n.id === b.id)!.startTick).toBe(50);
  });

  it('selectAll selects every note on the current track only', () => {
    const doc = new MidiDoc(newSong());
    const a = doc.edit(() => doc.addNote(0, 0, 60, 240));
    const b = doc.edit(() => doc.addNote(0, 240, 64, 240));
    doc.edit(() => doc.addTrack(0));
    doc.selectTrack(0);
    doc.selectAll();
    expect(doc.selection.has(a.id)).toBe(true);
    expect(doc.selection.has(b.id)).toBe(true);
    expect(doc.selection.size).toBe(2);
  });

  it('clearSelection empties the selection', () => {
    const doc = new MidiDoc(newSong());
    const a = doc.edit(() => doc.addNote(0, 0, 60, 240));
    doc.selection.add(a.id);
    doc.clearSelection();
    expect(doc.selection.size).toBe(0);
  });
});

describe('MidiDoc track and program assignment', () => {
  it('adds a track with a program and a free, non-percussion channel', () => {
    const doc = new MidiDoc(newSong());
    const idx = doc.edit(() => doc.addTrack(40)); // 40 = Violin
    expect(doc.song.tracks[idx].program).toBe(40);
    expect(doc.song.tracks[idx].channel).not.toBe(9);
  });

  it('assigns distinct channels across several new tracks, skipping 9', () => {
    const doc = new MidiDoc(newSong()); // track 0 already holds channel 0
    const i1 = doc.edit(() => doc.addTrack(0));
    const i2 = doc.edit(() => doc.addTrack(0));
    const channels = doc.song.tracks.map((t) => t.channel);
    expect(new Set(channels).size).toBe(channels.length);
    expect(channels).not.toContain(9);
    expect(i1).not.toBe(i2);
  });

  it('changes a track program in place', () => {
    const doc = new MidiDoc(newSong());
    doc.edit(() => doc.setProgram(0, 73)); // 73 = Flute
    expect(doc.song.tracks[0].program).toBe(73);
  });

  it('explicitly assigns the percussion channel when asked', () => {
    const doc = new MidiDoc(newSong());
    const idx = doc.edit(() => doc.addTrack(0, 9));
    expect(doc.song.tracks[idx].channel).toBe(9);
  });

  it('removes a track and keeps the selected track index valid', () => {
    const doc = new MidiDoc(newSong());
    doc.edit(() => doc.addTrack(0));
    doc.selectTrack(1);
    doc.edit(() => doc.removeTrack(1));
    expect(doc.track).toBeLessThan(doc.song.tracks.length);
  });

  it('refuses to remove the last remaining track', () => {
    const doc = new MidiDoc(newSong());
    doc.edit(() => doc.removeTrack(0));
    expect(doc.song.tracks).toHaveLength(1);
  });
});

describe('MidiDoc song settings', () => {
  it('sets tempo and time signature', () => {
    const doc = new MidiDoc(newSong());
    doc.edit(() => doc.setTempo(140));
    doc.edit(() => doc.setTimeSignature(3, 4));
    expect(doc.song.tempoBpm).toBe(140);
    expect(doc.song.timeSigNum).toBe(3);
    expect(doc.song.timeSigDen).toBe(4);
  });

  it('rejects a non-positive tempo', () => {
    const doc = new MidiDoc(newSong());
    doc.edit(() => doc.setTempo(-10));
    expect(doc.song.tempoBpm).toBeGreaterThan(0);
  });
});
