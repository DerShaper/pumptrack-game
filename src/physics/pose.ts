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
/** Rücklage: Oberkörper so aufrecht wie die Arme erlauben, höchstens so (fast senkrecht), mindestens so flach */
const UPRIGHT = (80 * Math.PI) / 180, TILT_MIN = (20 * Math.PI) / 180;
/** ab so viel Lastanteil über der Grundverteilung gilt die Rücklage-Haltung ganz */
const BACK_BLEND = 0.12;
/** Anteil der Körpermasse, der mit der Hüfte mitgeht (Hände und Füße bleiben an Lenker und Pedalen) */
const MOVE_SHARE = 0.85;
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

export function riderPose(h: number, r: number, p: PoseParams, tiltU?: number, arms?: { hand: [number, number]; reach: number; prefer?: number; headLimit?: boolean }, noBack = false): Pose {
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
    // (vorgelehnt darf der Kopf 0,25·fwd vor den Griff: dieselbe Grenze auch beim Aufrichten, sonst sprang der Oberkörper
    // beim langsamen Strecken mit Gewicht vorn auf einen Schlag um 15° hoch, Jannik)
    if (arms.headLimit && reachX + 0.25 * fwd < Math.cos(tilt)) tilt = Math.acos(Math.max(-1, Math.min(1, reachX + 0.25 * fwd)));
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
  // Rücklage geometrisch (Jannik): Hände am Lenker, Füße auf den Pedalen, der Oberkörper so aufrecht, wie die Arme
  // es erlauben. Die Hüfte steht so, dass der Schwerpunkt aller Körperteile genau am Bezugspunkt liegt (x = 0, z = h).
  // Damit gilt: Lastanteil hinten > 1 heißt wirklich Fahrer-Schwerpunkt hinter der Hinterachse, und wie weit er zurück
  // kann, ergibt sich nur aus Arm- und Beinlänge sowie dem Hintern über Sattel und Reifen.
  const w = noBack ? 0 : Math.max(0, Math.min(1, (r - p.rearShare) / BACK_BLEND));
  if (w > 0) {
    const g0 = bikeGrips(r, 0, p.bike).hand, same = !arms || (Math.abs(arms.hand[0] - g0[0]) < 1e-9 && Math.abs(arms.hand[1] - g0[1]) < 1e-9);
    const [gx, gz, gt] = same ? backPoseCached(h, r, p) : backPose(h, r, p, arms!.hand);
    const geo: [number, number] = [gx, gz];
    hip[0] += w * (geo[0] - hip[0]); hip[1] += w * (geo[1] - hip[1]);
    tilt += w * (gt - tilt);
  }
  const c = Math.cos(tilt), s = Math.sin(tilt);
  const shoulder: [number, number] = [hip[0] + TORSO * c, hip[1] + TORSO * s];
  const head: [number, number] = [shoulder[0] + 0.16 * c + 0.04, shoulder[1] + 0.16 * s + 0.11];
  return { u, back, hip, tilt, shoulder, head };
}

/**
 * Rücklage-Haltung: Hüfte (x, z relativ zum Schwerpunkt) und Oberkörperneigung, so dass der Schwerpunkt aller Körperteile
 * am Bezugspunkt liegt, die Hände am Lenker (hand) und die Füße auf den Pedalen sind
 */
function backPose(h: number, r: number, p: PoseParams, handIn?: [number, number]): [number, number, number] {
  const g = bikeGrips(r, 0, p.bike), hand = handIn ?? g.hand, foot: [number, number] = [(g.feet[0][0] + g.feet[1][0]) / 2, g.feet[0][1]];
  // Höhe: wie bisher (h ist nicht genau die Schwerpunkthöhe, sondern die Haltungshöhe): so hoch wie bei der Grundhaltung
  // mit dieser Höhe; waagerecht dagegen genau am Bezugspunkt (davon hängt ab, ob die Front abhebt)
  const f = riderPose(h, p.rearShare, p, undefined, { hand: bikeGrips(p.rearShare, 0, p.bike).hand, reach: 0 }, true);
  const g1 = bikeGrips(p.rearShare, 0, p.bike), tz = partsCom(f, g1.hand, [(g1.feet[0][0] + g1.feet[1][0]) / 2, g1.feet[0][1]])[1];
  // bei fester Neigung: Hüfte so verschieben, dass der Schwerpunkt am Bezugspunkt liegt (Rumpf und Kopf gehen ganz mit,
  // Arme und Beine nur zum Teil, weil Hände und Füße bleiben: darum mehrmals)
  const place = (t: number, start: [number, number]): [number, number] => {
    const q: [number, number] = [start[0], start[1]];
    for (let k = 0; k < 4; k++) {
      const com = partsCom({ hip: q, tilt: t }, hand, foot);
      q[0] += (0 - com[0]) / MOVE_SHARE; q[1] += (tz - com[1]) / MOVE_SHARE;
    }
    return q;
  };
  let geo: [number, number] = [-0.1, tz + 0.1], gt = UPRIGHT;
  for (let k = 0; k < 5; k++) { gt = backTilt(geo, hand); geo = place(gt, geo); }
  // tief (Hocke): aufrecht sänke die Hüfte in den Sattel, also bleibt der Oberkörper flacher und die Hüfte oben
  const floor = p.bike.saddle.z + 0.095; // Hintern liegt dann knapp auf dem Sattel
  if (geo[1] < floor) {
    let a = TILT_MIN, b = gt;
    if (place(a, geo)[1] < floor) { gt = a; geo = place(a, geo); }
    else {
      for (let k = 0; k < 12; k++) { const m = (a + b) / 2; if (place(m, geo)[1] >= floor) a = m; else b = m; }
      gt = a; geo = place(a, geo);
    }
  }
  return [geo[0], geo[1], gt];
}

