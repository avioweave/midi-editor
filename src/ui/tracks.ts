// The track list: one row per MidiTrack, with a General MIDI program picker,
// channel, mute/solo, and add/remove — the General-MIDI equivalent of
// GameMaker: Sandbox Edition's TrackList (read-only reference: tracks.ts in
// that editor). Carried-over interaction design: click a track's name to
// select it for editing in the piano roll, mute (M) / solo (S) toggle
// buttons per track, an explicit "add track" affordance rather than tracks
// always existing. What's different by necessity: GameMaker Sandbox
// Edition's picker is a <select> of *FM instrument presets already defined
// in the song's own instrument bank* (so instruments are shared/edited
// objects referenced by index); General MIDI has no equivalent bank to
// manage — "the instrument" is just picking one of 128 fixed program
// numbers directly off the General MIDI spec — so the picker here is a
// plain <select> of GM_PROGRAM_NAMES with no separate "Instruments" editing
// surface needed per instrument the way CMF/SBI needs one.
import type { MidiDoc } from '../doc';
import { GM_PROGRAM_NAMES } from '../gm';
import { clear, h } from './dom';

export class TrackList {
  readonly el = h('div', { class: 'tracks', role: 'list', 'aria-label': 'Tracks' });
  muted = new Set<number>();
  solo = new Set<number>();
  onSelect?: () => void;

  constructor(private doc: MidiDoc) {
    doc.on((c) => (c === 'song' || c === 'track') && this.render());
    this.render();
  }

  private heard(index: number): boolean {
    return this.solo.size ? this.solo.has(index) : !this.muted.has(index);
  }

  render(): void {
    const doc = this.doc;
    const rows = doc.song.tracks.map((track, i) => {
      const program = h(
        'select',
        { 'aria-label': `Program for ${track.name}` },
        ...GM_PROGRAM_NAMES.map((name, p) => h('option', { value: String(p), selected: p === track.program }, `${p}: ${name}`)),
      );
      program.addEventListener('change', () => doc.edit(() => doc.setProgram(i, Number((program as HTMLSelectElement).value))));

      const channel = h(
        'select',
        { 'aria-label': `Channel for ${track.name}`, title: 'MIDI channel (10 is the General MIDI percussion channel)' },
        ...Array.from({ length: 16 }, (_, c) => h('option', { value: String(c), selected: c === track.channel }, `Ch ${c + 1}${c === 9 ? ' (drums)' : ''}`)),
      );
      channel.addEventListener('change', () => doc.edit(() => doc.setChannel(i, Number((channel as HTMLSelectElement).value))));

      const mute = h(
        'button',
        { class: 'ms', 'aria-pressed': String(this.muted.has(i)), title: 'Mute', onclick: () => (this.muted.has(i) ? this.muted.delete(i) : this.muted.add(i), this.render()) },
        'M',
      );
      const solo = h(
        'button',
        { class: 'ms', 'aria-pressed': String(this.solo.has(i)), title: 'Solo', onclick: () => (this.solo.has(i) ? this.solo.delete(i) : this.solo.add(i), this.render()) },
        'S',
      );
      const remove = h('button', { class: 'ms', title: 'Remove this track', disabled: doc.song.tracks.length <= 1, onclick: () => (doc.edit(() => doc.removeTrack(i)), this.render(), this.onSelect?.()) }, '×');

      const name = h('button', {
        class: 'track-name',
        'aria-current': i === doc.track ? 'true' : undefined,
        onclick: () => (doc.selectTrack(i), this.onSelect?.()),
      }, `${track.name} · ${track.notes.length} note${track.notes.length === 1 ? '' : 's'}`);

      return h(
        'div',
        { class: `track${i === doc.track ? ' active' : ''}${this.heard(i) ? '' : ' silent'}`, role: 'listitem' },
        name,
        h('div', { class: 'track-tools' }, program, channel, mute, solo, remove),
      );
    });

    const add = h('button', { class: 'add-track', onclick: () => (doc.edit(() => doc.addTrack(0)), this.render()) }, '+ Add track');
    clear(this.el, ...rows, add);
  }
}
