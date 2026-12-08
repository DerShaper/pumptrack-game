import type { Simulation, RiderInput } from './sim';

/**
 * Einfacher Pump-Bot: streckt sich, wo die Strecke kurz voraus eine Senke hat, und geht auf Kuppen tief.
 * lead = wie weit (in s) er vorausschaut, um die Trägheit der Beine auszugleichen. phase = -1 pumpt absichtlich falsch.
 */
export function pumpBot(opts: { lead?: number; gain?: number; phase?: 1 | -1; maxRate?: number } = {}) {
  const lead = opts.lead ?? 0.03, gain = opts.gain ?? 5, phase = opts.phase ?? 1, maxRate = opts.maxRate ?? 5;
  // Stick nicht schneller als ein Mensch, der gleichmäßig pumpt (kein Ruck, der einen Hop oder ein Runterziehen auslöst)
  let last = NaN, lastT = 0;
  return (sim: Simulation): RiderInput => {
    const out = raw(sim), dt = sim.state.time - lastT;
    lastT = sim.state.time;
    if (Number.isNaN(last) || dt <= 0) return { height: (last = out) };
    last += Math.max(-maxRate * dt, Math.min(maxRate * dt, out - last));
    return { height: last };
  };
  function raw(sim: Simulation): number {
    const st = sim.state, k = sim.ground.at(st.s + Math.max(0, st.v) * lead).kappaV;
    // nie ganz durchstrecken: wer beim Pumpen in den Anschlag schlägt, hüpft ungewollt ab
    return Math.min(0.94, Math.max(0, 0.5 + phase * gain * k));
  }
}
