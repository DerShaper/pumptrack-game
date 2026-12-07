import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTrackFile } from './format';
import { Track } from './track';

const file = parseTrackFile(JSON.parse(readFileSync(new URL('../../public/tracks/absberg-pumptrack.track.json', import.meta.url), 'utf8')));
const track = new Track(file);

describe('Absberg-Pumptrack', () => {
  it('ist ein Rundkurs von gut 76 m', () => {
    expect(track.closed).toBe(true);
    expect(track.length).toBeGreaterThan(70);
    expect(track.length).toBeLessThan(85);
  });

  it('läuft über die Naht stetig weiter', () => {
    const a = track.at(track.length - 0.01), b = track.at(0.01);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.05);
    expect(Math.abs(a.z - b.z)).toBeLessThan(0.02);
    expect(Math.abs(Math.atan2(Math.sin(a.heading - b.heading), Math.cos(a.heading - b.heading)))).toBeLessThan(0.05);
  });

  it('dreht sich über eine Runde genau einmal', () => {
    let turn = 0;
    for (let s = 0; s < track.length; s += 0.05) turn += track.at(s).kappaH * 0.05;
    expect(Math.abs(Math.abs(turn) - 2 * Math.PI)).toBeLessThan(0.3);
  });

  it('hat Anlieger mit etwa 4 m Radius und deutlicher Querneigung', () => {
    let maxK = 0, maxBank = 0;
    for (let s = 0; s < track.length; s += 0.05) {
      const p = track.at(s);
      maxK = Math.max(maxK, Math.abs(p.kappaH));
      maxBank = Math.max(maxBank, Math.abs(p.bank));
    }
    expect(1 / maxK).toBeGreaterThan(3);
    expect(1 / maxK).toBeLessThan(5);
    expect(maxBank).toBeGreaterThan(20 * Math.PI / 180);
  });

  it('hat Roller mit Kuppen und Senken, aber ohne Ausreißer in der Krümmung', () => {
    let lo = 0, hi = 0;
    for (let s = 0; s < track.length; s += 0.01) {
      const k = track.at(s).kappaV;
      lo = Math.min(lo, k);
      hi = Math.max(hi, k);
    }
    // Kuppen und Senken der Roller: Radien im Bereich von etwa 0,5 bis 10 m
    expect(lo).toBeLessThan(-0.1);
    expect(hi).toBeGreaterThan(0.1);
    expect(Math.max(-lo, hi)).toBeLessThan(5);
  });
});

describe('Querprofil', () => {
  it('ist im Anlieger gewölbt: innen flach, nach außen steiler', () => {
    expect(track.hasCross).toBe(true);
    // Station mit der stärksten Querneigung suchen
    let best = 0, bs = 0;
    for (let s = 0; s < track.length; s += 0.1) { const b = Math.abs(track.at(s).bank); if (b > best) { best = b; bs = s; } }
    const out = Math.sign(track.at(bs).bank), w = track.width / 2;
    const z = (d: number) => track.surfaceZ(bs, out * d);
    const inner = (z(-w / 2) - z(-w)) / (w / 2), outer = (z(w) - z(w / 2)) / (w / 2);
    expect(outer).toBeGreaterThan(inner * 1.5);
    expect(z(w)).toBeGreaterThan(z(-w) + 0.5);
  });

  it('passt in der Mitte zur Mittellinie', () => {
    for (let s = 0; s < track.length; s += 1.7) expect(Math.abs(track.surfaceZ(s, 0) - track.at(s).z)).toBeLessThan(0.05);
  });
});
