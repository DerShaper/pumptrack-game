import { expect, it } from 'vitest';
import { syntheticTrack } from '../track/synthetic';
import { Track } from '../track/track';
import { Simulation, NEUTRAL_HEIGHT } from './sim';
import { riderPose } from './pose';

// Beinsteuerung, neun Extremstellungen (linker Stick hoch/Mitte/runter × rechter Stick zurück/Mitte/vor)
const P = [[1, -1], [1, 0], [1, 1], [NEUTRAL_HEIGHT, -1], [NEUTRAL_HEIGHT, 0], [NEUTRAL_HEIGHT, 1], [0, -1], [0, 0], [0, 1]];
const NAME = ['oben links', 'oben Mitte', 'oben rechts', 'Mitte links', 'Mitte', 'Mitte rechts', 'unten links', 'unten Mitte', 'unten rechts'];

function standing() {
  const sim = new Simulation(new Track(syntheticTrack({ length: 400, z: () => 0 })), { speed: 0.001, s: 50 });
  for (let t = 0; t < 1; t += 0.002) sim.step(0.002, { height: NEUTRAL_HEIGHT, shift: 0, legs: true });
  return sim;
}
function move(sim: Simulation, a: number[], b: number[], ramp: number, hold: number) {
  let maxPitch = 0, jump = 0, prev: number[] | null = null;
  const wb = sim.params.wheelbase;
  for (let i = 0; i < (ramp + hold) / 0.002; i++) {
    const k = Math.min(1, (i * 0.002) / ramp);
    sim.step(0.002, { height: a[0] + (b[0] - a[0]) * k, shift: a[1] + (b[1] - a[1]) * k, legs: true });
    maxPitch = Math.max(maxPitch, sim.state.pitch);
    const ps = riderPose(sim.state.h, sim.bodyShare, sim.params), q = [ps.hip[0] + (1 - sim.bodyShare) * wb, ps.hip[1], ps.tilt];
    if (prev) jump = Math.max(jump, Math.hypot(q[0] - prev[0], q[1] - prev[1]), Math.abs(q[2] - prev[2]) * 0.5);
    prev = q;
  }
  return { h: sim.state.h, r: sim.bodyShare, maxPitch, jump };
}

it('zwischen allen Extremstellungen langsam hin und her: kommt überall gleich an, bleibt nicht hängen, Front bleibt unten, kein Ruck (Jannik)', () => {
  const ref = P.map(b => move(standing(), [NEUTRAL_HEIGHT, 0], b, 0.6, 2));
  const bad: string[] = [];
  for (let a = 0; a < 9; a++) for (let b = 0; b < 9; b++) {
    if (a === b) continue;
    const sim = standing();
    move(sim, [NEUTRAL_HEIGHT, 0], P[a], 0.6, 2);
    const x = move(sim, P[a], P[b], 1.5, 2);
    if (Math.abs(x.h - ref[b].h) > 0.02 || Math.abs(x.r - ref[b].r) > 0.02 || x.maxPitch > 0.02 || x.jump > 0.03)
      bad.push(`${NAME[a]} → ${NAME[b]}: ${x.h.toFixed(2)}/${x.r.toFixed(2)} statt ${ref[b].h.toFixed(2)}/${ref[b].r.toFixed(2)}, Front ${x.maxPitch.toFixed(3)}, Ruck ${(x.jump * 100).toFixed(1)} cm`);
  }
  expect(bad).toEqual([]);
}, 120000);

it('im Stand auf der Strecke zurücklehnen (0,4 s Stickweg): Rad bleibt auf beiden Rädern (Jannik, Video 11.59)', async () => {
  const { readFileSync } = await import('node:fs');
  const { parseTrackFile } = await import('../track/format');
  const abs = new Track(parseTrackFile(JSON.parse(readFileSync(new URL('../../public/tracks/absberg-pumptrack.track.json', import.meta.url), 'utf8'))));
  const bad: string[] = [];
  for (let s = 0; s < abs.length; s += 6) for (const hh of [1, NEUTRAL_HEIGHT, 0]) {
    const sim = new Simulation(abs, { speed: 0.001, s });
    for (let t = 0; t < 1.5; t += 0.002) sim.step(0.002, { height: hh, shift: 0, legs: true });
    let maxP = 0;
    for (let t = 0; t < 2.5; t += 0.002) { sim.step(0.002, { height: hh, shift: -Math.min(1, t / 0.4), legs: true }); maxP = Math.max(maxP, sim.state.pitch, sim.tumble ? 9 : 0); }
    if (maxP > 0.02) bad.push(`s ${s} Höhe ${hh}: Front ${maxP.toFixed(2)}`);
  }
  expect(bad).toEqual([]);
}, 120000);

