/**
 * Haltungs-Labor: Fahrer auf stehendem Rad, nur Geometrie. Koordinaten wie bikes.ts (x nach vorn ab Radmitte, z hoch).
 * Füße stehen auf den waagerechten Pedalen, Hände am Griff. Gesteuert werden Hüfte (Po) und Schulter (Kopf);
 * Knie, Ellbogen und Oberkörperneigung ergeben sich. Grenzen: Bein- und Armlänge, Rumpflänge, Sattel, Oberrohr,
 * Hinterreifen, Lenker vor der Brust.
 */
import type { BikeGeo, XZ } from '../physics/bikes';
import { ARM, ARM_MIN, ARM_REACH, LEG, LEG_MIN, LEG_REACH } from '../physics/pose';

export interface Sticks { lx: number; ly: number; rx: number; ry: number; lt?: number; rt?: number }

/**
 * Steuerung 1: links x = Po vor/zurück, y = Beine; rechts x = Kopf vor/zurück, y = Kopf hoch/runter.
 * Steuerung 2: LT = Hocke, RT = strecken; nur senkrechte Stickachsen: links = Po vor/zurück, rechts = Kopf vor/zurück,
 * Kopfhöhe ergibt sich aus geradem Rücken (Kopf vor = Oberkörper flacher und tiefer).
 * Steuerung 3: LT/RT wie 2; linker Stick senkrecht = Oberkörperneigung (hoch = flach, runter = aufrecht), rechter Stick senkrecht =
 * Gewicht vor/zurück: ganz vor/zurück = so weit, wie es bei dieser Neigung und Beinlänge geht, Mitte = Schwerpunkt über Tretlager.
 */
export type Scheme = 1 | 2 | 3 | 4;
/**
 * Version 4 = Version 3, Arme weiter beugbar (Jannik). Bisher: Abstand Schulter–Hand (mit seitlichem Versatz
 * 0,11 m) mindestens ARM_MIN → Ellbogen-Innenwinkel ~63°; jetzt 33°.
 */
const ARM_OFF = 0.11;
// Jannik: noch weiter, bis die Brust den Lenker berührt → Innenwinkel 20° (Ellbogen gehen dabei nach außen/hinten)
const ELBOW_V4 = (20 * Math.PI) / 180;
export const ARM_MIN_V4 = Math.sqrt(Math.max(0, (2 * ARM * Math.sin(ELBOW_V4 / 2)) ** 2 - ARM_OFF ** 2));
/** Version 3: Oberkörperneigung linker Stick unten … oben */
export const V3_TILT_LO = (-30 * Math.PI) / 180, V3_TILT_HI = (115 * Math.PI) / 180, V3_TILT_MID = (42 * Math.PI) / 180;

export const TORSO_MAX = 0.54;
export const RIDER_MASS = 75;
/** Rücken immer gerade (Jannik): Hüfte–Schulter fest */
export const TORSO_MIN = TORSO_MAX;
/** Hüfthöhe-Spielraum: Beinlänge Hocke */
const LEG_TUCK = LEG_MIN + 0.06;
const LEG_NEUTRAL = 0.8;
/** Hüfte (Schritt) bleibt so weit hinter der Steuerrohr-Oberkante (Vorbau) */
const CROTCH_STEM = 0.12;
/** Schultern höchstens so weit vor dem Griff */
const SHOULDER_AHEAD = 0.05;
/** Beine können quer zur Beinlinie höchstens so viel Kraft wie dieser Anteil der Druckkraft übertragen (Pedal-Pins, Fußgelenk: bis 45°) */
const LEG_SHEAR = 1.0;
// Körperspannung: Wunschtempo zum Ziel = min(KP·Abstand, √(2·Bremsvermögen·Abstand)) → kommt an, ohne zu überschwingen
export const TENSION = { kp: 14, k: 60, brake: 4, brakeTilt: 15 };
/** Version 4: Ellbogen gehen weit zur Seite (von oben bis ~80° vom Oberkörper), Schultern kommen weiter über das Vorderrad */
const SHOULDER_AHEAD_V4 = 0.25;
/** Oberkörperneigung gegen die Waagerechte: höchstens leicht nach hinten über senkrecht, mindestens waagerecht */
const TILT_LO = (-30 * Math.PI) / 180, TILT_HI = (115 * Math.PI) / 180;
/** Bewegungsgeschwindigkeit von Hüfte und Schulter (m/s) */
export const MOVE_SPEED = 2.2;

export interface Body {
  hip: XZ;
  shoulder: XZ;
  feet: [XZ, XZ];
  grip: XZ;
  knees: [XZ, XZ];
  elbow: XZ;
  head: XZ;
  legLen: [number, number];
  armLen: number;
  torsoLen: number;
  /** Neigung Oberkörper gegen Waagerechte (rad) */
  tilt: number;
  /** welche Grenzen gerade greifen */
  limits: Set<string>;
}

