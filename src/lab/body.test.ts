import { expect, it } from 'vitest';
import { LabRider, type Sticks } from './body';
import { DEFAULT_BIKE } from '../physics/bikes';

const z: Sticks = { lx: 0, ly: 0, rx: 0, ry: 0 };
function run(seq: [Partial<Sticks>, number][], useBike: boolean) {
  const r = new LabRider(DEFAULT_BIKE); r.scheme = 4; r.useBike = useBike;
  for (let q = 0; q < 120; q++) r.step(z, 1 / 60);
  const h0 = [...r.hip];
  for (const [s, d] of seq) for (let q = 0; q < d * 60; q++) r.step({ ...z, ...s }, 1 / 60);
  for (let q = 0; q < 240; q++) r.step(z, 1 / 60);
  return { r, err: Math.hypot(r.hip[0] - h0[0], r.hip[1] - h0[1]) };
}

it('Labor V4: nach "vor" und Hocke hängt er nicht am Vorbau fest (Janniks Bild 17.33)', () => {
  const { err } = run([[{ ry: 1 }, 0.45], [{ ly: -1, ry: -1, lt: 1 }, 0.22], [{}, 0.69], [{ ry: -1 }, 0.49]], true);
  expect(err).toBeLessThan(0.02);
});

it('Labor V4 Rad-Physik: Rad bleibt nach Loslassen nicht gekippt stehen', () => {
  const { r, err } = run([[{}, 0.42], [{ ly: -1, ry: 1 }, 0.29], [{ ly: -1, ry: -1 }, 0.23], [{ ly: -1, ry: -1, lt: 1 }, 0.28]], true);
  expect(Math.abs(r.bk.th)).toBeLessThan(0.01);
  expect(err).toBeLessThan(0.02);
});

it('Labor V4 Rad-Physik: Babyhop – RT schnell aus der Hocke hebt ab, langsam nicht', () => {
  const hop = (ramp: number) => {
    const r = new LabRider(DEFAULT_BIKE); r.scheme = 4; r.useBike = true;
    for (let q = 0; q < 120; q++) r.step(z, 1 / 60);
    for (let q = 0; q < 60; q++) r.step({ ...z, lt: 1 }, 1 / 60);
    let mx = 0;
    for (let q = 0; q < 90; q++) { r.step({ ...z, rt: ramp ? Math.min(1, (q + 1) / 60 / ramp) : 1 }, 1 / 60); mx = Math.max(mx, r.bk.air); }
    return mx;
  };
  expect(hop(0)).toBeGreaterThan(0.05);
  expect(hop(0)).toBeLessThan(0.25);
  expect(hop(0.5)).toBe(0);
});

it('Labor V4: Hop nur mit Triggern – Schwerpunkt bleibt über dem Tretlager', async () => {
  const { comOf, RIDER_MASS } = await import('./body');
  const B = DEFAULT_BIKE, r = new LabRider(B); r.scheme = 4; r.useBike = true;
  for (let q = 0; q < 120; q++) r.step(z, 1 / 60);
  for (let q = 0; q < 60; q++) r.step({ ...z, lt: 1 }, 1 / 60);
  let mx = 0;
  for (let q = 0; q < 90; q++) { r.step({ ...z, rt: 1 }, 1 / 60); mx = Math.max(mx, Math.abs(comOf(r.body(), B, RIDER_MASS).all[0] - B.bb[0])); }
  expect(mx).toBeLessThan(0.03);
});
