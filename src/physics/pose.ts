/**
 * Haltung des Fahrers relativ zu seinem Schwerpunkt (x nach vorn, z über dem Boden unter dem Rad), gemeinsam für
 * Physik und Bild. Tief = Attack-Position (Hüfte weit hinten, Oberkörper flach), gestreckt = Beine ganz gerade, Hintern hoch.
 * Liegt das Gewicht hinten (Rad vor dem Körper), kommt die Hüfte näher an den Schwerpunkt und der Oberkörper
 * richtet sich auf, die Arme sind dann gestreckt (so wie im Manual).
 */
import type { BikeGeo } from './bikes';
export interface PoseParams { wheelbase: number; comLow: number; comHigh: number; rearShare: number; bike: BikeGeo }

export const LEG = 0.46; // Ober- und Unterschenkel
export const ARM = 0.35; // Ober- und Unterarm
export const TORSO = 0.52;
/** Oberkörperneigung zurückgelehnt mit gestreckten Armen (fast senkrecht) */
const UPRIGHT = (80 * Math.PI) / 180;
/** bis zu diesem Lastanteil hinten sitzt der zurückgelehnte Fahrer knapp über dem Sattel (Hüfte fest zum Rad) */
const SIT_SHARE = 0.8;
const HIP_Y = 0.1, FOOT_Y = 0.13, SHOULDER_Y = 0.19, HAND_Y = 0.3;
/** größte Reichweite in der Seitenansicht (seitlicher Versatz Hüfte/Fuß bzw. Schulter/Hand abgezogen) */
export const LEG_REACH = Math.sqrt((2 * LEG) ** 2 - (FOOT_Y - HIP_Y) ** 2);
export const LEG_MIN = 0.4;
/** näher als so kommt der Lenker nicht an die Schulter: Brust und gebeugte Arme sind im Weg */
export const ARM_MIN = 0.35;
export const ARM_REACH = Math.sqrt((2 * ARM) ** 2 - (HAND_Y - SHOULDER_Y) ** 2);

export interface Pose { u: number; back: number; hip: [number, number]; tilt: number; shoulder: [number, number]; head: [number, number] }

/**
 * Haltung bei Höhe h (Fahrer-Schwerpunkt) und Lastanteil hinten r; tiltU: Haltung für die Oberkörperneigung (sonst aus h).
 * arms: Griff (relativ zum Schwerpunkt) und wie weit die Arme gestreckt sein sollen (0 = locker, 1 = ganz gestreckt):
 * dazu richtet sich der Oberkörper auf oder neigt sich vor (0° bis 85°), reichen die Arme sonst nicht, ebenso.
 */
/** wie weit das Gewicht vor der Grundverteilung liegt: 0 = Grundhaltung oder dahinter, 1 = ganz vorn */
export function forwardLean(r: number, p: PoseParams): number {
  return Math.max(0, Math.min(1, (p.rearShare - r) / 0.35));
}