const sub = (a: XZ, b: XZ): XZ => [a[0] - b[0], a[1] - b[1]];
const len = (a: XZ) => Math.hypot(a[0], a[1]);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function feetOf(b: BikeGeo): [XZ, XZ] {
  return [[b.bb[0] - b.crankX, b.bb[1] + 0.01], [b.bb[0] + b.crankX, b.bb[1] + 0.01]];
}

/** Hüfthöhe, bei der das längere (meist hintere) Bein genau L lang ist */
function hipZFor(x: number, L: number, feet: [XZ, XZ]): number {
  let z = Infinity;
  for (const f of feet) {
    const dx = x - f[0];
    z = Math.min(z, f[1] + Math.sqrt(Math.max(0.01, L * L - dx * dx)));
  }
  return z;
}

export class LabRider {
  hip: XZ = [0, 0];
  shoulder: XZ = [0, 0];
  readonly feet: [XZ, XZ];
  readonly neutralHip: XZ;
  readonly neutralShoulder: XZ;
  limits = new Set<string>();
  /** true: Kopf-x fest am Rad (Po wandert allein); false: Kopf geht mit dem Po mit, rechter Stick versetzt dazu */
  headFixed = true;
  scheme: Scheme = 1;
  /** kürzester Abstand Schulter–Griff (Seitenansicht) */
  get armMin(): number { return this.scheme === 4 ? ARM_MIN_V4 : ARM_MIN; }
  /** Versionen 3 und 4 rechnen gleich */
  get shoulderAhead(): number { return this.scheme === 4 ? SHOULDER_AHEAD_V4 : SHOULDER_AHEAD; }
  get v3(): boolean { return this.scheme === 3 || this.scheme === 4; }

  constructor(readonly bike: BikeGeo) {
    this.feet = feetOf(bike);
    const hx = bike.bb[0] - 0.12;
    this.neutralHip = [hx, hipZFor(hx, LEG_NEUTRAL, this.feet)];
    const a = (42 * Math.PI) / 180;
    this.neutralShoulder = [this.neutralHip[0] + TORSO_MAX * Math.cos(a), this.neutralHip[1] + TORSO_MAX * Math.sin(a)];
    const [h0, s0] = this.neutralFor(LEG_NEUTRAL);
    this.hip = [...h0];
    this.shoulder = [...s0];
    this.solve();
  }

  private neutralCache = new Map<number, [XZ, XZ]>();
  /**
   * Grundhaltung (Sticks in der Mitte) bei Beinlänge L: Oberkörper 42°, ganzer Körper waagerecht so verschoben, dass
   * der Gesamtschwerpunkt (Fahrer + Rad) senkrecht über dem Tretlager liegt (Jannik).
   */
  neutralFor(L: number): [XZ, XZ] {
    const key = Math.round(L * 500);
    const hit = this.neutralCache.get(key);
    if (hit) return hit;
    const saveH: XZ = [...this.hip], saveS: XZ = [...this.shoulder], saveLim = this.limits;
    const a = (42 * Math.PI) / 180;
    let dx = 0, nh: XZ = [0, 0], ns: XZ = [0, 0];
    for (let it = 0; it < 12; it++) {
      const hx = this.neutralHip[0] + dx;
      nh = [hx, hipZFor(hx, L, this.feet)];
      ns = [nh[0] + TORSO_MAX * Math.cos(a), nh[1] + TORSO_MAX * Math.sin(a)];
      this.hip = [...nh]; this.shoulder = [...ns];
      this.solve();
      const err = comOf(this.body(), this.bike, RIDER_MASS).all[0] - this.bike.bb[0];
      if (Math.abs(err) < 0.002) break;
      dx -= err * 1.2;
    }
    this.hip = saveH; this.shoulder = saveS; this.limits = saveLim;
    const out: [XZ, XZ] = [nh, ns];
    this.neutralCache.set(key, out);
    return out;
  }

  /**
   * Ziele aus den Sticks (Werte −1…1, hoch/vor positiv).
   * Hüfte: x absolut am Rad (Po vor/zurück), z aus Beinlänge. Schulter: x absolut am Rad (Kopf bleibt stehen, wenn
   * nur der Po wandert), z relativ zur Hüfte (Beine strecken hebt den ganzen Körper).
   */
  targets(s: Sticks): { hip: XZ; shoulder: XZ } {
    if (this.scheme === 2) return this.targets2(s);
    if (this.v3) return this.targets3(s);
    const L = s.ly >= 0 ? mix(LEG_NEUTRAL, LEG_REACH, s.ly) : mix(LEG_NEUTRAL, LEG_TUCK, -s.ly);
    const [nh, ns] = this.neutralFor(L);
    const hx = Math.max(nh[0] + s.lx * (s.lx > 0 ? 0.3 : 0.42), this.feet[0][0] - 0.75 * L);
    const hz = hipZFor(hx, L, this.feet);
    const sx = (this.headFixed ? ns[0] : ns[0] + hx - nh[0]) + s.rx * (s.rx > 0 ? 0.25 : 0.5);
    // Kopf fest: Höhe nur aus den Beinen (wie bei Po in der Mitte), sonst aus der echten Hüfthöhe
    const hz0 = this.headFixed ? hipZFor(nh[0], L, this.feet) : hz;
    const sz = hz0 + (ns[1] - nh[1]) + s.ry * (s.ry > 0 ? 0.12 : 0.3);
    return { hip: [hx, hz], shoulder: [sx, sz] };
  }

