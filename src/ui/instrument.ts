// The Instruments tab: one row per track, each a General MIDI program
// picker with a name and number, plus a "try it" button that plays a short
// phrase on that program so a user can audition before committing a track
// to it. Loosely inspired by GameMaker: Sandbox Edition's InstrumentPanel
// (instrument.ts) having a dedicated tab for instrument assignment away
// from the note-editing workspace, and its preset-preview-on-pick pattern —
// but there is no instrument *shaping* here (no operators/envelopes/SBI
// bytes to edit), only picking one of the 128 fixed GM program numbers, so
// this panel is far smaller than its reference.
//
// Icons: each row shows a small preview image for the selected program,
// sourced from public/icons/{style}/ — an AI-generated "realistic" WebP
// set (default) or a flatter "cartoon" SVG set, both resized/optimized from
// the original AvioWeave MIDI icon drops. The style is a user preference
// persisted in localStorage; filenames are shared between the two sets
// (only the extension differs), keyed by GM program via ICON_BASENAMES.
import type { MidiDoc } from '../doc';
import { GM_PROGRAM_NAMES } from '../gm';
import { DRUM_ICON_BASENAME, ICON_BASENAMES } from '../icons';
import { Player } from '../playback';
import { clear, h } from './dom';

export type IconStyle = 'realistic' | 'cartoon';

const ICON_STYLE_KEY = 'avioweave-midi-editor.icon-style';

function loadIconStyle(): IconStyle {
  try {
    const v = localStorage.getItem(ICON_STYLE_KEY);
    return v === 'cartoon' ? 'cartoon' : 'realistic';
  } catch {
    return 'realistic';
  }
}

function saveIconStyle(style: IconStyle): void {
  try {
    localStorage.setItem(ICON_STYLE_KEY, style);
  } catch {
    // localStorage unavailable (e.g. private mode) — style just won't persist.
  }
}

function iconSrc(style: IconStyle, program: number | null): string {
  const base = program === null ? DRUM_ICON_BASENAME : ICON_BASENAMES[program];
  const ext = style === 'realistic' ? 'webp' : 'svg';
  return `icons/${style}/${base}.${ext}`;
}

export class InstrumentPanel {
  readonly el = h('div', { class: 'instruments' });
  private player = new Player();
  private iconStyle: IconStyle = loadIconStyle();

  constructor(private doc: MidiDoc) {
    doc.on((c) => c === 'song' && this.render());
    this.render();
  }

  render(): void {
    const doc = this.doc;
    const styleToggle = h(
      'label',
      { class: 'icon-style-toggle' },
      'Icon style: ',
      h(
        'select',
        {
          'aria-label': 'Instrument icon style',
          onchange: (e: Event) => {
            this.iconStyle = (e.target as HTMLSelectElement).value === 'cartoon' ? 'cartoon' : 'realistic';
            saveIconStyle(this.iconStyle);
            this.render();
          },
        },
        h('option', { value: 'realistic', selected: this.iconStyle === 'realistic' }, 'Realistic'),
        h('option', { value: 'cartoon', selected: this.iconStyle === 'cartoon' }, 'Cartoon'),
      ),
    );
    const rows = doc.song.tracks.map((track, i) => {
      const isDrumTrack = track.channel === 9; // MIDI channel 10 (zero-based 9) is the GM percussion channel.
      const icon = h('img', {
        class: 'inst-icon',
        width: '32',
        height: '32',
        alt: '',
        src: iconSrc(this.iconStyle, isDrumTrack ? null : track.program),
      }) as HTMLImageElement;
      const picker = h(
        'select',
        { 'aria-label': `Program for ${track.name}` },
        ...GM_PROGRAM_NAMES.map((name, p) => h('option', { value: String(p), selected: p === track.program }, `${p}: ${name}`)),
      ) as HTMLSelectElement;
      picker.addEventListener('change', () => {
        const program = Number(picker.value);
        doc.edit(() => doc.setProgram(i, program));
        icon.src = iconSrc(this.iconStyle, isDrumTrack ? null : program);
      });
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
      return h('div', { class: 'inst-row' }, icon, h('b', null, track.name), picker, tryIt);
    });
    clear(
      this.el,
      styleToggle,
      ...rows,
      h('p', { class: 'hint' }, 'General MIDI programs are a fixed 128-entry list defined by the GM spec, so there is nothing to design or shape here beyond picking one.'),
    );
  }
}
