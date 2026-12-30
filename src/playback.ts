// Playback engine: plays a MidiSong with plain Web Audio oscillators.
//
// avioweave/midi-player is the AvioWeave family's dedicated playback engine
// (sample-based, pitch-shifted GM-program voices) but as of this writing its
// repository holds only a design README — no shipped player code to depend
// on yet (checked its `main` branch directly before writing this). This
// oscillator fallback exists so midi-editor is independently testable and
// usable right now; swap it for `@avioweave/midi-player` once that package
// ships a real playback API, by replacing this module's `Player` behind the
// same play(song, fromTick)/stop() shape used by main.ts. Percussion (channel
// 9) gets a short noise burst instead of a pitched tone, since GM drum "notes"
// are which-drum selectors, not pitches.
import type { MidiSong } from './doc';
import { GM_PERCUSSION_CHANNEL } from './gm';

type Waveform = OscillatorType;

function waveformForProgram(program: number): Waveform {
  if (program < 8) return 'triangle'; // pianos/chromatic percussion: softer attack
  if (program < 16) return 'sine'; // organs
  if (program < 40) return 'sawtooth'; // guitars/bass/strings: brighter
  if (program < 56) return 'sawtooth'; // ensemble/brass
  return 'square'; // reed/pipe/synth leads/pads/fx/ethnic/percussive/sfx: a generic buzz
}

function noteFreq(pitch: number): number {
  return 440 * 2 ** ((pitch - 69) / 12);
}

export class Player {
  private ctx?: AudioContext;
  private timers: ReturnType<typeof setTimeout>[] = [];
  playing = false;

  /** Plays the whole song (or from fromTick) once; resolves when scheduling is done (not when sound ends). */
  play(song: MidiSong, fromTick = 0): void {
    this.stop();
    const Ctor = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
      ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return; // no Web Audio in this environment (e.g. a test runner): silently a no-op
    const ctx = new Ctor();
    this.ctx = ctx;
    this.playing = true;
    const secondsPerTick = 60 / song.tempoBpm / song.ticksPerQuarter;
    for (const track of song.tracks) {
      const isDrum = track.channel === GM_PERCUSSION_CHANNEL;
      const wave = waveformForProgram(track.program);
      for (const note of track.notes) {
        if (note.startTick + note.durationTick <= fromTick) continue;
        const startAt = Math.max(0, (note.startTick - fromTick) * secondsPerTick);
        const dur = note.durationTick * secondsPerTick;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        gain.connect(ctx.destination);
        const when = ctx.currentTime + startAt;
        gain.gain.setValueAtTime(0, when);
        gain.gain.linearRampToValueAtTime(note.velocity / 127, when + 0.01);
        gain.gain.linearRampToValueAtTime(0, when + dur);
        if (isDrum) {
          const noise = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
          const data = noise.getChannelData(0);
          for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
          const src = ctx.createBufferSource();
          src.buffer = noise;
          src.connect(gain);
          src.start(when);
          src.stop(when + dur);
        } else {
          const osc = ctx.createOscillator();
          osc.type = wave;
          osc.frequency.value = noteFreq(note.pitch);
          osc.connect(gain);
          osc.start(when);
          osc.stop(when + dur + 0.02);
        }
      }
    }
  }

  stop(): void {
    this.playing = false;
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    void this.ctx?.close();
    this.ctx = undefined;
  }
}
