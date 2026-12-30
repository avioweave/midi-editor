// The velocity field: how loud the selected notes play, or (with nothing
// selected) how loud new notes are drawn — carried over directly from
// GameMaker: Sandbox Edition's VelocityField (velocity.ts), because it is
// exactly the right little widget for this job regardless of file format:
// a range + number input pair that edits either "the selection" or "the
// default for what's drawn next." The only format-specific change is the
// label wording (General MIDI velocity 1-127 has no FM-driver-loudness
// story to explain, unlike CMF's SBFMDRV framing).
import type { MidiDoc } from '../doc';
import { h } from './dom';

export class VelocityField {
  readonly el: HTMLElement;
  private label = h('span', { class: 'vel-label' });
  private range = h('input', { type: 'range', min: 1, max: 127, step: 1, 'aria-label': 'Velocity' }) as HTMLInputElement;
  private num = h('input', { type: 'number', min: 1, max: 127, step: 1, 'aria-label': 'Velocity (1-127)' }) as HTMLInputElement;

  constructor(private doc: MidiDoc) {
    this.el = h('div', { class: 'vel', title: 'Velocity: how hard the note is struck (1-127).' }, this.label, this.range, this.num);
    const apply = (v: number) => {
      v = Math.max(1, Math.min(127, Math.round(v)));
      if (doc.selection.size) doc.edit(() => doc.setVelocity(doc.selection, v));
      doc.velocity = v;
      this.update();
    };
    this.range.addEventListener('input', () => apply(Number(this.range.value)));
    this.num.addEventListener('change', () => apply(Number(this.num.value)));
    doc.on(() => this.update());
    this.update();
  }

  update(): void {
    const sel = [...this.doc.selection];
    const track = this.doc.song.tracks[this.doc.track];
    let v = this.doc.velocity;
    if (sel.length && track) {
      const notes = track.notes.filter((n) => sel.includes(n.id));
      if (notes.length) v = Math.round(notes.reduce((a, n) => a + n.velocity, 0) / notes.length);
    }
    this.label.textContent = sel.length ? `Velocity · ${sel.length} note${sel.length === 1 ? '' : 's'}` : 'Velocity · new notes';
    this.range.value = String(v);
    if (document.activeElement !== this.num) this.num.value = String(v);
  }
}