/** backPose aus einer Tabelle (5 mm Raster, bilinear, für die Physik: wird je Schritt sehr oft gebraucht) */
const BACK_STEP = 0.005, backTables = new WeakMap<object, Map<number, [number, number, number]>>();
function backPoseCached(h: number, r: number, p: PoseParams): [number, number, number] {
  let t = backTables.get(p.bike);
  if (!t) { t = new Map(); backTables.set(p.bike, t); }
  const fh = h / BACK_STEP, fr = r / BACK_STEP, ih = Math.floor(fh), ir = Math.floor(fr), ah = fh - ih, ar = fr - ir;
  const at = (i: number, j: number) => {
    const key = i * 100000 + j;
    let v = t!.get(key);
    if (!v) { v = backPose(i * BACK_STEP, j * BACK_STEP, p); t!.set(key, v); }
    return v;
  };
  const a = at(ih, ir), b = at(ih + 1, ir), c = at(ih, ir + 1), d = at(ih + 1, ir + 1);
  const mixv = (k: number) => (a[k] * (1 - ah) + b[k] * ah) * (1 - ar) + (c[k] * (1 - ah) + d[k] * ah) * ar;
  return [mixv(0), mixv(1), mixv(2)];
}

/** aufrechteste Oberkörperneigung (bis UPRIGHT), bei der die Arme den Lenker noch erreichen; sonst TILT_MIN (zu weit) */
function backTilt(hip: [number, number], hand: [number, number]): number {
  // Schulter liegt auf dem Kreis um die Hüfte (Rumpflänge); erreichbar ist der Lenker, solange der Winkel zwischen Rumpf und
  // Richtung zum Lenker höchstens alpha ist (Kreisschnitt, geschlossen gerechnet, weil das in jedem Schritt oft gebraucht wird)
  const dx = hand[0] - hip[0], dz = hand[1] - hip[1], D = Math.hypot(dx, dz), phi = Math.atan2(dz, dx);
  if (D <= ARM_REACH - TORSO) return UPRIGHT;
  if (D >= ARM_REACH + TORSO) return Math.max(TILT_MIN, Math.min(UPRIGHT, phi));
  const alpha = Math.acos(Math.max(-1, Math.min(1, (TORSO * TORSO + D * D - ARM_REACH * ARM_REACH) / (2 * TORSO * D))));
  return Math.max(TILT_MIN, Math.min(UPRIGHT, phi + alpha));
}

/** Schwerpunkt des Fahrers aus den Körperteilen, im selben Koordinatensystem wie hip, hand und foot */
function partsCom(ps: { hip: [number, number]; tilt: number }, hand: [number, number], foot: [number, number]): [number, number] {
  const c = Math.cos(ps.tilt), s = Math.sin(ps.tilt);
  const shoulder: [number, number] = [ps.hip[0] + TORSO * c, ps.hip[1] + TORSO * s];
  const head: [number, number] = [shoulder[0] + 0.16 * c + 0.04, shoulder[1] + 0.16 * s + 0.11];
  const lerp = (a: [number, number], b: [number, number], t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const parts: [number, [number, number]][] = [
    [SEG.head, head],
    [SEG.torso, lerp(ps.hip, shoulder, 0.45)],
    [2 * SEG.upperArm, lerp(shoulder, hand, 0.25)],
    [2 * SEG.foreArm, lerp(shoulder, hand, 0.75)],
    [2 * SEG.thigh, lerp(ps.hip, foot, 0.3)],
    [2 * SEG.shank, lerp(ps.hip, foot, 0.8)],
  ];
  let m = 0, x = 0, z = 0;
  for (const [f, q] of parts) { m += f; x += f * q[0]; z += f * q[1]; }
  return [x / m, z / m];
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
  const foot: [number, number] = [(g.feet[0][0] + g.feet[1][0]) / 2, g.feet[0][1]];
  const [x, z] = partsCom(ps, g.hand, foot);
  return [xc + x, z];
}
