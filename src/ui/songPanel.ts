// The Settings tab: song-level tempo, time signature, and where the song
// ends/loops — the General MIDI equivalent of GameMaker: Sandbox Edition's
// SongPanel (songPanel.ts). Carried-over design: one small form per
// song-level fact, each with its own "why" hint, plus an explicit "end at
// last note" action rather than requiring the user to compute it. Dropped
// entirely from that reference: the drum-kit (rhythm mode) toggle and the
// velocity-scaling/"strip ignored events" tools, which are CMF/PlayIt-
// specific housekeeping with no General MIDI equivalent (a GM file's
// channel 10 is simply percussion-by-convention, not a mode switch; GM has
// no "events the player ignores" concept the way the CMF->PlayIt path does).
import type { MidiDoc } from '../doc';
import { effectiveEnd, lastEventTick } from '../doc';
import { clear, h } from './dom';

export class SongPanel {
  readonly el = h('div', { class: 'song-panel' });

  constructor(private doc: MidiDoc) {
    doc.on((c) => c === 'song' && this.render());
    this.render();
  }

  render(): void {
    const doc = this.doc;
    const song = doc.song;

    const tempo = h('input', { type: 'number', min: 1, max: 400, value: String(Math.round(song.tempoBpm)), 'aria-label': 'Tempo (BPM)' }) as HTMLInputElement;
    tempo.addEventListener('change', () => doc.edit(() => doc.setTempo(Number(tempo.value) || song.tempoBpm)));

    const num = h('input', { type: 'number', min: 1, max: 32, value: String(song.timeSigNum), 'aria-label': 'Time signature numerator' }) as HTMLInputElement;
    const den = h(
      'select',
      { 'aria-label': 'Time signature denominator' },
      ...[1, 2, 4, 8, 16, 32].map((d) => h('option', { value: String(d), selected: d === song.timeSigDen }, String(d))),
    ) as HTMLSelectElement;
    const applySig = () => doc.edit(() => doc.setTimeSignature(Number(num.value) || song.timeSigNum, Number(den.value) || song.timeSigDen));
    num.addEventListener('change', applySig);
    den.addEventListener('change', applySig);

    const end = h('input', { type: 'number', min: 0, value: String(song.endTick), 'aria-label': 'Song end (ticks)' }) as HTMLInputElement;
    end.addEventListener('change', () => doc.edit(() => doc.setEnd(Number(end.value) || 0)));
    const endAtLast = h('button', { onclick: () => doc.edit(() => doc.setEnd(lastEventTick(song))) }, 'End at last note');

    const totalNotes = song.tracks.reduce((a, t) => a + t.notes.length, 0);

    clear(
      this.el,
      h('div', { class: 'field' }, h('span', null, 'Tempo (BPM)'), tempo),
      h('div', { class: 'field' }, h('span', null, 'Time signature'), h('div', { class: 'toolbar' }, num, h('span', null, '/'), den)),
      h('div', { class: 'field' }, h('span', null, `Ends/loops at tick ${effectiveEnd(song)} (ticks per quarter note: ${song.ticksPerQuarter})`), h('div', { class: 'toolbar' }, end, endAtLast)),
      h('p', { class: 'hint' }, `${totalNotes.toLocaleString()} notes · ${song.tracks.length} track${song.tracks.length === 1 ? '' : 's'}`),
    );
  }
}