  /** Steuerung 2 (siehe Scheme) */
  targets2(s: Sticks): { hip: XZ; shoulder: XZ } {
    const lt = clamp(s.lt ?? 0, 0, 1), rt = clamp(s.rt ?? 0, 0, 1);
    const L = clamp(LEG_NEUTRAL + rt * (LEG_REACH - LEG_NEUTRAL) - lt * (LEG_NEUTRAL - LEG_TUCK), LEG_TUCK, LEG_REACH);
    const [nh, ns] = this.neutralFor(L);
    const hx0 = nh[0] + s.ly * (s.ly > 0 ? 0.3 : 0.42);
    const hx = Math.max(hx0, this.feet[0][0] - 0.75 * L);
    const hz = hipZFor(hx, L, this.feet);
    const sx = (this.headFixed ? ns[0] : ns[0] + hx - nh[0]) + s.ry * (s.ry > 0 ? 0.3 : 0.5);
    const dx = sx - hx;
    const sz = hz + Math.sqrt(Math.max(0, TORSO_MAX ** 2 - dx * dx));
    return { hip: [hx, hz], shoulder: [sx, sz] };
  }

  /** Beinlänge aus den Triggern (Version 2 und 3) */
  legFromTriggers(s: Sticks): number {
    const lt = clamp(s.lt ?? 0, 0, 1), rt = clamp(s.rt ?? 0, 0, 1);
    return clamp(LEG_NEUTRAL + rt * (LEG_REACH - LEG_NEUTRAL) - lt * (LEG_NEUTRAL - LEG_TUCK), LEG_TUCK, LEG_REACH);
  }

  /** Hüfte bei x auf dem Beinkreis L, angehoben, wo Sattel, Oberrohr oder Hinterreifen im Weg sind */
  hipAt(x: number, L: number): XZ {
    const b = this.bike;
    let z = hipZFor(x, L, this.feet);
    if (x > b.saddle.x0 - 0.08 && x < b.saddle.x1 + 0.05) z = Math.max(z, b.saddle.z + 0.1);
    if (x > b.seatCluster[0] && x < b.headTop[0]) {
      const [x0, z0] = b.seatCluster, [x1, z1] = b.headTop;
      z = Math.max(z, z0 + ((x - x0) / (x1 - x0)) * (z1 - z0) + 0.12);
    }
    const rx = x + b.wheelbase / 2, rMin = b.wheelR + 0.13;
    if (Math.abs(rx) < rMin) z = Math.max(z, b.wheelR + Math.sqrt(rMin * rMin - rx * rx));
    return [x, z];
  }

  /** wie weit Hüfte H / Schulter S gegen die Grenzen verstoßen (0 = möglich) */
  violation(H: XZ, S: XZ): number {
    const b = this.bike, g = b.grip;
    let v = Math.max(0, H[0] - (b.headTop[0] - CROTCH_STEM));
    for (const f of this.feet) { const l = len(sub(H, f)); v += Math.max(0, l - LEG_REACH) + Math.max(0, LEG_MIN - l); }
    const a = len(sub(S, g));
    // Arme zu kurz zählt hier nicht: sonst bricht der vordere Bereich beim Tiefgehen schlagartig weg (Schulter fast
    // senkrecht über dem Griff). Das löst solve(), indem sich der Oberkörper etwas aufrichtet.
    v += Math.max(0, a - ARM_REACH);
    // Schulter unter Lenkerhöhe zählt auch nicht (sonst Sprung nach hinten beim Tiefgehen flach): solve() hebt sie an
    v += Math.max(0, S[0] - (g[0] + this.shoulderAhead));
    // Brust am Lenker ebenso: solve() schiebt den Oberkörper weg, statt dass der vordere Bereich wegbricht
    return v;
  }

