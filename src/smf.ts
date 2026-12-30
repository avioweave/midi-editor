// Standard MIDI File (SMF, format 1) reader and writer for a MidiSong.
//
// Design note: avioweave/midi-forge's src/midi-export.ts already has a real,
// tested SMF *writer* (songToMidiBytes) worth knowing about, but it is wired
// to midi-forge's own `GeneratedSong`/`GeneratedNote` shape (ms-based timing,
// a fixed lead/harmony/bass/percussion role map, no reader at all — it only
// needs to write, never to re-open a file for editing). An editor needs a
// writer AND a reader that round-trip the same tick-exact data, for an
// arbitrary number of tracks/programs/channels a user assembles by hand. So
// this module is written fresh against the data this editor actually edits:
// MidiSong/MidiTrack/MidiNote (doc.ts), ticks (not milliseconds, which avoids
// any rounding loss on write-then-read), and a generic one-track-per-MidiTrack
// layout rather than a fixed role set. The low-level byte mechanics (variable-
// length quantities, big-endian chunk lengths, delta-time event streams) are
// the Standard MIDI File spec itself — there's only one correct way to encode
// those, so expect them to look structurally similar to any compliant writer,
// midi-export.ts included.
import type { MidiSong, MidiTrack } from './doc';

const HEADER_TAG = [0x4d, 0x54, 0x68, 0x64]; // "MThd"
const TRACK_TAG = [0x4d, 0x54, 0x72, 0x6b]; // "MTrk"
const PERCUSSION_CHANNEL = 9;

function writeVlq(value: number): number[] {
  let buffer = value & 0x7f;
  let remaining = value >> 7;
  const bytes: number[] = [];
  while (remaining > 0) {
    buffer <<= 8;
    buffer |= (remaining & 0x7f) | 0x80;
    remaining >>= 7;
  }
  for (;;) {
    bytes.push(buffer & 0xff);
    if (buffer & 0x80) buffer >>= 8;
    else break;
  }
  return bytes;
}

function u32(value: number): number[] {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}
function u16(value: number): number[] {
  return [(value >>> 8) & 0xff, value & 0xff];
}

interface Ev {
  tick: number;
  order: number; // tie-break so off-before-on-at-same-tick etc. stays deterministic
  bytes: number[];
}

function trackChunk(events: Ev[], name: string): number[] {
  const sorted = [...events].sort((a, b) => (a.tick !== b.tick ? a.tick - b.tick : a.order - b.order));
  const body: number[] = [];
  const nameBytes = Array.from(name).map((c) => c.charCodeAt(0) & 0xff);
  body.push(...writeVlq(0), 0xff, 0x03, ...writeVlq(nameBytes.length), ...nameBytes);
  let prev = 0;
  for (const e of sorted) {
    body.push(...writeVlq(Math.max(0, e.tick - prev)), ...e.bytes);
    prev = e.tick;
  }
  body.push(0x00, 0xff, 0x2f, 0x00); // end of track
  return [...TRACK_TAG, ...u32(body.length), ...body];
}

/** Writes a MidiSong to Standard MIDI File (format 1) bytes: one tempo/meta track, then one track per MidiTrack. */
export function writeSmf(song: MidiSong): Uint8Array {
  const tempoMicros = Math.round(60_000_000 / song.tempoBpm);
  const metaTrack = trackChunk(
    [
      { tick: 0, order: -3, bytes: [0xff, 0x51, 0x03, (tempoMicros >>> 16) & 0xff, (tempoMicros >>> 8) & 0xff, tempoMicros & 0xff] },
      { tick: 0, order: -2, bytes: [0xff, 0x58, 0x04, song.timeSigNum, Math.log2(song.timeSigDen) | 0, 24, 8] },
    ],
    'Tempo',
  );

  const trackChunks = song.tracks.map((track) => {
    const events: Ev[] = [{ tick: 0, order: -1, bytes: [0xc0 | track.channel, track.program & 0x7f] }];
    for (const n of track.notes) {
      events.push({ tick: n.startTick, order: 0, bytes: [0x90 | track.channel, n.pitch, n.velocity] });
      events.push({ tick: n.startTick + n.durationTick, order: 1, bytes: [0x80 | track.channel, n.pitch, 0] });
    }
    return trackChunk(events, track.name);
  });

  const header = [...HEADER_TAG, ...u32(6), ...u16(1), ...u16(1 + trackChunks.length), ...u16(song.ticksPerQuarter)];
  return new Uint8Array([...header, ...metaTrack, ...trackChunks.flat()]);
}

