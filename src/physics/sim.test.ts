import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTrackFile } from '../track/format';
import { syntheticTrack } from '../track/synthetic';
import { Track } from '../track/track';
import { pumpBot } from './bot';
import { limbExcess } from './pose';
import { Simulation, type RiderInput, NEUTRAL_HEIGHT } from './sim';

const noLoss = { crr: 0, cdA: 0 };
const still: RiderInput = { height: NEUTRAL_HEIGHT };
const kmh = (v: number) => v * 3.6;

/** gerade Wellenbahn: n Wellen mit Abstand lambda und Höhe amp, davor und danach flach */
function waves(n: number, lambda = 4, amp = 0.35) {
  const L = n * lambda;
  return new Track(syntheticTrack({ length: L + 20, z: s => (s > 10 && s < 10 + L ? amp * 0.5 * (1 - Math.cos((2 * Math.PI * (s - 10)) / lambda)) : 0) }));
}

function run(sim: Simulation, seconds: number, ctrl: (s: Simulation) => RiderInput = () => still) {
  const dt = 1 / sim.params.rate;
  for (let t = 0; t < seconds && !sim.state.over; t += dt) sim.step(dt, ctrl(sim));
  return sim.state;
}

describe('Energie', () => {
  it('bleibt ohne Reibung und ohne Pumpen erhalten (Fahrer starr)', () => {
    const sim = new Simulation(waves(5), { params: noLoss, speed: 5, s: 1 });
    const e0 = sim.energy();
    run(sim, 3);
    expect(sim.state.air).toBeNull();
    expect(Math.abs(sim.energy() - e0) / e0).toBeLessThan(0.01);
  });

  it('nimmt mit Reibung nur um die Reibungsarbeit ab', () => {
    const sim = new Simulation(waves(5), { speed: 5, s: 1 });
    const e0 = sim.energy();
    run(sim, 3);
    const w = sim.state.work, lost = w.rolling + w.air + w.landing + w.slide;
    expect(lost).toBeGreaterThan(0);
    expect(Math.abs(e0 + w.legs - lost - sim.energy()) / e0).toBeLessThan(0.02);
  });
});

describe('Pumpen', () => {
  const after = (phase: 1 | -1 | 0) => {
    const sim = new Simulation(waves(6), { speed: 5, s: 2, stopWhenSlow: true });
    run(sim, 30, phase === 0 ? () => still : pumpBot({ phase }));
    return sim;
  };

  it('bringt mit gutem Timing Tempo, mit schlechtem kostet es Tempo', () => {
    const good = after(1), none = after(0), bad = after(-1);
    expect(good.state.over).toBe('finish');
    expect(good.state.v).toBeGreaterThan(none.state.v + 0.5);
    // ohne Pumpen rollt man die Wellen nicht durch, mit falschem Timing erst recht nicht schneller
    expect(bad.state.over === 'stopped' || bad.state.v < none.state.v).toBe(true);
    expect(good.state.work.legs).toBeGreaterThan(0);
  });
});

describe('Abheben', () => {
  it('passiert bei hohem Tempo über einer spitzen Kuppe, mit Landeverlust', () => {
    const sim = new Simulation(waves(1, 3, 0.5), { speed: 9, s: 2 });
    let flew = false;
    const dt = 1 / sim.params.rate;
    for (let t = 0; t < 4 && !sim.state.over; t += dt) { sim.step(dt, still); flew ||= sim.state.air !== null; }
    expect(flew).toBe(true);
    expect(sim.state.air).toBeNull();
    expect(sim.state.work.landing).toBeGreaterThan(0);
  });

  it('passiert nicht bei gemütlichem Tempo', () => {
    const sim = new Simulation(waves(3), { speed: 3, s: 2 });
    let flew = false;
    const dt = 1 / sim.params.rate;
    for (let t = 0; t < 4 && !sim.state.over; t += dt) { sim.step(dt, still); flew ||= sim.state.air !== null; }
    expect(flew).toBe(false);
  });
});