  /** möglicher Bereich der Hüfte x bei Neigung tilt und Beinlänge L (sonst die beste Stelle) */
  shiftRange(tilt: number, L: number): { lo: number; hi: number; mid: number } {
    const c = Math.cos(tilt) * TORSO_MAX, sn = Math.sin(tilt) * TORSO_MAX;
    const x0 = this.feet[0][0] - 0.85 * LEG_REACH, x1 = this.bike.bb[0] + 0.5;
    let lo = Infinity, hi = -Infinity, best = x0, bestV = Infinity;
    for (let x = x0; x <= x1; x += 0.005) {
      const H = this.hipAt(x, L), v = this.violation(H, [H[0] + c, H[1] + sn]);
      if (v < 1e-9) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
      if (v < bestV) { bestV = v; best = x; }
    }
    if (lo > hi) { lo = hi = best; }
    // Mitte: Gesamtschwerpunkt über dem Tretlager (Bisektion), innerhalb des Bereichs
    const saveH: XZ = [...this.hip], saveS: XZ = [...this.shoulder];
    const comX = (x: number) => {
      const H = this.hipAt(x, L);
      this.hip = H; this.shoulder = [H[0] + c, H[1] + sn];
      return comOf(this.body(), this.bike, RIDER_MASS).all[0] - this.bike.bb[0];
    };
    let a = lo, z = hi, mid: number;
    if (comX(a) >= 0) mid = a; else if (comX(z) <= 0) mid = z;
    else { for (let k = 0; k < 20; k++) { const m = (a + z) / 2; if (comX(m) < 0) a = m; else z = m; } mid = (a + z) / 2; }
    this.hip = saveH; this.shoulder = saveS;
    return { lo, hi, mid };
  }

  private v3Cache = new Map<string, { lo: number; hi: number; mid: number }>();
  /** Steuerung 3 (siehe Scheme) */
  targets3(s: Sticks): { hip: XZ; shoulder: XZ } {
    const L = this.legFromTriggers(s);
    // Jannik: invertiert, Stick hoch = flach (vorbeugen), runter = aufrecht
    const tilt = s.ly <= 0 ? mix(V3_TILT_MID, V3_TILT_HI, -s.ly) : mix(V3_TILT_MID, V3_TILT_LO, s.ly);
    const key = `${this.scheme}:${Math.round(tilt * 200)}:${Math.round(L * 500)}`;
    let r = this.v3Cache.get(key);
    if (!r) { r = this.shiftRange(tilt, L); this.v3Cache.set(key, r); }
    const x = s.ry >= 0 ? mix(r.mid, r.hi, s.ry) : mix(r.mid, r.lo, -s.ry);
    const H = this.hipAt(x, L);
    return { hip: H, shoulder: [H[0] + Math.cos(tilt) * TORSO_MAX, H[1] + Math.sin(tilt) * TORSO_MAX] };
  }

  /**
   * Version 4 mit Höchstkräften (Jannik). Das Rad steht fest. Der Fahrerkörper (ohne Hände und Füße) ist eine Masse an der
   * Hüfte plus ein drehbarer Oberkörper. Es wirken nur:
   * - Schwerkraft
   * - Beine: Kraft entlang der Linie Pedale → Hüfte, drücken bis legPush, ziehen bis legPull (× Körpergewicht)
   * - Arme: Kraft entlang der Linie Griff → Schulter, drücken bis armPush, ziehen bis armPull (× Körpergewicht);
   *   sie wirkt an der Schulter, also auch drehend auf den Oberkörper
   * - Hüfte: Drehmoment zwischen Beinen und Oberkörper bis torso Nm
   * Muskeln liefern die Kraft, die zum Stick-Ziel nötig wäre, aber nur bis zu ihrer Grenze.
   */
  /** Version 4: Kräfte-Physik an (realistisches Tempo) oder aus (Haltung folgt direkt dem Stick wie Version 3) */
  useForces = true;
  forces = { legPush: 2.5, legPull: 0.3, armPush: 1.0, armPull: 1.0, torso: 400 };
  /** aktueller Stand in Version 4: Hüfte (x, z), Neigung und deren Geschwindigkeiten */
  cur: { p: XZ; v: XZ; tilt: number; vt: number } | null = null;
  /** zuletzt genutzte Kräfte (N, + = drücken) bzw. Nm und ob am Limit */
  used = { leg: 0, arm: 0, torso: 0, legLim: false, armLim: false, torsoLim: false };

