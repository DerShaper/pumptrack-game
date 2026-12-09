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
