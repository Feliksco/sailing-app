import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, readSettings } from '../src/app/store';

describe('saved settings', () => {
  it('starts with the dark look', () => {
    expect(readSettings({}).look).toBe('dark');
    expect(readSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps night colours for someone who had the old night switch on', () => {
    const settings = readSettings({ night: true, boatLengthFt: 40 });
    expect(settings.look).toBe('night');
    expect(settings.boatLengthFt).toBe(40);
    expect('night' in settings).toBe(false);
  });

  it('uses the dark look when the old night switch was off', () => {
    expect(readSettings({ night: false }).look).toBe('dark');
  });

  it('lets a chosen look win over the old switch', () => {
    expect(readSettings({ night: true, look: 'light' }).look).toBe('light');
  });

  it('falls back to dark for a look it does not know', () => {
    expect(readSettings({ look: 'purple' as never }).look).toBe('dark');
  });

  it('keeps everything else that was saved', () => {
    const sensor = { id: 'AA:BB', name: 'DST810' };
    const settings = readSettings({ sensor, seamarks: false, baseLayer: 'satellite' });
    expect(settings.sensor).toEqual(sensor);
    expect(settings.seamarks).toBe(false);
    expect(settings.baseLayer).toBe('satellite');
  });
});