  private step4(s: Sticks, dt: number) {
    const g = 9.81, m = RIDER_MASS * 0.85, W = RIDER_MASS * g, b = this.bike;
    // Rumpf + Kopf + Arme ≈ 66 % der Masse, Schwerpunkt ~0,3 m über der Hüfte
    const mT = RIDER_MASS * 0.66, rT = 0.3, IT = mT * rT * rT + mT * 0.02;
    const L = this.legFromTriggers(s);
    const tilt = s.ly <= 0 ? mix(V3_TILT_MID, V3_TILT_HI, -s.ly) : mix(V3_TILT_MID, V3_TILT_LO, s.ly);
    if (!this.cur) {
      const d = sub(this.shoulder, this.hip);
      this.cur = { p: [...this.hip], v: [0, 0], tilt: Math.atan2(d[1], d[0]), vt: 0 };
    }
    const c = this.cur, f = this.forces;
    // Ziel aus den Sticks (Neigung und Beinlänge gewollt, Gewicht im möglichen Bereich dazu)
    const key = `4:${Math.round(tilt * 200)}:${Math.round(L * 500)}`;
    let r = this.v3Cache.get(key);
    if (!r) { r = this.shiftRange(tilt, L); this.v3Cache.set(key, r); }
    const xT = s.ry >= 0 ? mix(r.mid, r.hi, s.ry) : mix(r.mid, r.lo, -s.ry);
    // Zielhaltung erst durch alle Grenzen schicken, damit die Muskeln nie gegen einen Anschlag arbeiten
    const saveH: XZ = [...this.hip], saveS: XZ = [...this.shoulder], saveLim = this.limits;
    this.hip = this.hipAt(xT, L);
    this.shoulder = [this.hip[0] + Math.cos(tilt) * TORSO_MAX, this.hip[1] + Math.sin(tilt) * TORSO_MAX];
    this.solve();
    const HT: XZ = [...this.hip], dT = sub(this.shoulder, this.hip), tiltT = Math.atan2(dT[1], dT[0]);
    this.hip = saveH; this.shoulder = saveS; this.limits = saveLim;
    // Körperspannung: steifer Regler, überkritisch gedämpft (kein Nachschwingen)
    const T0 = TENSION;
    const want = (q: number, v: number, qT: number, aB: number) => {
      const e = qT - q, vs = Math.sign(e) * Math.min(T0.kp * Math.abs(e), Math.sqrt(2 * aB * Math.abs(e)));
      return T0.k * (vs - v);
    };
    const n = 4, h = dt / n;
    for (let i = 0; i < n; i++) {
      const p0: XZ = [...c.p];
      const S: XZ = [c.p[0] + Math.cos(c.tilt) * TORSO_MAX, c.p[1] + Math.sin(c.tilt) * TORSO_MAX];
      // Richtungen: Bein (Pedalmitte → Hüfte), Arm (Griff → Schulter)
      const pm: XZ = [(this.feet[0][0] + this.feet[1][0]) / 2, (this.feet[0][1] + this.feet[1][1]) / 2];
      const ul = sub(c.p, pm), ll = len(ul); ul[0] /= ll; ul[1] /= ll;
      const ua = sub(S, b.grip), la = len(ua) || 1e-6; ua[0] /= la; ua[1] /= la;
      const uq: XZ = [-ul[1], ul[0]];
      const rS: XZ = [S[0] - c.p[0], S[1] - c.p[1]];
      const kA = rS[0] * ua[1] - rS[1] * ua[0]; // Hebel der Armkraft um die Hüfte
      const tg = -mT * g * rT * Math.cos(c.tilt);
      // gewollte Beschleunigungen aller drei Bewegungen (Hüfte x, z, Neigung)
      const aX = want(c.p[0], c.v[0], HT[0], T0.brake), aZ = want(c.p[1], c.v[1], HT[1], T0.brake);
      const aT = want(c.tilt, c.vt, tiltT, T0.brakeTilt);
      // Kräfte für Beschleunigung × sc: Hüfte und Oberkörper gemeinsam (Bein entlang/quer, Arm entlang, Hüftmoment).
      // Verteilung so, dass alle Glieder gleich stark ausgelastet sind (je stärker, desto mehr übernimmt es).
      const alloc = (sc: number) => {
        const ax = aX * sc, az = aZ * sc, aTs = aT * sc;
        const Fx = m * ax, Fz = m * (az + g);
        const tAcc = -mT * rT * (-Math.sin(c.tilt) * ax + Math.cos(c.tilt) * az);
        const Tq = IT * aTs - tg - tAcc;
        // Spalten: fl (ul, 0), fq (uq, 0), fa (ua, kA), τ (0, 0, 1)
        const A = [[ul[0], uq[0], ua[0], 0], [ul[1], uq[1], ua[1], 0], [0, 0, kA, 1]];
        const rhs = [Fx, Fz, Tq];
        // Querkraft im Bein hängt an der Druckkraft (Reibung/Fußgelenk): Gewicht daran anpassen
        let caps = [f.legPush * W, LEG_SHEAR * W, f.armPush * W, f.torso];
        let x = [0, 0, 0, 0];
        for (let it = 0; it < 6; it++) {
          const wv = caps.map((cp) => cp * cp);
          const M = [0, 1, 2].map((i) => [0, 1, 2].map((j) => A[i].reduce((acc, _, k) => acc + A[i][k] * wv[k] * A[j][k], 0)));
          const y = solve3(M, rhs);
          x = [0, 1, 2, 3].map((k) => wv[k] * (A[0][k] * y[0] + A[1][k] * y[1] + A[2][k] * y[2]));
          const c2 = [x[0] >= 0 ? f.legPush * W : Math.max(1, f.legPull * W), 0.5 * LEG_SHEAR * Math.max(x[0], 20), x[2] >= 0 ? f.armPush * W : Math.max(1, f.armPull * W), caps[3]];
          if (c2[0] === caps[0] && c2[2] === caps[2] && Math.abs(c2[1] - caps[1]) < 5) break;
          caps = c2;
        }
        const ok = x[0] <= f.legPush * W + 1e-6 && x[0] >= -f.legPull * W - 1e-6 && Math.abs(x[1]) <= LEG_SHEAR * Math.max(0, x[0]) + 1e-6
          && x[2] <= f.armPush * W + 1e-6 && x[2] >= -f.armPull * W - 1e-6 && Math.abs(x[3]) <= f.torso + 1e-6;
        return { x, ok };
      };
      // so viel der gewollten Beschleunigung, wie die Muskeln schaffen: alles im gleichen Verhältnis kürzen, damit
      // Hüfte und Oberkörper gemeinsam ankommen und der Weg gerade bleibt (Schwerpunkt bleibt, wo er hin soll)
      let sol = alloc(1), sc = 1;
      if (!sol.ok) {
        let lo = 0, hi = 1, best = alloc(0);
        if (best.ok) {
          for (let it = 0; it < 10; it++) { const mid = (lo + hi) / 2, t2 = alloc(mid); if (t2.ok) { lo = mid; best = t2; } else hi = mid; }
          sol = best; sc = lo;
        } else { sol = best; sc = 0; }
      }
      this.used.legLim = this.used.armLim = this.used.torsoLim = false;
      if (sc < 0.999) {
        const x = sol.x, e = 0.98;
        this.used.legLim = x[0] > e * f.legPush * W || x[0] < -e * f.legPull * W || Math.abs(x[1]) > e * LEG_SHEAR * Math.max(0, x[0]);
        this.used.armLim = x[2] > e * f.armPush * W || x[2] < -e * f.armPull * W;
        this.used.torsoLim = Math.abs(x[3]) > e * f.torso;
      }
      // Notfall (kann sich nicht halten): einzeln kappen
      const flC = clamp(sol.x[0], -f.legPull * W, f.legPush * W);
      const fqC = clamp(sol.x[1], -LEG_SHEAR * Math.max(0, flC), LEG_SHEAR * Math.max(0, flC));
      const faC = clamp(sol.x[2], -f.armPull * W, f.armPush * W);
      const T = clamp(sol.x[3], -f.torso, f.torso);
      this.used.leg = flC; this.used.arm = faC; this.used.torso = T;
      const lx = flC * ul[0] + fqC * uq[0], lz = flC * ul[1] + fqC * uq[1];
      const ax = (lx + faC * ua[0]) / m, az = (lz + faC * ua[1]) / m - g;
      const tArm = kA * faC;
      const tAcc = -mT * rT * (-Math.sin(c.tilt) * ax + Math.cos(c.tilt) * az);
      c.vt += ((T + tg + tArm + tAcc) / IT) * h;
      c.tilt = clamp(c.tilt + c.vt * h, V3_TILT_LO, V3_TILT_HI);
      if (c.tilt === V3_TILT_LO || c.tilt === V3_TILT_HI) c.vt = 0;
      c.v[0] += ax * h; c.v[1] += az * h;
      c.p[0] += c.v[0] * h; c.p[1] += c.v[1] * h;
      // Grenzen (Beine, Arme, Sattel …): Lage projizieren, Geschwindigkeit aus der tatsächlichen Bewegung
      this.hip = [...c.p];
      this.shoulder = [c.p[0] + Math.cos(c.tilt) * TORSO_MAX, c.p[1] + Math.sin(c.tilt) * TORSO_MAX];
      this.solve();
      c.v = [(this.hip[0] - p0[0]) / h, (this.hip[1] - p0[1]) / h];
      c.p = [...this.hip];
      const d = sub(this.shoulder, this.hip), tNow = Math.atan2(d[1], d[0]);
      if (Math.abs(tNow - c.tilt) > 1e-4) { c.vt = 0; c.tilt = tNow; }
    }
  }

