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
  h('div', { class: 'toolbar' }, playBtn, loadBtn, saveBtn, fileInput, toolBar),
  panels.song,
  panels.instruments,
  panels.settings,
);

showTab(loadTab());
clear(document.body, root);