describe('Kurven', () => {
  const curve = (bank: number) => new Track(syntheticTrack({ length: 40, z: () => 0, kappaH: s => (s > 10 && s < 30 ? -1 / 4 : 0), bank: s => (s > 10 && s < 30 ? bank : 0) }));
  const maxGrip = (bank: number, v: number) => {
    const sim = new Simulation(curve(bank), { params: noLoss, speed: v, s: 1 });
    let g = 0;
    const dt = 1 / sim.params.rate;
    for (let t = 0; t < 6 && !sim.state.over; t += dt) { sim.step(dt, still); if (sim.state.s > 13 && sim.state.s < 27) g = Math.max(g, sim.state.grip); }
    return g;
  };

  it('flache 4-m-Kurve rutscht bei 25 km/h weg, ein Anlieger hält', () => {
    expect(maxGrip(0, 25 / 3.6)).toBeGreaterThan(1);
    expect(maxGrip(Math.tan(40 * Math.PI / 180), 25 / 3.6)).toBeLessThan(0.5);
  });

  it('flache Kurve geht bei 15 km/h noch', () => {
    expect(maxGrip(0, 15 / 3.6)).toBeLessThan(1);
  });
});

describe('Absberg-Pumptrack', () => {
  const file = parseTrackFile(JSON.parse(readFileSync(new URL('../../public/tracks/absberg-pumptrack.track.json', import.meta.url), 'utf8')));
  const track = new Track(file);

  it('Sticks festhalten (auch beide ganz vorn) erzeugt keine Energie', () => {
    for (const inp of [{ height: 1, shift: 1 }, { height: 1, shift: 0 }, { height: 0.65, shift: 1 }, { height: 0, shift: -1 }]) {
      const sim = new Simulation(track, { speed: 5, s: 10 });
      const tot = () => { const w = sim.state.work; return sim.energy() - w.legs + w.rolling + w.air + w.landing + w.slide; };
      const t0 = tot();
      for (let i = 0; i < 5000 && !sim.tumble; i++) sim.step(0.002, inp);
      if (!sim.tumble) expect(tot() - t0).toBeLessThan(5);
    }
  });

  it('bleibt im Spiel nicht stehen, sondern pendelt in einer Senke aus', () => {
    const sim = new Simulation(track, { speed: 15 / 3.6 });
    let back = false;
    for (let t = 0; t < 120; t += 0.002) { sim.step(0.002, still); back ||= sim.state.v < -0.3; }
    expect(sim.state.over).toBeNull();
    expect(back).toBe(true);
    expect(Math.abs(sim.state.v)).toBeLessThan(3);
  }, 20000);

  it('rollt ohne Pumpen aus', () => {
    const sim = new Simulation(track, { speed: 15 / 3.6, stopWhenSlow: true });
    run(sim, 120);
    expect(sim.state.over).toBe('stopped');
    expect(sim.state.lap).toBeLessThan(2);
  });

  // der Pump-Bot schafft mit der flacheren Hocke (Hintern über dem Sattel) keine Runde mehr
  it('läuft mit gutem Pumpen Runde um Runde ohne zu treten', () => {
    const sim = new Simulation(track, { speed: 15 / 3.6 });
    run(sim, 120, pumpBot());
    const st = sim.state;
    console.log(`Bot: ${st.lap} Runden, Rundenzeiten ${st.laps.map(t => t.toFixed(1)).join(' / ')} s, jetzt ${kmh(st.v).toFixed(1)} km/h, Beinarbeit ${(st.work.legs / 1000).toFixed(1)} kJ`);
    expect(st.over).toBeNull();
    expect(st.lap).toBeGreaterThan(5);
    expect(kmh(st.v)).toBeGreaterThan(12);
    expect(kmh(st.v)).toBeLessThan(45);
  }, 20000);
});