  step(s: Sticks, dt: number) {
    if (this.scheme === 4 && this.useForces) { this.step4(s, dt); return; }
    this.cur = null;
    const t = this.targets(s);
    const go = (p: XZ, q: XZ) => {
      const d = sub(q, p), l = len(d), m = MOVE_SPEED * dt;
      if (l <= m) { p[0] = q[0]; p[1] = q[1]; } else { p[0] += (d[0] / l) * m; p[1] += (d[1] / l) * m; }
    };
    go(this.hip, t.hip);
    go(this.shoulder, t.shoulder);
    this.solve();
  }

  /** Grenzen erzwingen (Hände/Füße fest, Hüfte und Schulter weichen aus) */
  solve() {
    const b = this.bike, H = this.hip, S = this.shoulder;
    const lim = new Set<string>();
    const rear: XZ = [-b.wheelbase / 2, b.wheelR];
    const topZ = (x: number) => {
      const [x0, z0] = b.seatCluster, [x1, z1] = b.headTop;
      return z0 + ((clamp(x, x0, x1) - x0) / (x1 - x0)) * (z1 - z0);
    };
    const keep = (p: XZ, c: XZ, lo: number, hi: number, name: string) => {
      const d = sub(p, c), l = len(d) || 1e-9;
      const t = clamp(l, lo, hi);
      if (Math.abs(t - l) > 1e-6) {
        p[0] = c[0] + (d[0] / l) * t; p[1] = c[1] + (d[1] / l) * t;
        lim.add(name + (t > l ? '-kurz' : '-lang'));
      }
    };
    for (let it = 0; it < 40; it++) {
      // Rumpf (beide Enden je halb)
      const d = sub(S, H), l = len(d) || 1e-9, t = clamp(l, TORSO_MIN, TORSO_MAX);
      if (Math.abs(t - l) > 1e-6) {
        const k = (l - t) / l, wh = this.headFixed && !this.v3 ? 0.85 : 0.15;
        H[0] += d[0] * k * wh; H[1] += d[1] * k * wh; S[0] -= d[0] * k * (1 - wh); S[1] -= d[1] * k * (1 - wh);
        lim.add(t < l ? 'rumpf-lang' : 'rumpf-kurz');
      }
      // Oberkörper zeigt nach vorn-oben: Neigung zwischen TILT_LO und TILT_HI. Kopf fest: Hüfte dreht um die Schulter
      // (Kopf bleibt, Po sinkt), sonst Schulter um die Hüfte
      {
        const d2 = sub(S, H), l2 = len(d2), a = Math.atan2(d2[1], d2[0]);
        const ac = clamp(a, TILT_LO, TILT_HI);
        if (Math.abs(ac - a) > 1e-6) {
          if (this.headFixed && !this.v3) { H[0] = S[0] - Math.cos(ac) * l2; H[1] = S[1] - Math.sin(ac) * l2; }
          else { S[0] = H[0] + Math.cos(ac) * l2; S[1] = H[1] + Math.sin(ac) * l2; }
          lim.add(a > ac ? 'rumpf-steil' : 'rumpf-flach');
        }
      }
      // Lenker vor der Brust: Griff liegt vor dem Rumpf, mindestens 0,12 davon entfernt
      {
        const g = b.grip, d2 = sub(S, H), l2 = len(d2) || 1e-9;
        const n: XZ = [-d2[1] / l2, d2[0] / l2]; // zeigt nach hinten-oben
        const u = clamp(((g[0] - H[0]) * d2[0] + (g[1] - H[1]) * d2[1]) / (l2 * l2), 0, 1);
        const sd = -((g[0] - H[0]) * n[0] + (g[1] - H[1]) * n[1]);
        const min = 0.12;
        if (u > 0 && u < 1 && sd < min) {
          const push = min - sd;
          H[0] += n[0] * push * (1 - u); H[1] += n[1] * push * (1 - u);
          S[0] += n[0] * push * u; S[1] += n[1] * push * u;
          lim.add('lenker');
        }
      }
      // Schultern nicht weit vor dem Lenker
      if (S[0] > b.grip[0] + this.shoulderAhead) { S[0] = b.grip[0] + this.shoulderAhead; lim.add('schulter-vorn'); }
      // Schultern nicht unter dem Lenker
      // Schultern nicht unter dem Lenker; in Version 3/4 in der Rücklage (Schulter hinter dem Griff) bis 10 cm darunter (Jannik)
      const sMin = b.grip[1] + (this.v3 && S[0] < b.grip[0] - 0.2 && S[1] - H[1] > 0.15 ? -0.1 : 0.02);
      if (S[1] < sMin) { S[1] = sMin; lim.add('schulter-lenker'); }
      // Beine
      for (const f of this.feet) keep(H, f, LEG_MIN, LEG_REACH, 'bein');
      // Arme
      keep(S, b.grip, this.armMin, ARM_REACH, 'arm');
      // Schritt nicht am Vorbau
      if (H[0] > b.headTop[0] - CROTCH_STEM) { H[0] = b.headTop[0] - CROTCH_STEM; lim.add('vorbau'); }
      // Po über Sattel und Oberrohr, nicht im Hinterreifen
      const zMin = H[0] > b.saddle.x0 - 0.08 && H[0] < b.saddle.x1 + 0.05 ? b.saddle.z + 0.1 : -Infinity;
      const zTube = H[0] > b.seatCluster[0] && H[0] < b.headTop[0] ? topZ(H[0]) + 0.12 : -Infinity;
      const z = Math.max(zMin, zTube);
      if (H[1] < z) { H[1] = z; lim.add(zMin >= zTube ? 'sattel' : 'oberrohr'); }
      const dr = sub(H, rear), rl = len(dr), rMin = b.wheelR + 0.13;
      if (rl < rMin) {
        // Po rutscht über den Reifen nach oben, nicht nach hinten weg
        if (Math.abs(dr[0]) < rMin * 0.95) H[1] = rear[1] + Math.sqrt(rMin * rMin - dr[0] * dr[0]);
        else { H[0] = rear[0] + (dr[0] / rl) * rMin; H[1] = rear[1] + (dr[1] / rl) * rMin; }
        lim.add('reifen');
      }
    }
    this.limits = lim;
  }