/** Reads a note on/off event stream for one MTrk chunk's body into note/program/name facts. */
function readTrackBody(
  body: Uint8Array,
): { name: string; program: number; channel: number; hadProgramChange: boolean; notes: { startTick: number; durationTick: number; pitch: number; velocity: number }[] } {
  let i = 0;
  let tick = 0;
  let name = '';
  let program = 0;
  let channel = 0;
  let hadProgramChange = false;
  let runningStatus = 0;
  const open = new Map<number, { startTick: number; velocity: number }>(); // pitch -> open note-on
  const notes: { startTick: number; durationTick: number; pitch: number; velocity: number }[] = [];

  const readVlq = (): number => {
    let value = 0;
    for (;;) {
      const b = body[i++];
      value = (value << 7) | (b & 0x7f);
      if (!(b & 0x80)) break;
    }
    return value;
  };

  while (i < body.length) {
    tick += readVlq();
    let status = body[i];
    if (status & 0x80) {
      runningStatus = status;
      i++;
    } else {
      status = runningStatus;
    }
    const type = status & 0xf0;
    const ch = status & 0x0f;

    if (status === 0xff) {
      const metaType = body[i++];
      const len = readVlq();
      const data = body.slice(i, i + len);
      i += len;
      if (metaType === 0x03) name = Array.from(data).map((b) => String.fromCharCode(b)).join('');
      // tempo (0x51) and time signature (0x58) at the track level are ignored here:
      // this writer always puts them on the dedicated meta track (see readSmf).
    } else if (status === 0xf0 || status === 0xf7) {
      const len = readVlq();
      i += len; // sysex: skip, not used by this editor
    } else if (type === 0xc0) {
      program = body[i++];
      channel = ch;
      hadProgramChange = true;
    } else if (type === 0x90 || type === 0x80) {
      const pitch = body[i++];
      const velocity = body[i++];
      channel = ch;
      if (type === 0x90 && velocity > 0) {
        open.set(pitch, { startTick: tick, velocity });
      } else {
        const start = open.get(pitch);
        if (start) {
          open.delete(pitch);
          notes.push({ startTick: start.startTick, durationTick: Math.max(1, tick - start.startTick), pitch, velocity: start.velocity });
        }
      }
    } else if (type === 0xa0 || type === 0xb0 || type === 0xe0) {
      i += 2; // aftertouch / control change / pitch bend: two data bytes, not represented in this editor
      channel = ch;
    } else if (type === 0xd0) {
      i += 1; // channel pressure: one data byte
      channel = ch;
    } else {
      // unknown/unsupported status: bail out rather than mis-parse the rest of the chunk
      break;
    }
  }
  return { name, program, channel, hadProgramChange, notes };
}

/** Reads Standard MIDI File bytes (format 0 or 1) back into a MidiSong. */
export function readSmf(bytes: Uint8Array): MidiSong {
  const tag = (off: number) => String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
  if (tag(0) !== 'MThd') throw new Error('Not a Standard MIDI File (missing MThd header).');
  const readU32 = (off: number) => (bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3];
  const readU16 = (off: number) => (bytes[off] << 8) | bytes[off + 1];

  const headerLen = readU32(4);
  const trackCount = readU16(10);
  const ticksPerQuarter = readU16(12);

  let offset = 8 + headerLen;
  let tempoBpm = 120;
  let timeSigNum = 4;
  let timeSigDen = 4;
  const tracks: MidiTrack[] = [];

  for (let t = 0; t < trackCount; t++) {
    if (tag(offset) !== 'MTrk') throw new Error(`Expected MTrk chunk at byte ${offset}.`);
    const len = readU32(offset + 4);
    const body = bytes.slice(offset + 8, offset + 8 + len);
    offset += 8 + len;

    // Pull tempo/time-signature meta events out of ANY track (writers vary on which
    // track carries them), without disturbing readTrackBody's own event cursor.
    scanMeta(body, (metaType, data) => {
      if (metaType === 0x51 && data.length === 3) tempoBpm = 60_000_000 / ((data[0] << 16) | (data[1] << 8) | data[2]);
      if (metaType === 0x58 && data.length >= 2) {
        timeSigNum = data[0];
        timeSigDen = 2 ** data[1];
      }
    });

    const read = readTrackBody(body);
    if (!read.hadProgramChange && read.notes.length === 0 && t === 0 && trackCount > 1) {
      continue; // a dedicated tempo/meta track (no program change, no notes): not a musical track
    }
    tracks.push({
      name: read.name || `Track ${tracks.length + 1}`,
      program: read.program,
      channel: read.channel,
      notes: read.notes.map((n, idx) => ({ id: tracks.length * 100000 + idx, ...n })),
    });
  }

  if (tracks.length === 0) tracks.push({ name: 'Track 1', program: 0, channel: 0, notes: [] });

  // Reassign sequential, collision-free ids across the whole song.
  let id = 1;
  for (const track of tracks) for (const n of track.notes) n.id = id++;

  let endTick = 0;
  for (const track of tracks) for (const n of track.notes) endTick = Math.max(endTick, n.startTick + n.durationTick);

  return { ticksPerQuarter, tempoBpm, timeSigNum, timeSigDen, endTick, tracks };
}

/** Walks one MTrk body's meta events only (ignores channel events) without consuming the caller's cursor. */
function scanMeta(body: Uint8Array, onMeta: (type: number, data: Uint8Array) => void): void {
  let i = 0;
  let runningStatus = 0;
  const readVlq = (): number => {
    let value = 0;
    for (;;) {
      const b = body[i++];
      value = (value << 7) | (b & 0x7f);
      if (!(b & 0x80)) break;
    }
    return value;
  };
  while (i < body.length) {
    readVlq(); // delta time, unused here
    let status = body[i];
    if (status & 0x80) {
      runningStatus = status;
      i++;
    } else {
      status = runningStatus;
    }
    if (status === 0xff) {
      const metaType = body[i++];
      const len = readVlq();
      onMeta(metaType, body.slice(i, i + len));
      i += len;
    } else if (status === 0xf0 || status === 0xf7) {
      const len = readVlq();
      i += len;
    } else {
      const type = status & 0xf0;
      if (type === 0x90 || type === 0x80 || type === 0xa0 || type === 0xb0 || type === 0xe0) i += 2;
      else if (type === 0xc0 || type === 0xd0) i += 1;
      else break;
    }
  }
}