describe('Schweinehopp', () => {
  const flat = new Track(syntheticTrack({ length: 200, z: () => 0 }));
  // from: Ausgangshöhe; dip: so lange vorher kurz in die Hocke (Ausholen); ramp: wie schnell der Stick nach oben geht
  const hop = (ramp: number, tuck: boolean, from = 0, dip = 0) => {
    const sim = new Simulation(flat, { speed: 6, s: 10 });
    for (let t = 0; t < 1; t += 0.002) sim.step(0.002, { height: from });
    let top = 0, ta = -1;
    for (let t = 0; t < 2.5; t += 0.002) {
      if (sim.state.air && ta < 0) ta = t;
      sim.step(0.002, { height: t < dip ? 0 : tuck && ta >= 0 && t > ta + 0.05 ? 0 : Math.min(1, (t - dip) / ramp) });
      const st = sim.state;
      if (st.air) top = Math.max(top, st.air.z - (sim.params.riderMass / sim.mass) * st.h);
    }
    return top;
  };
  it('aus der Hocke hebt schnelles Aufstehen das Rad ab, Ausholen bringt mehr, mit Anziehen bis ca. 35 cm; aus der Grundhaltung kaum', () => {
    // seit der Hintern nicht unter den Sattel kann (Hocke weniger tief), deutlich kleiner als vorher (6 / 22 cm)
    expect(hop(0.002, false)).toBeGreaterThan(0.02);
    const deep = hop(0.002, true);
    expect(deep).toBeGreaterThan(0.1);
    // Ausholen aus dem Stand (kurz einsinken, sofort hoch) bringt mehr als die gehaltene Hocke, mit Anziehen ca. 30 cm
    const swing = hop(0.002, true, 1, 0.3);
    expect(swing).toBeGreaterThan(deep);
    expect(swing).toBeLessThan(0.5);
    // ohne Anziehen bringt Ausholen seit der flacheren Hocke kaum noch etwas (vorher +2 cm)
    expect(hop(0.002, false, 1, 0.3)).toBeGreaterThan(hop(0.002, false) - 0.005);
  });

  // Stick wie am Controller nur 60-mal je Sekunde abgefragt
  const play = (start: number, stick: (t: number) => number) => {
    const sim = new Simulation(flat, { speed: 6, s: 10 });
    for (let t = 0; t < 1; t += 0.002) sim.step(0.002, { height: start });
    let top = 0, low = -1;
    for (let i = 0; i < 150; i++) {
      sim.advance(1 / 60, { height: stick(i / 60) });
      const st = sim.state;
      if (st.air) top = Math.max(top, st.air.z - (sim.params.riderMass / sim.mass) * st.h);
      if (low < 0 && st.h < sim.params.comLow + 0.02) low = (i + 1) / 60;
    }
    return { top, low };
  };
  it('Ruck nach unten: zieht sich am Lenker in gut 0,2 s in die Hocke, ohne abzuheben', () => {
    const r = play(1, () => 0);
    expect(r.low).toBeLessThan(0.23);
    expect(r.top).toBe(0);
  });
  it('ganz nach hinten gelehnt nur Bunny Hop (Front zuerst), mit Vorlehnen beim Strecken flacher Hop', () => {
    const jump = (shift: (t: number) => number) => {
      const sim = new Simulation(flat, { speed: 6, s: 10 });
      for (let t = 0; t < 1; t += 0.002) sim.step(0.002, { height: 1, shift: -1 });
      let top = 0;
      for (let i = 0; i < 150; i++) {
        const t = i / 60;
        sim.advance(1 / 60, { height: t < 0.25 ? 0 : 1, shift: shift(t) });
        if (sim.state.air) top = Math.max(top, sim.state.air.z - (sim.params.riderMass / sim.mass) * sim.state.h);
      }
      return top;
    };
    // Seit der Po ganz hinten über dem Hinterrad sein darf (Jannik), reißt explosives Aufstehen aus voller Rücklage
    // die Front hoch: das ist dann ein Bunny Hop, kein flacher Hop. Höher als ein normaler Hop wird er nicht.
    expect(jump(() => -1)).toBeLessThan(0.15);
    expect(jump(t => (t < 0.1 ? -1 : 1))).toBeGreaterThan(0.02);
  });

  it('Hop und sofort wieder runter: hebt ab und zieht das Rad an', () => {
    const tuck = play(1, t => (t < 0.25 ? 0 : t < 0.35 ? 1 : 0)).top, stay = play(1, t => (t < 0.25 ? 0 : 1)).top;
    expect(tuck).toBeGreaterThan(0.07);
    expect(tuck).toBeGreaterThan(stay);
    expect(hop(1, false)).toBe(0);
    // halbschnell (ganzer Stickweg in 0,25 s) reicht nicht für einen Hop, auch nicht mit Ausholen
    expect(hop(0.25, false, 1, 0.3)).toBe(0);
    // aus der Grundhaltung (halbe Höhe) ohne Vorspannung nur ein paar Zentimeter
    expect(hop(0.002, false, 0.5)).toBeLessThan(0.05);
  });
});

