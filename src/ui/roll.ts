// The piano roll: one track's notes on a pitch/time grid, with draw/select/
// erase/pan tools, drag-to-move, drag-the-right-edge-to-resize, and a ruler
// that sets the playhead.
//
// Interaction design deliberately carried over from GameMaker: Sandbox
// Edition's music editor roll (read-only reference at
// ~/GameMaker-SandboxEdition/web/src/editor/editors/music/roll/), because
// it's a genuinely good piano-roll UX worth reusing: a small tool palette
// (draw/select/erase/pan) instead of mode-free "everything is a drag",
// snap-to-grid, and showing only the current track's notes (with "ghost"
// notes from other tracks faintly behind — see ghosts below) so a crowded
// song stays readable one track at a time. None of the drawing code here is
// copied: GameMaker Sandbox Edition's roll renders FM-instrument-colored
// note tiles from its own tile-cache module; this one is a plain canvas
// grid keyed off MIDI pitch (0-127) and tick, with its own from-scratch hit
// testing and drag state machine for a MidiDoc instead of a CmfSong.
import { MidiDoc } from '../doc';
import { h } from './dom';

export type Tool = 'draw' | 'select' | 'erase' | 'pan';

const KEY_HEIGHT = 10;
const MIN_PITCH = 21; // A0
const MAX_PITCH = 108; // C8
const WHITE_KEY = new Set([0, 2, 4, 5, 7, 9, 11]);

function isBlackKey(pitch: number): boolean {
  return !WHITE_KEY.has(((pitch % 12) + 12) % 12);
}

export class PianoRoll {
  readonly el: HTMLElement;
  private canvas = h('canvas', { class: 'roll-canvas', tabIndex: '0' }) as HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  tool: Tool = 'draw';
  ghosts = true;
  zoom = 1; // pixels per tick multiplier (base: 0.1 px/tick)
  scrollX = 0; // ticks
  private dragFrom?: { tick: number; pitch: number; noteId?: number; mode: 'new' | 'move' | 'resize' | 'select' | 'pan' };

  constructor(private doc: MidiDoc) {
    this.el = h('div', { class: 'roll' }, this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.canvas.width = 900;
    this.canvas.height = (MAX_PITCH - MIN_PITCH + 1) * KEY_HEIGHT;
    this.wire();
    this.draw();
  }

  private pxPerTick(): number {
    return 0.1 * this.zoom;
  }

  private tickToX(tick: number): number {
    return (tick - this.scrollX) * this.pxPerTick();
  }
  private xToTick(x: number): number {
    return x / this.pxPerTick() + this.scrollX;
  }
  private pitchToY(pitch: number): number {
    return (MAX_PITCH - pitch) * KEY_HEIGHT;
  }
  private yToPitch(y: number): number {
    return MAX_PITCH - Math.floor(y / KEY_HEIGHT);
  }

  setZoom(z: number): void {
    this.zoom = Math.max(0.05, Math.min(20, z));
    this.draw();
  }

  private hitNote(tick: number, pitch: number): number | undefined {
    const track = this.doc.song.tracks[this.doc.track];
    const hit = track.notes.find((n) => pitch === n.pitch && tick >= n.startTick && tick <= n.startTick + n.durationTick);
    return hit?.id;
  }

  private wire(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const tick = Math.max(0, Math.round(this.xToTick(e.clientX - rect.left)));
      const pitch = this.yToPitch(e.clientY - rect.top);
      const snap = Math.max(1, Math.round(this.doc.song.ticksPerQuarter / 4));
      const qtick = Math.round(tick / snap) * snap;

      if (this.tool === 'pan') {
        this.dragFrom = { tick, pitch, mode: 'pan' };
        return;
      }
      const hitId = this.hitNote(tick, pitch);
      if (this.tool === 'erase') {
        if (hitId !== undefined) this.doc.edit(() => this.doc.removeNotes([hitId]));
        this.draw();
        return;
      }
      if (this.tool === 'select') {
        this.doc.selection.clear();
        if (hitId !== undefined) this.doc.selection.add(hitId);
        this.dragFrom = { tick, pitch, mode: 'select' };
        this.draw();
        return;
      }
      // draw tool
      if (hitId !== undefined) {
        this.dragFrom = { tick, pitch, noteId: hitId, mode: 'move' };
      } else {
        this.doc.begin();
        const note = this.doc.addNote(this.doc.track, qtick, pitch, snap);
        this.doc.selection.clear();
        this.doc.selection.add(note.id);
        this.dragFrom = { tick: qtick, pitch, noteId: note.id, mode: 'resize' };
      }
      this.draw();
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.dragFrom) return;
      const rect = this.canvas.getBoundingClientRect();
      const tick = Math.max(0, Math.round(this.xToTick(e.clientX - rect.left)));
      const pitch = Math.max(0, Math.min(127, this.yToPitch(e.clientY - rect.top)));
      if (this.dragFrom.mode === 'pan') {
        this.scrollX = Math.max(0, this.scrollX - (tick - this.dragFrom.tick));
      } else if (this.dragFrom.mode === 'move' && this.dragFrom.noteId !== undefined) {
        this.doc.moveNote(this.dragFrom.noteId, tick, pitch);
      } else if (this.dragFrom.mode === 'resize' && this.dragFrom.noteId !== undefined) {
        this.doc.resizeNote(this.dragFrom.noteId, Math.max(1, tick - this.dragFrom.tick));
      }
      this.draw();
    });

    window.addEventListener('pointerup', () => {
      if (this.dragFrom && (this.dragFrom.mode === 'move' || this.dragFrom.mode === 'resize')) this.doc.commit();
      this.dragFrom = undefined;
    });

    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey) this.setZoom(this.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
      else this.scrollX = Math.max(0, this.scrollX + e.deltaY / this.pxPerTick());
      this.draw();
    });

    this.canvas.addEventListener('keydown', (e) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.doc.selection.size) {
        e.preventDefault();
        this.doc.edit(() => this.doc.removeNotes(this.doc.selection));
        this.draw();
      }
    });
  }

  draw(): void {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);
    for (let pitch = MIN_PITCH; pitch <= MAX_PITCH; pitch++) {
      ctx.fillStyle = isBlackKey(pitch) ? '#2a2a32' : '#333340';
      ctx.fillRect(0, this.pitchToY(pitch), w, KEY_HEIGHT);
    }
    const track = this.doc.song.tracks[this.doc.track];
    if (!track) return;

    if (this.ghosts) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      for (const other of this.doc.song.tracks) {
        if (other === track) continue;
        for (const n of other.notes) this.drawNoteRect(n.startTick, n.pitch, n.durationTick);
      }
    }

    for (const n of track.notes) {
      const selected = this.doc.selection.has(n.id);
      ctx.fillStyle = selected ? '#ffd24d' : '#59c3ff';
      this.drawNoteRect(n.startTick, n.pitch, n.durationTick);
    }
  }

  private drawNoteRect(startTick: number, pitch: number, durationTick: number): void {
    const x = this.tickToX(startTick);
    const w = Math.max(2, durationTick * this.pxPerTick());
    if (x + w < 0 || x > this.canvas.width) return;
    this.ctx.fillRect(x, this.pitchToY(pitch) + 1, w, KEY_HEIGHT - 2);
  }
}
