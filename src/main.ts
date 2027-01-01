// The editor's entry point: wires doc, piano roll, track list, instrument
// panel, song panel, velocity field and tabs together, and the transport
// (play/stop) and file load/save buttons. Shape borrowed deliberately from
// GameMaker: Sandbox Edition's music.ts (read-only reference) — tabbed
// song/instruments/settings panels sharing one transport bar, a toolbar
// of roll tools that only shows on the Song tab — because that overall
// layout is a solid, already-proven editor shell; none of this file's code
// is copied (there is no CMF/project/registerEditor concept here — this is
// a plain static-page app with its own file input/download for load/save).
import './style.css';
import { h, clear } from './ui/dom';
import { MidiDoc, newSong } from './doc';
import { readSmf, writeSmf } from './smf';
import { PianoRoll, type Tool } from './ui/roll';
import { TrackList } from './ui/tracks';
import { InstrumentPanel } from './ui/instrument';
import { SongPanel } from './ui/songPanel';
import { VelocityField } from './ui/velocity';
import { TABS, loadTab, saveTab, type Tab } from './ui/tabs';
import { Player } from './playback';

const doc = new MidiDoc(newSong());
const player = new Player();
const roll = new PianoRoll(doc);
const tracks = new TrackList(doc);
tracks.onSelect = () => roll.draw();
const instruments = new InstrumentPanel(doc);
const songPanel = new SongPanel(doc);
const velocity = new VelocityField(doc);

const playBtn = h('button', { class: 'primary', onclick: () => (player.playing ? stop() : play()) }, '▶ Play');
function play(): void {
  player.play(doc.song, 0);
  playBtn.textContent = '■ Stop';
}
function stop(): void {
  player.stop();
  playBtn.textContent = '▶ Play';
}

const undoBtn = h('button', { title: 'Undo (Ctrl+Z)', 'aria-label': 'Undo', onclick: () => (doc.undo(), roll.draw()) }, '↶ Undo') as HTMLButtonElement;
const redoBtn = h('button', { title: 'Redo (Ctrl+Y / Ctrl+Shift+Z)', 'aria-label': 'Redo', onclick: () => (doc.redo(), roll.draw()) }, '↷ Redo') as HTMLButtonElement;
function refreshHistory(): void {
  undoBtn.disabled = !doc.canUndo;
  redoBtn.disabled = !doc.canRedo;
}
doc.on(() => refreshHistory());
refreshHistory();

/** Snap unit shared with the piano roll's own draw-tool snapping (a 16th note). */
function snapTicks(): number {
  return Math.max(1, Math.round(doc.song.ticksPerQuarter / 4));
}
const quantizeBtn = h(
  'button',
  { title: 'Quantize selected notes to the nearest 16th note (or the whole track if nothing is selected).', onclick: () => {
    const ids = doc.selection.size ? doc.selection : doc.song.tracks[doc.track]?.notes.map((n) => n.id) ?? [];
    if (!Array.from(ids).length) return;
    doc.edit(() => doc.quantizeNotes(ids, snapTicks()));
    roll.draw();
  } },
  '🧲 Quantize',
);

const fileInput = h('input', { type: 'file', accept: '.mid,.midi', style: 'display:none' }) as HTMLInputElement;
fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    doc.song = readSmf(bytes);
    doc.track = 0;
    doc.selection.clear();
    doc.resetHistory();
    tracks.render();
    instruments.render();
    songPanel.render();
    roll.draw();
  } catch (e) {
    alert(`Could not read this file: ${(e as Error).message}`);
  }
});
const loadBtn = h('button', { onclick: () => fileInput.click() }, '📂 Open .mid');
const saveBtn = h('button', {
  onclick: () => {
    const bytes = writeSmf(doc.song);
    const blob = new Blob([bytes.slice().buffer], { type: 'audio/midi' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: 'song.mid' }) as HTMLAnchorElement;
    a.click();
    URL.revokeObjectURL(url);
  },
}, '💾 Save .mid');

const tools: Tool[] = ['draw', 'select', 'erase', 'pan'];
const toolBar = h(
  'div',
  { class: 'toolbar', role: 'group', 'aria-label': 'Tool' },
  ...tools.map((t) => {
    const icon = { draw: '✏️', select: '⬚', erase: '⌫', pan: '✋' }[t];
    const b = h('button', { 'aria-pressed': String(roll.tool === t), onclick: () => ((roll.tool = t), refreshTools()) }, icon);
    return b;
  }),
);
function refreshTools(): void {
  [...toolBar.children].forEach((btn, i) => btn.setAttribute('aria-pressed', String(tools[i] === roll.tool)));
}

const panels: Record<Tab, HTMLElement> = {
  song: h('div', { class: 'panel' }, tracks.el, h('div', { class: 'roll-col' }, roll.el, velocity.el)),
  instruments: h('div', { class: 'panel' }, instruments.el),
  settings: h('div', { class: 'panel' }, songPanel.el),
};

const tabBar = h(
  'div',
  { class: 'tabrow', role: 'tablist' },
  ...TABS.map(([key, label, title]) =>
    h('button', { class: 'tab', role: 'tab', title, 'aria-selected': String(loadTab() === key), onclick: () => showTab(key) }, label),
  ),
);

function showTab(tab: Tab): void {
  for (const [k, el] of Object.entries(panels)) el.hidden = k !== tab;
  toolBar.hidden = tab !== 'song';
  [...tabBar.children].forEach((b, i) => b.setAttribute('aria-selected', String(TABS[i][0] === tab)));
  saveTab(tab);
}

const root = h(
  'div',
  { class: 'app' },
  tabBar,
  h('div', { class: 'toolbar' }, playBtn, loadBtn, saveBtn, fileInput, undoBtn, redoBtn, quantizeBtn, toolBar),
  panels.song,
  panels.instruments,
  panels.settings,
);

showTab(loadTab());
clear(document.body, root);

// ---- keyboard shortcuts (ignored while typing in a text field/select) ----
function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

window.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (isTyping(e.target)) {
    // Undo/redo still make sense while a number field has focus (e.g. after
    // typing a velocity), but never hijack Space/Escape/Ctrl+A there.
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) (doc.redo(), roll.draw());
      else (doc.undo(), roll.draw());
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      doc.redo();
      roll.draw();
    }
    return;
  }
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) (doc.redo(), roll.draw());
    else (doc.undo(), roll.draw());
  } else if (mod && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    doc.redo();
    roll.draw();
  } else if (mod && e.key.toLowerCase() === 'a') {
    e.preventDefault();
    doc.selectAll();
    roll.draw();
  } else if (e.key === 'Escape') {
    doc.clearSelection();
    roll.draw();
  } else if (e.key === ' ') {
    e.preventDefault();
    player.playing ? stop() : play();
  }
});
