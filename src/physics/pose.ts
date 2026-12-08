/**
 * Haltung des Fahrers relativ zu seinem Schwerpunkt (x nach vorn, z über dem Boden unter dem Rad), gemeinsam für
 * Physik und Bild. Tief = Attack-Position (Hüfte weit hinten, Oberkörper flach), gestreckt = aufrecht.
 * Liegt das Gewicht hinten (Rad vor dem Körper), kommt die Hüfte näher an den Schwerpunkt und der Oberkörper
 * richtet sich auf, die Arme sind dann gestreckt (so wie im Manual).
 */
export interface PoseParams { wheelbase: number; comLow: number; comHigh: number; rearShare: number }

export const LEG = 0.46; // Ober- und Unterschenkel
export const ARM = 0.35; // Ober- und Unterarm
export const TORSO = 0.52;
const HIP_Y = 0.1, FOOT_Y = 0.13, SHOULDER_Y = 0.19, HAND_Y = 0.3;
/** größte Reichweite in der Seitenansicht (seitlicher Versatz Hüfte/Fuß bzw. Schulter/Hand abgezogen) */
export const LEG_REACH = Math.sqrt((2 * LEG) ** 2 - (FOOT_Y - HIP_Y) ** 2);
export const ARM_REACH = Math.sqrt((2 * ARM) ** 2 - (HAND_Y - SHOULDER_Y) ** 2);

export interface Pose { u: number; back: number; hip: [number, number]; tilt: number; shoulder: [number, number]; head: [number, number] }

/** Haltung bei Höhe h (Fahrer-Schwerpunkt) und Lastanteil hinten r; tiltU: Haltung für die Oberkörperneigung (sonst aus h) */
export function riderPose(h: number, r: number, p: PoseParams, tiltU?: number): Pose {
  const u = Math.max(0, Math.min(1, (h - p.comLow) / (p.comHigh - p.comLow)));
  const back = Math.max(0, Math.min(1, (r - p.rearShare) / 0.4));
  const mix = (a: number, b: number, t = u) => a + (b - a) * t;
  const hip: [number, number] = [mix(-0.22, -0.06) + 0.15 * back, h + mix(0.12, -0.04)];
  const tilt = ((mix(18, 50, tiltU ?? u) + 15 * back) * Math.PI) / 180;
  const c = Math.cos(tilt), s = Math.sin(tilt);
  const shoulder: [number, number] = [hip[0] + TORSO * c, hip[1] + TORSO * s];
  const head: [number, number] = [shoulder[0] + 0.16 * c + 0.04, shoulder[1] + 0.16 * s + 0.11];
  return { u, back, hip, tilt, shoulder, head };
}

/** Griffe und Pedale relativ zum Schwerpunkt, das Rad um phi gegen den Körper geneigt (Steigung unter den Reifen) */
export function bikeGrips(r: number, phi: number, wb: number) {
  const c = Math.cos(phi), s = Math.sin(phi), off = (r - 0.5) * wb;
  const rot = (x: number, z: number): [number, number] => [x * c - z * s, x * s + z * c];
  return { hand: rot(off + wb / 2 - 0.2, 0.95), feet: [rot(off - 0.05 + 0.09, 0.33), rot(off - 0.05 - 0.09, 0.33)] };
}

/** wie weit Arme bzw. Beine über ihre Länge gestreckt wären (m, ≤ 0 = geht) */
export function limbExcess(h: number, r: number, phi: number, p: PoseParams): { arm: number; leg: number } {
  const ps = riderPose(h, r, p), g = bikeGrips(r, phi, p.wheelbase);
  const d = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  return { arm: d(ps.shoulder, g.hand) - ARM_REACH, leg: Math.max(...g.feet.map(f => d(ps.hip, f))) - LEG_REACH };
}