describe('Kippen', () => {
  const flat = new Track(syntheticTrack({ length: 300, z: () => 0 }));
  const ride = (ctl: (sim: Simulation, t: number) => RiderInput, seconds = 3, pre = 0.5) => {
    const sim = new Simulation(flat, { speed: 6, s: 10 });
    for (let t = 0; t < 0.6; t += 0.002) sim.step(0.002, { height: pre, shift: 0 });
    let manual = 0, maxPitch = 0, minPitch = 0;
    for (let i = 0; i < seconds / 0.002; i++) {
      sim.step(0.002, ctl(sim, i * 0.002));
      if (!sim.state.air && sim.state.pitch > 0.05) manual += 0.002;
      maxPitch = Math.max(maxPitch, sim.state.pitch);
      minPitch = Math.min(minPitch, sim.state.pitch);
    }
    return { sim, manual, maxPitch, minPitch };
  };
  // seit der Hintern nicht unter den Sattel kann (Janniks Entscheidung 2026-12-08), kommt der Schwerpunkt nicht mehr
  // weit genug hinter die Hinterachse: kein Manual und kein Purzeln nach hinten mehr
  // seit das Reißen am Lenker raus ist (Jannik 2026-12-09) hebt Zurücklehnen allein die Front nicht mehr: kein Manual aus der Hocke
  it.skip('Manual nur mit Schwung: aus der Hocke schnell ganz zurück hebt das Vorderrad, langsam nicht; mit Balance hält er', () => {
    // langsam zurück setzen reicht nicht (Arme, Beine und Rad-Front wiegen den Körper auf)
    expect(ride((_, t) => ({ height: 0, shift: Math.max(-1, -t / 1.5) }), 3, 0).maxPitch).toBeLessThan(0.02);
    let thrown = false;
    const balance = ride((s, t) => {
      // Rad kippt allein (leicht): nicht voll reißen (Stick nur 85 % zurück), früh abfangen
      if (s.state.pitch > 0.05) thrown = true;
      return {
        height: 0,
        shift: !thrown && t < 1 ? -1 : Math.max(-1, Math.min(1, -0.3 - 2 * (0.3 - s.state.pitch) + 0.6 * s.state.pitchRate)),
      };
    }, 3, 0);
    expect(balance.manual).toBeGreaterThan(1.5);
    expect(balance.maxPitch).toBeLessThan(balance.sim.params.pitchMax);
  });
  it.skip('ganz hinten bleiben: Rad kippt ohne Hilfe weiter, Fahrer purzelt auf den Rücken, schleift und kommt mit Abstützen wieder hoch', () => {
    const r = ride(() => ({ height: 0, shift: -1 }), 2.5, 0);
    expect(r.sim.tumble).not.toBeNull();
    for (let i = 0; i < 500; i++) r.sim.step(0.002, { height: 0, shift: 0 });
    expect(r.sim.tumble).not.toBeNull(); // bleibt ohne Eingabe liegen
    expect(Math.abs(r.sim.tumble!.th)).toBeGreaterThan(1.5); // auf dem Rücken, nicht nur auf dem Hintern
    expect(r.sim.state.v).toBeLessThan(4); // schleift
    let up = false;
    for (let i = 0; i < 1500 && !up; i++) { r.sim.step(0.002, { height: 0, shift: 1 }); up = !r.sim.tumble; }
    expect(up).toBe(true);
  });
  it('beim Aufrichten nach dem Purzeln behält das Rad seinen Schwung (kein Stillstand)', () => {
    // auf dem Rücken liegend rollt das Hinterrad noch, dann mit beiden Sticks vorn aufrichten (Absberg, am Hang)
    const abs = new Track(parseTrackFile(JSON.parse(readFileSync(new URL('../../public/tracks/absberg-pumptrack.track.json', import.meta.url), 'utf8'))));
    const sim = new Simulation(abs, { speed: 5, s: 0 });
    for (let i = 0; i < 150; i++) sim.step(0.002, { height: 0.5, shift: 0 });
    sim.state.pitch = 0.5; sim.state.pitchRate = 6; (sim as unknown as { lockRel: number }).lockRel = 0; // starr mit Schwung
    for (let i = 0; i < 2000 && !(sim.tumble && Math.abs(sim.tumble.th) > 1.6); i++) sim.step(0.002, { height: 0, shift: 0 });
    for (let i = 0; i < 500; i++) sim.step(0.002, { height: 0, shift: 0 });
    expect(sim.tumble).not.toBeNull();
    let vBefore = NaN, up = false;
    for (let i = 0; i < 2000 && !up; i++) {
      vBefore = sim.state.v;
      sim.step(0.002, { height: 1, shift: 1 });
      up = !sim.tumble;
    }
    expect(up).toBe(true);
    expect(vBefore).toBeGreaterThan(0.3);
    for (let i = 0; i < 5; i++) sim.step(0.002, { height: 1, shift: 1 });
    expect(sim.state.v).toBeGreaterThan(vBefore - 0.1);
  });
  it('mit Schwung überschlägt er sich (rückwärts wie vorwärts)', () => {
    for (const w of [16, -14]) {
      const sim = new Simulation(flat, { speed: 6, s: 10 });
      for (let t = 0; t < 0.5; t += 0.002) sim.step(0.002, { height: 0.5, shift: 0 });
      // Rad und Fahrer drehen zusammen mit viel Schwung (wie nach einem Absprung, der Fahrer hält sich fest)
      sim.state.pitch = 0.3 * Math.sign(w); sim.state.pitchRate = w; (sim as unknown as { lockRel: number }).lockRel = 0;
      let over = false;
      for (let i = 0; i < 1000; i++) {
        sim.step(0.002, { height: 0.3, shift: 0 });
        if (sim.tumble && Math.abs(sim.tumble.th) > 2.9) over = true;
      }
      expect(over).toBe(true);
    }
  });
  it('Grundhaltung (Stick mittig) und ganz zurück: Arme sind gestreckt, kein Manual', () => {
    // auch mit Schwung höchstens kurz ein paar Grad (kurzes Dirtjump-Rad: bis ca. 6°), dann fällt das Vorderrad zurück
    for (const h of [NEUTRAL_HEIGHT, 1]) {
      const r = ride(() => ({ height: h, shift: -1 }), 3, h);
      expect(r.maxPitch).toBeLessThan(0.12);
      expect(r.sim.state.pitch).toBe(0);
    }
  });
  it('Rad und Fahrer sind ein System: beim Vorlehnen rollt das Rad zurück, der Körper weicht etwas nach vorn', () => {
    const sim = new Simulation(flat, { speed: 0, s: 50 });
    for (let t = 0; t < 0.5; t += 0.002) sim.step(0.002, { height: 0.65, shift: 0 });
    const wb = sim.params.wheelbase, body0 = sim.state.s, bike0 = sim.state.s - (1 - sim.bodyShare) * wb;
    const com0 = (sim.params.riderMass * body0 + sim.params.bikeMass * (bike0 + wb / 2)) / sim.mass;
    for (let t = 0; t < 1; t += 0.002) sim.step(0.002, { height: 0.65, shift: 1 });
    const body1 = sim.state.s, bike1 = sim.state.s - (1 - sim.bodyShare) * wb;
    const com1 = (sim.params.riderMass * body1 + sim.params.bikeMass * (bike1 + wb / 2)) / sim.mass;
    expect(bike1).toBeLessThan(bike0 - 0.2);
    expect(body1).toBeGreaterThan(body0 + 0.02);
    expect(Math.abs(com1 - com0)).toBeLessThan(0.01);
  });
  it('Vorlage in der Hocke: Brust und Kopf stoßen an den Lenker', () => {
    const sim = new Simulation(flat, { speed: 6, s: 10 });
    for (let t = 0; t < 0.8; t += 0.002) sim.step(0.002, { height: 0, shift: 0 });
    for (let t = 0; t < 0.8; t += 0.002) sim.step(0.002, { height: 0, shift: 1 });
    const low = sim.bodyShare;
    expect(low).toBeGreaterThan(0.15); // tief kommt er nicht ganz nach vorn (Jannik: Schritt bis nah an den Vorbau)
    for (let t = 0; t < 0.8; t += 0.002) sim.step(0.002, { height: 1, shift: 1 });
    expect(sim.bodyShare).toBeLessThan(sim.params.rearShare - 0.05); // gestreckt bleibt er vorn (ganz gerade Beine reichen nicht ganz so weit)
    for (let t = 0; t < 0.8; t += 0.002) sim.step(0.002, { height: 0, shift: 1 });
    // vorn oben in die Hocke: er bleibt nicht hängen, das Gewicht weicht so weit nach hinten aus, bis Brust und Kopf passen
    expect(sim.state.h).toBeLessThan(sim.params.comLow + 0.03);
    expect(sim.bodyShare).toBeLessThan(sim.params.rearShare - 0.2); // und bleibt dabei vorn
  });
  it('zurückgelehnt in der Hocke wieder aufstehen: streckt sich ganz, das Rad rollt dabei unter ihn', () => {
    const sim = new Simulation(flat, { speed: 6, s: 10 });
    for (let t = 0; t < 0.6; t += 0.002) sim.step(0.002, { height: 0, shift: 0 });
    for (let t = 0; t < 1.5; t += 0.002) sim.step(0.002, { height: 0, shift: Math.max(-1, -t / 1.2) });
    const back = sim.bodyShare;
    // langsam aufstehen (ruckartig mit Kraft hinten bleiben reißt dagegen die Front hoch: Bunny Hop)
    for (let t = 0; t < 1.5; t += 0.002) sim.step(0.002, { height: Math.min(1, t / 0.8), shift: -1 });
    expect(sim.state.h).toBeGreaterThan(sim.params.comHigh - 0.01);
    expect(sim.bodyShare).toBeLessThan(back);
  });
  it('Höhe ändert die Gewichtsverteilung nicht (linker Stick rein senkrecht)', () => {
    const sim = new Simulation(flat, { speed: 6, s: 10 });
    const shares: number[] = [];
    for (const height of [0, 1, NEUTRAL_HEIGHT]) {
      for (let t = 0; t < 0.6; t += 0.002) sim.step(0.002, { height, shift: 0 });
      shares.push(sim.bodyShare);
    }
    expect(Math.max(...shares) - Math.min(...shares)).toBeLessThan(1e-9);
  });
  it('vor, zurück zur Mitte, kleine Verlagerungen heben kein Rad', () => {
    const r1 = ride((_, t) => ({ height: 0.5, shift: t < 0.5 ? 1 : 0 }));
    expect(r1.maxPitch).toBeLessThan(0.02);
    expect(r1.minPitch).toBe(0);
    expect(ride((_, t) => ({ height: 0.5, shift: t < 0.5 ? -0.3 : 0.3 })).maxPitch).toBeLessThan(0.02);
  });
  it('Bunny Hop wie im Video: Hocke, 0,2 s zurück, 0,2 s explosiv hoch und hinten bleiben, dann Lenker vor und Knie an', () => {
    // Video (30 fps): ca. 0,43 s in der Luft, Hinterrad 25–35 cm hoch, Front dreht mit etwa 5 rad/s hoch
    const sim = new Simulation(flat, { speed: 5, s: 10 });
    for (let t = 0; t < 0.6; t += 1 / 60) sim.advance(1 / 60, { height: NEUTRAL_HEIGHT, shift: 0 });
    for (let t = 0; t < 0.3; t += 1 / 60) sim.advance(1 / 60, { height: 0, shift: 0 });
    let air = 0, rearMax = 0, maxPitch = 0;
    for (let i = 0; i < 90; i++) {
      const t = i / 60;
      sim.advance(1 / 60, t < 0.2 ? { height: 0, shift: -1 } : t < 0.4 ? { height: 1, shift: -1 } : { height: 0, shift: 1 });
      const st = sim.state;
      maxPitch = Math.max(maxPitch, st.pitch);
      if (st.air) {
        air += 1 / 60;
        const mid = st.air.z - (sim.params.riderMass / sim.mass) * st.h;
        rearMax = Math.max(rearMax, mid - (sim.params.wheelbase / 2) * Math.sin(st.pitch));
      }
    }
    expect(air).toBeGreaterThan(0.35);
    expect(rearMax).toBeGreaterThan(0.18);
    expect(maxPitch).toBeLessThan(1.0);
    expect(sim.tumble).toBeNull();
  });
  it('in der Senke stehend zurücklehnen: das Rad rollt in die neue Gleichgewichtslage, statt kleben zu bleiben', () => {
    const dip = new Track(syntheticTrack({ length: 60, z: s => -0.2 * Math.cos((2 * Math.PI * (s - 20)) / 4) }));
    const sim = new Simulation(dip, { speed: 0, s: 20 });
    for (let i = 0; i < 2000; i++) sim.step(0.002, { height: NEUTRAL_HEIGHT, shift: 0 });
    let vMax = 0;
    for (let i = 0; i < 3000; i++) { sim.step(0.002, { height: NEUTRAL_HEIGHT, shift: Math.max(-0.5, -i * 0.002 / 1.5) }); vMax = Math.max(vMax, sim.state.v); }
    expect(vMax).toBeGreaterThan(0.04);
  });
  it('beim nächsten Absprung startet der Fahrer aufrecht, nicht mit der Neigung vom letzten Flug', () => {
    const sim = new Simulation(flat, { speed: 4, s: 10 });
    for (let t = 0; t < 1; t += 0.002) sim.step(0.002, { height: NEUTRAL_HEIGHT });
    // erster Hopp mit Drehung in der Luft (Stick zurück): der Fahrer neigt sich mit
    let tiltAir = 0;
    for (let i = 0; i < 700; i++) {
      const t = i * 0.002;
      sim.step(0.002, { height: t < 0.25 ? 0 : t < 0.45 ? 1 : 0, shift: sim.state.air ? -1 : 0 });
      if (sim.state.air) tiltAir = Math.max(tiltAir, Math.abs(sim.riderTilt));
    }
    for (let t = 0; t < 1; t += 0.002) sim.step(0.002, { height: NEUTRAL_HEIGHT });
    expect(sim.state.air).toBeNull();
    // zweiter Hopp ohne Drehen: im ersten Moment in der Luft steht er so wie am Boden
    let first = NaN;
    for (let i = 0; i < 400 && Number.isNaN(first); i++) {
      const t = i * 0.002;
      sim.step(0.002, { height: t < 0.25 ? 0 : 1 });
      if (sim.state.air) first = sim.riderTilt;
    }
    expect(Math.abs(first)).toBeLessThan(0.02);
    expect(tiltAir).toBeGreaterThan(0); // der erste Flug hat ihn tatsächlich geneigt
  });
  it('Beinsteuerung: Stick gibt die Beinstreckung vor, die Höhe folgt aus Streckung und Lastverteilung', () => {
    const run = (height: number, shift: number) => {
      const sim = new Simulation(flat, { speed: 0, s: 30 });
      for (let t = 0; t < 2; t += 0.002) sim.step(0.002, { height, shift, legs: true });
      return { h: sim.state.h, leg: limbExcess(sim.state.h, sim.bodyShare, 0, sim.params).leg };
    };
    const mid = run(NEUTRAL_HEIGHT, 0), up = run(1, 0), upFwd = run(1, 1), upBack = run(1, -1);
    // Mitte = Grundhaltung wie bisher; ganz hoch = Beine ganz gerade, egal wie das Gewicht liegt
    expect(mid.h).toBeCloseTo(new Simulation(flat, { speed: 0 }).state.h, 2);
    for (const x of [up, upFwd, upBack]) expect(x.leg).toBeGreaterThan(-0.04);
    // mit gestreckten Beinen vor- oder zurückgelehnt steht er tiefer als ganz aufrecht über den Pedalen
    expect(upBack.h).toBeLessThanOrEqual(up.h + 1e-3);
  });
  it('in der Luft dreht Vorlehnen nach vorn', () => {
    const sim = new Simulation(flat, { speed: 6, s: 10 });
    for (let t = 0; t < 1; t += 0.002) sim.step(0.002, { height: 1 });
    let minPitch = 0;
    for (let i = 0; i < 600; i++) {
      const t = i * 0.002;
      sim.step(0.002, { height: t < 0.25 ? 0 : t < 0.45 ? 1 : 0, shift: sim.state.air ? 1 : 0 });
      if (sim.state.air) minPitch = Math.min(minPitch, sim.state.pitch);
    }
    expect(minPitch).toBeLessThan(-0.02);
  });
});
