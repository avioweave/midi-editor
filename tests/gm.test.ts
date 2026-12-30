import { describe, it, expect } from 'vitest';
import { gmProgramName, GM_PROGRAM_NAMES, GM_PERCUSSION_CHANNEL } from '../src/gm';

describe('General MIDI program table', () => {
  it('has exactly 128 program names', () => {
    expect(GM_PROGRAM_NAMES).toHaveLength(128);
  });

  it('names program 0 as Acoustic Grand Piano and 127 as Gunshot (GM1 spec order)', () => {
    expect(gmProgramName(0)).toBe('Acoustic Grand Piano');
    expect(gmProgramName(127)).toBe('Gunshot');
  });

  it('clamps out-of-range program numbers instead of returning undefined', () => {
    expect(gmProgramName(-5)).toBe(gmProgramName(0));
    expect(gmProgramName(500)).toBe(gmProgramName(127));
  });

  it('the percussion channel constant is channel 10 (0-indexed 9)', () => {
    expect(GM_PERCUSSION_CHANNEL).toBe(9);
  });
});