export function riderPose(h: number, r: number, p: PoseParams, tiltU?: number, arms?: { hand: [number, number]; reach: number; prefer?: number; headLimit?: boolean }): Pose {
  const u = Math.max(0, Math.min(1, (h - p.comLow) / (p.comHigh - p.comLow)));
  const back = Math.max(0, Math.min(1, (r - p.rearShare) / 0.4));
  const mix = (a: number, b: number, t = u) => a + (b - a) * t;
  // gestreckt: Beine ganz gerade (Hüfte hoch über den Pedalen), Oberkörper bleibt recht flach
  const hip: [number, number] = [mix(-0.22, -0.06) + 0.15 * back, h + mix(0.12, 0.066)];
  // vorgelehnt (Gewicht vorn): Schritt nah an Vorbau und Oberrohr, der Oberkörper richtet sich auf und die Brust kommt
  // über den Lenker statt dagegen (Ellbogen gehen nach außen)
  const fwd = forwardLean(r, p);
  let tilt = ((mix(18, 30, tiltU ?? u) + 15 * back + 42 * fwd) * Math.PI) / 180;
  if (arms) {
    // Kopf höchstens knapp über dem Lenker, nicht davor (kurzes Rad: sonst hinge er mit flachem Oberkörper über der Front)
    const reachX = (arms.hand[0] + 0.02 - 0.04 - hip[0]) / (TORSO + 0.16);
    if (arms.headLimit && reachX + 0.25 * fwd < Math.cos(tilt)) tilt = Math.acos(Math.max(-1, Math.min(1, reachX)));
    // zurückgelehnt mit gestreckten Armen (Stick zurück): Oberkörper fast senkrecht, Hintern knapp über dem Sattel,
    // die Hüfte so weit hinten, dass die Arme dabei gerade gestreckt den Lenker erreichen. Mit (fast) gestreckten
    // Beinen bleibt die Hüfte oben (sonst stünde er nicht mehr gestreckt).
    const up = Math.max(0, Math.min(1, arms.reach));
    if (up > 0) {
      const tUp = tilt + up * (UPRIGHT - tilt), w = up * Math.max(0, Math.min(1, (0.75 - u) / 0.2));
      if (w > 0) {
        // weiter hinten als die Sitzhaltung (Manual, nur bei schnellem Zurückreißen) geht der Körper mit dem Gewicht
        // weiter zurück: Hüfte dann fest zum Schwerpunkt statt zum Rad (sonst änderte das Zurücklehnen nichts am Kippen)
        const handX = arms.hand[0] - Math.max(0, r - SIT_SHARE) * p.wheelbase;
        const hz = Math.min(hip[1], p.bike.saddle.z + 0.1), dz = arms.hand[1] - (hz + TORSO * Math.sin(tUp)), dd = 0.99 * ARM_REACH;
        if (Math.abs(dz) < dd) {
          const hx = handX - Math.sqrt(dd * dd - dz * dz) - TORSO * Math.cos(tUp);
          hip[0] += w * (hx - hip[0]); hip[1] += w * (hz - hip[1]);
        }
      }
      tilt = tUp;
    }
    const natural = tilt;
    const d = (t: number) => Math.hypot(hip[0] + TORSO * Math.cos(t) - arms.hand[0], hip[1] + TORSO * Math.sin(t) - arms.hand[1]);
    const d0 = d(tilt), want = d0 >= ARM_REACH ? ARM_REACH : d0 + (ARM_REACH - d0) * Math.max(0, Math.min(1, arms.reach));
    if (Math.abs(d0 - want) > 1e-4) {
      // Neigung suchen, bei der die Arme so lang sind (nächstgelegene Lösung zur natürlichen Neigung)
      // prefer: Neigung im letzten Bild (Bild): in deren Nähe suchen, damit der Oberkörper nicht zwischen zwei Lösungen springt
      const ref = arms.prefer ?? tilt, span = arms.prefer === undefined ? Math.PI : 0.3;
      const cost = (t: number) => Math.abs(d(t) - want) + 0.02 * Math.abs(t - ref);
      let best = ref, bestErr = cost(ref);
      for (let k = 0; k <= 34; k++) {
        const t = (k * 2.5 * Math.PI) / 180;
        if (Math.abs(t - ref) > span) continue;
        const err = cost(t);
        if (err < bestErr) { bestErr = err; best = t; }
      }
      // fein nachsuchen (sonst springt der Oberkörper zwischen den 2,5°-Stufen hin und her)
      let a = best - 0.044, b = best + 0.044;
      for (let k = 0; k < 30; k++) {
        const m1 = a + (b - a) / 3, m2 = b - (b - a) / 3;
        if (cost(m1) < cost(m2)) b = m2; else a = m1;
      }
      // nicht flacher als 15° unter der natürlichen Neigung (reicht es nicht, rückt im Bild der Körper nach)
      tilt = Math.max(Math.max(0, natural - 0.26), Math.min((85 * Math.PI) / 180, (a + b) / 2));
    }
  }
  const c = Math.cos(tilt), s = Math.sin(tilt);
  const shoulder: [number, number] = [hip[0] + TORSO * c, hip[1] + TORSO * s];
  const head: [number, number] = [shoulder[0] + 0.16 * c + 0.04, shoulder[1] + 0.16 * s + 0.11];
  return { u, back, hip, tilt, shoulder, head };
}

/**
 * Griffe und Pedale relativ zum Schwerpunkt, das Rad um phi gegen den Körper geneigt (Steigung unter den Reifen);
 * aboutRear: um den Hinterrad-Aufstand gedreht (Manual: Vorderrad hoch), sonst um den Schwerpunkt
 */
