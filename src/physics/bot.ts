import type { Simulation, RiderInput } from './sim';

/**
 * Einfacher Pump-Bot: streckt sich, wo die Strecke kurz voraus eine Senke hat, und geht auf Kuppen tief.
 * lead = wie weit (in s) er vorausschaut, um die Trägheit der Beine auszugleichen. phase = -1 pumpt absichtlich falsch.
 */
export function pumpBot(opts: { lead?: number; gain?: number; phase?: 1 | -1 } = {}) {
  const lead = opts.lead ?? 0.03, gain = opts.gain ?? 5, phase = opts.phase ?? 1;
  return (sim: Simulation): RiderInput => {
    const st = sim.state, k = sim.ground.at(st.s + Math.max(0, st.v) * lead).kappaV;
    // nie ganz durchstrecken: wer beim Pumpen in den Anschlag schlägt, hüpft ungewollt ab
    return { height: Math.min(0.94, Math.max(0, 0.5 + phase * gain * k)) };
  };
}
