// The editor's tabs: Song (piano roll + tracks), Instruments (General MIDI
// program per track, in one place), Settings (tempo/time signature/length).
// Carried over from GameMaker: Sandbox Edition's tabs.ts (same 3-tab shape,
// remembered per browser, arrow-key stepping) because that tab split reads
// well for a music editor regardless of file format: one tab for the actual
// note-editing workspace, one for per-track instrument assignment, one for
// song-wide numbers. Written fresh (no shared code) since the tab set's
// *labels and meaning* differ ("Instruments" here is just a GM program per
// track, not a full FM-instrument-shaping workspace).
export type Tab = 'song' | 'instruments' | 'settings';

export const TABS: [Tab, string, string][] = [
  ['song', 'Song', 'Tracks and the piano roll'],
  ['instruments', 'Instruments', 'General MIDI program per track'],
  ['settings', 'Settings', 'Tempo, time signature, song length'],
];

const KEY = 'midi-editor-tab';

export function loadTab(): Tab {
  try {
    const t = localStorage.getItem(KEY);
    if (TABS.some(([k]) => k === t)) return t as Tab;
  } catch {
    /* private mode */
  }
  return 'song';
}

export function saveTab(t: Tab): void {
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* private mode */
  }
}