export function bikeGrips(r: number, phi: number, bike: BikeGeo, aboutRear = false) {
  const c = Math.cos(phi), s = Math.sin(phi), off = (r - 0.5) * bike.wheelbase, [gx, gz] = bike.grip, [bx, bz] = bike.bb, k = bike.crankX;
  const px = aboutRear ? -(1 - r) * bike.wheelbase : 0;
  const rot = (x: number, z: number): [number, number] => [px + (x - px) * c - z * s, (x - px) * s + z * c];
  return { hand: rot(off + gx, gz), feet: [rot(off + bx + k, bz + 0.01), rot(off + bx - k, bz + 0.01)] };
}

/** wie weit Arme bzw. Beine über ihre Länge gestreckt wären (m, ≤ 0 = geht) */
export function limbExcess(h: number, r: number, phi: number, p: PoseParams, aboutRear = false, withArmShort = false): { arm: number; leg: number; legShort: number; armShort: number } {
  const g = bikeGrips(r, phi, p.bike, aboutRear), ps = riderPose(h, r, p, undefined, { hand: g.hand, reach: 0 });
  const d = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // legShort > 0: Pedale näher an der Hüfte, als die Beine sich falten lassen (ganz tiefe Hocke ca. 0,4 m)
  // armShort mit der Haltung wie im Bild (Kopf nicht vor dem Lenker), sonst ginge der Lenker sichtbar durch die Brust
  return { arm: d(ps.shoulder, g.hand) - ARM_REACH, leg: Math.max(...g.feet.map(f => d(ps.hip, f))) - LEG_REACH, legShort: LEG_MIN - Math.min(...g.feet.map(f => d(ps.hip, f))), armShort: withArmShort ? ARM_MIN - d(riderPose(h, r, p, undefined, { hand: g.hand, reach: 0, headLimit: true }).shoulder, g.hand) : -1 };
}

/**
 * Anteile der Körpermasse (nach üblichen Tabellen, gerundet): Kopf, Rumpf, Oberarme, Unterarme mit Händen,
 * Oberschenkel, Unterschenkel mit Füßen. Arme hängen am Lenker, Beine stehen auf den Pedalen: lehnt er sich
 * zurück, wandern nur Rumpf und Kopf ganz mit, Arme und Beine nur zum Teil.
 */
const SEG = { head: 0.08, torso: 0.47, upperArm: 0.03, foreArm: 0.025, thigh: 0.1, shank: 0.06 };

/**
 * Schwerpunkt von Fahrer (aus den einzelnen Körperteilen) und Rad zusammen, in Rad-Koordinaten:
 * x vor dem Hinterrad-Aufstandspunkt, z über dem Boden. r = Lastanteil hinten (Lage des Fahrer-Bezugspunkts).
 */
export function systemCom(h: number, r: number, p: PoseParams & { riderMass: number; bikeMass: number }, reach = 0): [number, number] {
  const [rx, rz] = riderCom(h, r, p, reach), mr = p.riderMass, mb = p.bikeMass;
  // Rad: Schwerpunkt etwa in der Mitte, Höhe je nach Rad
  return [(mr * rx + mb * (p.wheelbase / 2)) / (mr + mb), (mr * rz + mb * p.bike.comZ) / (mr + mb)];
}

/** Schwerpunkt nur des Fahrers (aus den Körperteilen), x ab dem Hinterrad-Aufstand, z über dem Boden */
export function riderCom(h: number, r: number, p: PoseParams, reach = 0): [number, number] {
  const g = bikeGrips(r, 0, p.bike), ps = riderPose(h, r, p, undefined, { hand: g.hand, reach, headLimit: true }), xc = (1 - r) * p.wheelbase;
  const lerp = (a: [number, number], b: [number, number], t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const foot: [number, number] = [(g.feet[0][0] + g.feet[1][0]) / 2, g.feet[0][1]];
  const parts: [number, [number, number]][] = [
    [SEG.head, ps.head],
    [SEG.torso, lerp(ps.hip, ps.shoulder, 0.45)],
    [2 * SEG.upperArm, lerp(ps.shoulder, g.hand, 0.25)],
    [2 * SEG.foreArm, lerp(ps.shoulder, g.hand, 0.75)],
    [2 * SEG.thigh, lerp(ps.hip, foot, 0.3)],
    [2 * SEG.shank, lerp(ps.hip, foot, 0.8)],
  ];
  let m = 0, x = 0, z = 0;
  for (const [f, q] of parts) { m += f; x += f * q[0]; z += f * q[1]; }
  return [xc + x / m, z / m];
}