  body(): Body {
    const H = this.hip, S = this.shoulder, g = this.bike.grip;
    const knee = (f: XZ): XZ => ik(H, f, LEG, LEG, 1);
    const d = sub(S, H), tilt = Math.atan2(d[1], d[0]);
    const hd: XZ = [S[0] + 0.1 * Math.cos(tilt) + 0.05, S[1] + 0.1 * Math.sin(tilt) + 0.07];
    return {
      hip: [...H], shoulder: [...S], feet: this.feet, grip: g,
      knees: [knee(this.feet[0]), knee(this.feet[1])],
      elbow: elbowOf(S, g),
      head: hd,
      legLen: [len(sub(H, this.feet[0])), len(sub(H, this.feet[1]))],
      armLen: len(sub(S, g)),
      torsoLen: len(d),
      tilt,
      limits: this.limits,
    };
  }
}

/**
 * Ellbogen in der Seitenansicht: beugt immer nach hinten unten (nie über den Kopf). Gebeugte Arme gehen in echt
 * nach außen, deshalb wird der Ellbogen im Bild nur zu 45 % aus der Linie Schulter–Griff gedrückt.
 */
export function elbowOf(S: XZ, g: XZ): XZ {
  const e = ik(S, g, ARM, ARM, -1), m: XZ = [(S[0] + g[0]) / 2, (S[1] + g[1]) / 2];
  return [m[0] + (e[0] - m[0]) * 0.45, m[1] + (e[1] - m[1]) * 0.45];
}

