// The Instruments tab: one row per track, each a General MIDI program
// picker with a name and number, plus a "try it" button that plays a short
// phrase on that program so a user can audition before committing a track
// to it. Loosely inspired by GameMaker: Sandbox Edition's InstrumentPanel
// (instrument.ts) having a dedicated tab for instrument assignment away
// from the note-editing workspace, and its preset-preview-on-pick pattern —
// but there is no instrument *shaping* here (no operators/envelopes/SBI
// bytes to edit), only picking one of the 128 fixed GM program numbers, so
// this panel is far smaller than its reference.
import type { MidiDoc } from '../doc';
import { GM_PROGRAM_NAMES } from '../gm';
import { Player } from '../playback';
import { clear, h } from './dom';

export class InstrumentPanel {
  readonly el = h('div', { class: 'instruments' });
  private player = new Player();

  constructor(private doc: MidiDoc) {
    doc.on((c) => c === 'song' && this.render());
    this.render();
  }

  render(): void {
    const doc = this.doc;
    const rows = doc.song.tracks.map((track, i) => {
      const picker = h(
        'select',
        { 'aria-label': `Program for ${track.name}` },
        ...GM_PROGRAM_NAMES.map((name, p) => h('option', { value: String(p), selected: p === track.program }, `${p}: ${name}`)),
      ) as HTMLSelectElement;
      picker.addEventListener('change', () => doc.edit(() => doc.setProgram(i, Number(picker.value))));
      const tryIt = h(
        'button',
        {
          onclick: () => {
            this.player.play(
              { ...doc.song, tracks: [{ ...track, program: Number(picker.value), notes: [{ id: -1, startTick: 0, durationTick: doc.song.ticksPerQuarter, pitch: 60, velocity: 100 }] }] },
              0,
            );
          },
        },
        'Try it',
      );
      return h('div', { class: 'inst-row' }, h('b', null, track.name), picker, tryIt);
    });
    clear(this.el, ...rows, h('p', { class: 'hint' }, 'General MIDI programs are a fixed 128-entry list defined by the GM spec, so there is nothing to design or shape here beyond picking one.'));
  }
}