it('im Stand schnell runter (+ zurück) und Sticks loslassen: Rad hebt nicht ab, Front bleibt unten (Jannik, Video 12.35)', async () => {
  const { readFileSync } = await import('node:fs');
  const { parseTrackFile } = await import('../track/format');
  const abs = new Track(parseTrackFile(JSON.parse(readFileSync(new URL('../../public/tracks/absberg-pumptrack.track.json', import.meta.url), 'utf8'))));
  const bad: string[] = [];
  for (const legs of [true, false]) for (const dur of [0.15, 0.3]) for (const sh of [-1, 0]) for (let s = 0; s < abs.length; s += 20) {
    const sim = new Simulation(abs, { speed: 0.001, s });
    for (let t = 0; t < 1.5; t += 0.002) sim.step(0.002, { height: NEUTRAL_HEIGHT, shift: 0, legs });
    let maxP = 0, air = 0;
    for (let t = 0; t < 2; t += 0.002) {
      const on = t < dur;
      sim.step(0.002, { height: on ? 0 : NEUTRAL_HEIGHT, shift: on ? sh : 0, legs });
      maxP = Math.max(maxP, sim.state.pitch, sim.tumble ? 9 : 0);
      if (sim.state.air) air += 0.002;
    }
    if (maxP > 0.03 || air > 0) bad.push(`${legs ? 'Beine' : 'Höhe'} ${dur} s zurück ${-sh} s ${s}: Front ${maxP.toFixed(2)}, Luft ${air.toFixed(2)} s`);
  }
  expect(bad).toEqual([]);
}, 120000);

it('im Stand hocken, vorlehnen, hochspringen, nochmal: kein Abheben/Aufsetzen-Flackern (Jannik, Video 12.47)', async () => {
  const { readFileSync } = await import('node:fs');
  const { parseTrackFile } = await import('../track/format');
  const abs = new Track(parseTrackFile(JSON.parse(readFileSync(new URL('../../public/tracks/absberg-pumptrack.track.json', import.meta.url), 'utf8'))));
  const seq = (t: number, R: number) => {
    let L = 0, sh = 0;
    if (t >= 0.67 && t < 2.0) L = -1;
    if (t >= 1.1 && t < 4.67) sh = R;
    if (t >= 2.0 && t < 3.2) L = 1;
    if (t >= 3.2 && t < 3.67) L = -1;
    if (t >= 3.67 && t < 4.67) L = 1;
    const n = NEUTRAL_HEIGHT;
    return { height: L > 0 ? n + (1 - n) * L : n + n * L, shift: sh, legs: true };
  };
  const bad: string[] = [];
  for (let s = 0; s < abs.length; s += 10) for (const R of [1, 0, -1]) {
    const sim = new Simulation(abs, { speed: 0.001, s });
    for (let t = 0; t < 1.5; t += 1 / 60) sim.advance(1 / 60, { height: NEUTRAL_HEIGHT, shift: 0, legs: true });
    let hops = 0, wasAir = false;
    for (let i = 0; i < 2160; i++) { sim.step(1 / 360, seq(i / 360, R)); const a = sim.state.air !== null; if (a && !wasAir) hops++; wasAir = a; }
    if (hops > 2 || sim.tumble) bad.push(`s ${s} rechts ${R}: ${hops} Absprünge${sim.tumble ? ', purzelt' : ''}`);
  }
  expect(bad).toEqual([]);
}, 120000);

it('zurücklehnen mit gehaltenem linken Stick: Beine strecken sich unterwegs nicht (Hüfte geht auf dem Beinkreis mit, Jannik)', () => {
  const bad: string[] = [];
  for (const H of [0, NEUTRAL_HEIGHT, 1]) for (const ramp of [0.05, 0.4]) {
    const sim = standing();
    for (let t = 0; t < 1; t += 1 / 60) sim.advance(1 / 60, { height: H, shift: 0, legs: true });
    const want = (sim as unknown as { legWant: number }).legWant, ext = (sim as unknown as { legExt(h: number, r: number): number });
    let over = 0;
    for (let t = 0; t < 1.2; t += 1 / 60) {
      sim.advance(1 / 60, { height: H, shift: -Math.min(1, t / ramp), legs: true });
      over = Math.max(over, ext.legExt(sim.state.h, sim.bodyShare) - want);
    }
    if (over > 0.02) bad.push(`Höhe ${H}, ${ramp} s: Beine ${(over * 100).toFixed(1)} cm länger als gewollt`);
  }
  expect(bad).toEqual([]);
});