/** lineares 3×3-Gleichungssystem (Cramer) */
function solve3(M: number[][], r: number[]): number[] {
  const det = (a: number[][]) => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  const D = det(M) || 1e-12;
  return [0, 1, 2].map((k) => det(M.map((row, i) => row.map((v, j) => (j === k ? r[i] : v)))) / D);
}

/** Mittelgelenk zweier Glieder a, b von p nach q; side +1 = Gelenk vorn (Knie), −1 = hinten/unten (Ellbogen) */
export function ik(p: XZ, q: XZ, a: number, b: number, side: number): XZ {
  const d = sub(q, p), l = clamp(len(d), 1e-6, a + b - 1e-6);
  const x = (a * a - b * b + l * l) / (2 * l), y = Math.sqrt(Math.max(0, a * a - x * x));
  const ux = d[0] / len(d), uz = d[1] / len(d);
  // senkrecht zur Linie: (−uz, ux) zeigt bei Linie nach unten (Hüfte→Fuß) nach vorn
  return [p[0] + ux * x - uz * y * side, p[1] + uz * x + ux * y * side];
}

/** Schwerpunkt Fahrer + Rad aus Körperteilen (Massenanteile grob nach Dempster) */
export function comOf(bd: Body, bike: BikeGeo, riderMass: number) {
  const mid = (a: XZ, b: XZ, t = 0.45): XZ => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const parts: [number, XZ][] = [
    [0.08, bd.head],
    [0.47, mid(bd.hip, bd.shoulder, 0.5)],
    [0.06, mid(bd.shoulder, bd.elbow)],
    [0.05, mid(bd.elbow, bd.grip)],
    [0.1, mid(bd.hip, bd.knees[0])], [0.1, mid(bd.hip, bd.knees[1])],
    [0.06, mid(bd.knees[0], bd.feet[0])], [0.06, mid(bd.knees[1], bd.feet[1])],
  ];
  let m = 0, x = 0, z = 0;
  for (const [w, p] of parts) { m += w; x += w * p[0]; z += w * p[1]; }
  const rider: XZ = [x / m, z / m];
  const bx = bike.bb[0] + 0.08, M = riderMass + bike.mass;
  const all: XZ = [(rider[0] * riderMass + bx * bike.mass) / M, (rider[1] * riderMass + bike.comZ * bike.mass) / M];
  const rearLoad = (bike.wheelbase / 2 - all[0]) / bike.wheelbase;
  return { rider, all, rearLoad };
}
