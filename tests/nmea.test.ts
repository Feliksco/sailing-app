import { describe, expect, it } from 'vitest';
import { checksumOk, parseSentence, SentenceBuffer } from '../src/core/nmea';

// Captured from an Airmar DST810 over Bluetooth.
const DPT = '$SDDPT,18.18,0.00,140.00*50';
const VHW = '$VMVHW,,,,,-3.34,N,-6.19,K*5D';
const VLW = '$VMVLW,405.0,N,405.0,N,,,,*56';
const XDR = '$YXXDR,A,-1.7,D,PTCH,A,2.1,D,ROLL*75';

describe('nmea', () => {
  it('accepts the checksums of real sentences', () => {
    for (const s of [DPT, VHW, VLW, XDR]) expect(checksumOk(s), s).toBe(true);
  });

  it('rejects a sentence damaged in transit', () => {
    expect(checksumOk('$SDDPT,18.19,0.00,140.00*50')).toBe(false);
    expect(parseSentence('$SDDPT,18.19,0.00,140.00*50')).toBeNull();
  });

  it('reads depth', () => {
    expect(parseSentence(DPT)).toEqual({ depthM: 18.18, depthOffsetM: 0 });
    expect(parseSentence('$SDDBT,59.6,f,18.18,M,9.9,F')).toEqual({ depthM: 18.18 });
  });

  it('reads speed through the water, including astern flow', () => {
    expect(parseSentence(VHW)).toEqual({ stwKn: -3.34 });
    expect(parseSentence('$VWVHW,,T,,M,5.20,N,9.63,K')).toEqual({ stwKn: 5.2 });
  });

  it('reads pitch and roll', () => {
    expect(parseSentence(XDR)).toEqual({ pitchDeg: -1.7, heelDeg: 2.1 });
  });

  it('reads the log and water temperature', () => {
    expect(parseSentence(VLW)).toEqual({ logNm: 405 });
    expect(parseSentence('$YXMTW,19.4,C')).toEqual({ waterTempC: 19.4 });
    expect(parseSentence('$YXMTW,68.0,F')!.waterTempC).toBeCloseTo(20, 5);
  });

  it('ignores sentences it does not use and empty readings', () => {
    expect(parseSentence('$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,')).toBeNull();
    expect(parseSentence('$SDDPT,,,')).toBeNull();
    expect(parseSentence('hello')).toBeNull();
    expect(parseSentence('')).toBeNull();
  });

  it('reassembles sentences split across Bluetooth packets', () => {
    const buf = new SentenceBuffer();
    expect(buf.push('$SDDPT,18.')).toEqual([]);
    expect(buf.push('18,0.00,140.00*50\r\n$VMVHW,,,,,-3.3')).toEqual([DPT]);
    expect(buf.push('4,N,-6.19,K*5D\r\n')).toEqual([VHW]);
    expect(buf.push(`${VLW}\r\n${XDR}\r\n`)).toEqual([VLW, XDR]);
  });

  it('does not let junk without line endings pile up', () => {
    const buf = new SentenceBuffer();
    buf.push('x'.repeat(600));
    expect(buf.push(`\r\n${DPT}\r\n`)).toEqual([DPT]);
  });
});
