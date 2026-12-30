import { describe, it, expect } from 'vitest';
import { writeSmf, readSmf } from '../src/smf';
import type { MidiSong } from '../src/doc';
import { newSong } from '../src/doc';

function songWith(overrides: Partial<MidiSong> = {}): MidiSong {
  return { ...newSong(), ...overrides };
}

describe('Standard MIDI File round-trip', () => {
  it('round-trips a single track of notes exactly (tick, pitch, duration, velocity)', () => {
    const song = songWith({
      tracks: [
        {
          name: 'Lead',
          program: 40,
          channel: 0,
          notes: [
            { id: 1, startTick: 0, durationTick: 480, pitch: 60, velocity: 100 },
            { id: 2, startTick: 480, durationTick: 240, pitch: 64, velocity: 80 },
            { id: 3, startTick: 960, durationTick: 960, pitch: 67, velocity: 127 },
          ],
        },
      ],
    });
    const bytes = writeSmf(song);
    const back = readSmf(bytes);
    expect(back.tracks).toHaveLength(1);
    const notes = back.tracks[0].notes.map(({ startTick, durationTick, pitch, velocity }) => ({ startTick, durationTick, pitch, velocity }));
    expect(notes).toEqual([
      { startTick: 0, durationTick: 480, pitch: 60, velocity: 100 },
      { startTick: 480, durationTick: 240, pitch: 64, velocity: 80 },
      { startTick: 960, durationTick: 960, pitch: 67, velocity: 127 },
    ]);
    expect(back.tracks[0].program).toBe(40);
    expect(back.tracks[0].channel).toBe(0);
  });

  it('round-trips multiple tracks, each keeping its own program, channel and notes', () => {
    const song = songWith({
      tracks: [
        { name: 'Bass', program: 33, channel: 1, notes: [{ id: 1, startTick: 0, durationTick: 480, pitch: 36, velocity: 100 }] },
        { name: 'Drums', program: 0, channel: 9, notes: [{ id: 2, startTick: 0, durationTick: 60, pitch: 38, velocity: 110 }] },
        { name: 'Pad', program: 90, channel: 2, notes: [] },
      ],
    });
    const back = readSmf(writeSmf(song));
    expect(back.tracks).toHaveLength(3);
    expect(back.tracks[0]).toMatchObject({ program: 33, channel: 1 });
    expect(back.tracks[0].notes[0]).toMatchObject({ startTick: 0, durationTick: 480, pitch: 36, velocity: 100 });
    expect(back.tracks[1]).toMatchObject({ program: 0, channel: 9 });
    expect(back.tracks[1].notes[0]).toMatchObject({ startTick: 0, durationTick: 60, pitch: 38, velocity: 110 });
    expect(back.tracks[2].notes).toHaveLength(0); // an empty track round-trips too, not mistaken for the meta track
  });

  it('round-trips tempo and time signature', () => {
    const song = songWith({ tempoBpm: 95, timeSigNum: 3, timeSigDen: 4 });
    const back = readSmf(writeSmf(song));
    expect(Math.round(back.tempoBpm)).toBe(95);
    expect(back.timeSigNum).toBe(3);
    expect(back.timeSigDen).toBe(4);
  });

  it('round-trips ticksPerQuarter', () => {
    const song = songWith({ ticksPerQuarter: 960 });
    const back = readSmf(writeSmf(song));
    expect(back.ticksPerQuarter).toBe(960);
  });

  it('round-trips simultaneous notes on the same track (chords)', () => {
    const song = songWith({
      tracks: [
        {
          name: 'Chord',
          program: 0,
          channel: 0,
          notes: [
            { id: 1, startTick: 0, durationTick: 480, pitch: 60, velocity: 90 },
            { id: 2, startTick: 0, durationTick: 480, pitch: 64, velocity: 90 },
            { id: 3, startTick: 0, durationTick: 480, pitch: 67, velocity: 90 },
          ],
        },
      ],
    });
    const back = readSmf(writeSmf(song));
    const pitches = back.tracks[0].notes.map((n) => n.pitch).sort((a, b) => a - b);
    expect(pitches).toEqual([60, 64, 67]);
  });

  it('writes a recognizable Standard MIDI File header', () => {
    const bytes = writeSmf(songWith());
    const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    expect(tag).toBe('MThd');
    const formatType = (bytes[8] << 8) | bytes[9];
    expect(formatType).toBe(1);
  });

  it('throws a clear error on bytes that are not a MIDI file', () => {
    expect(() => readSmf(new Uint8Array([1, 2, 3, 4]))).toThrow(/MThd/);
  });
});
