import { minHeightTable } from './clearance';
import { bikeGrips, LEG_REACH, limbExcess, riderCom, riderPose, systemCom } from './pose';
import type { Track, TrackPoint } from '../track/track';
import { DEFAULT_PARAMS, type PhysicsParams } from './params';

/**
 * Fahrphysik für Rad und Fahrer als zwei Massen.
 *
 * Am Boden rollt das Rad auf der Strecke, wie sie der Rahmen erlebt (Höhe über den Radstand gemittelt;
 * Bogenlänge l, Tempo v = dl/dt, Steigungswinkel θ, vertikale Krümmung κ, positiv in Senken).
 * Der Schwerpunkt des Fahrers steht senkrecht um h über dem Rad (er balanciert über dem Tretlager);
 * Beine und Arme sind ein senkrechtes Kraftelement F. Aus dem Lagrange-Ansatz
 * T = ½ m_b v² + ½ m_r |v·t + ḣ·ẑ|², V = M g z + m_r g h folgt:
 *
 *   M dv/dt + m_r ḧ sinθ = −M g sinθ − Verluste
 *   m_r ḧ + m_r (dv/dt) sinθ = F − m_r g − m_r v² κ cosθ
 *   N = M (g cosθ + v² κ) + m_r ḧ cosθ          (Normalkraft am Boden; N < 0 heißt abheben)
 *
 * Pumpen steckt in m_r ḧ sinθ: wer auf der Abfahrt (sinθ < 0) drückt (ḧ > 0) oder in der Auffahrt
 * entlastet (ḧ < 0), wird schneller. Die gewonnene Energie ist genau die Arbeit der Beine ∫ F dh, und die ist
 * groß, wo man in der Senke unter hoher Last streckt und auf der Kuppe bei kleiner Last tief geht.
 * Im Anlieger kommen Fliehkraft und Querneigung in die Normalkraft und in den Haftungsbedarf (groundLoad).
 *
 * In der Luft fliegt der gemeinsame Schwerpunkt ballistisch in der abgewickelten Ebene (Station, Höhe);
 * die Beine verschieben nur Rad und Fahrer gegeneinander. Bei der Landung geht die Geschwindigkeit des Rads
 * quer zur Fläche verloren, der Fahrer federt seine Fallgeschwindigkeit mit den Beinen ab.
 */

export interface RiderInput {
  /** Körperhöhe: 0 = ganz tief, 1 = ganz gestreckt */
  height: number;
  /** Gewicht vor (+1) oder zurück (−1), 0 = von selbst je nach Höhe */
  shift?: number;
  /**
   * Steuerung über die Beinstreckung statt über die Körperhöhe: height ist dann, wie weit die Beine gestreckt sind
   * (0 = ganz gebeugt, NEUTRAL_HEIGHT = Grundhaltung leicht gebeugt, 1 = ganz gerade). Die Höhe ergibt sich daraus
   * zusammen mit der Lastverteilung: wer sich mit gleich gestreckten Beinen zurücklehnt, kommt tiefer.
   */
  legs?: boolean;
}

export interface Airborne {
  /** Schwerpunkt in der abgewickelten Ebene: Station und Höhe */
  x: number;
  z: number;
  vx: number;
  vz: number;
}

export interface SimState {
  /** Station (m, horizontal entlang der Linie wie im Planer), Rundkurs: 0 … length */
  s: number;
  /** Tempo entlang der Fahrfläche in m/s */
  v: number;
  /** Höhe des Fahrer-Schwerpunkts über dem Boden in m und deren Änderung */
  h: number;
  hd: number;
  /** null = Rad am Boden */
  air: Airborne | null;
  /** zurückgelegte Strecke und Zeit seit dem Start */
  dist: number;
  time: number;
  lap: number;
  /** Strecke seit dem Start mit Vorzeichen (rückwärts rollen zählt ab) */
  progress: number;
  /** Rundenzeiten in s */
  laps: number[];
  lapStart: number;
  /** Diagnose der letzten Teilschritte */
  normal: number;
  legForce: number;
  legPower: number;
  /** Seitenkraft / (μ · Normalkraft): ab 1 rutscht das Rad */
  grip: number;
  sliding: boolean;
  /** Energie, die bei der letzten Landung verloren ging, in J */
  landingLoss: number;
  /** Summen in J: Beinarbeit, Rollreibung, Luft, Landungen, Rutschen */
  work: { legs: number; rolling: number; air: number; landing: number; slide: number };
  over: null | 'stopped' | 'finish';
  /**
   * Neigung des Rads in rad, + = Nase hoch. Am Boden relativ zur Linie zwischen den Reifen
   * (> 0: nur Hinterrad am Boden = Manual, < 0: nur Vorderrad), in der Luft gegen die Waagerechte.
   */
  pitch: number;
  pitchRate: number;
}

/** Grundhaltung (Stick in der Mitte): Anteil zwischen ganz tief (0) und ganz gestreckt (1) */
export const NEUTRAL_HEIGHT = 0.65;

/** Kreis im Umriss von Rad und Fahrer: x, z (Rad-Koordinaten), Radius */
export type Contact = [number, number, number];

export class Simulation {
  readonly params: PhysicsParams;
  /** Strecke zur Anzeige */
  readonly track: Track;
  /** Strecke, wie sie der Rahmen erlebt (über den Radstand gemittelt): Grundlage der Physik */
  readonly ground: Track;
  /** Gewichtsverlagerung −1 … 1 (geglättet, wie schnell man den Körper vor und zurück bringt) */
  shift = 0;
  private shiftVel = 0;
  private riderX = NaN;
  private riderVx = 0;
  /** Beschleunigung des Fahrerkörpers gegenüber dem Rad, m/s² (geglättet) */
  riderAx = 0;
  private backTimer = 0;
  state: SimState;
  /** geglättete Zielhöhe: daraus sieht man, wie schnell der Spieler gerade aufsteht */
  private tFilt = NaN;
  /** Zielhöhe dieses Schritts, bei schnellem Aufstehen über den Anschlag hinaus */
  private tEff = 0;
  /** geglättete Eingabe, daraus die Stickgeschwindigkeit */
  private uSlow = NaN;
  /** rechter Stick geglättet (für die Stickgeschwindigkeit) und Zeit, die ein schnelles Zurückreißen noch nachwirkt */
  private shiftSlow = NaN;
  private uPeak = NaN;
  private tgtPrev = NaN;
  private uNow = 0;
  private fastBack = 0;
  private limbHiPrev = NaN;
  /** Einsatz 0…1: wie ruckartig der Spieler gerade nach oben geht (größter Wert seit Beginn des Aufstehens) */
  effort = 0;
  /** dasselbe nach unten: wie ruckartig er in die Hocke geht (zieht sich dann am Lenker runter) */
  effortDown = 0;
  /** seit Beginn des Aufstehens einmal ganz oben gewesen? */
  private fullUp = false;
  /** tiefster Punkt vor dem aktuellen Aufstehen: je tiefer, desto mehr Vorspannung für den Absprung */
  private lowPoint = Infinity;
  /**
   * Vorspannung 0…1 (Dehnungs-Verkürzungs-Zyklus): entsteht, wenn die Beine eine Abwärtsbewegung abfangen,
   * und verfliegt in Sekundenbruchteilen. Wer aus dem Stand kurz einsinkt und sofort hochgeht, springt höher
   * als aus der gehaltenen Hocke.
   */
  preload = 0;
  /** in der Luft kann man das Rad nur so weit anziehen (Knie zur Brust), nicht den ganzen Hubweg */
  private airLow = 0;

  /** Fahrt beenden, sobald er ausgerollt ist (für Tests) */
  readonly stopWhenSlow: boolean;

  constructor(track: Track, opts: { params?: Partial<PhysicsParams>; speed?: number; s?: number; stopWhenSlow?: boolean } = {}) {
    this.track = track;
    this.stopWhenSlow = opts.stopWhenSlow ?? false;
    // ein anderes Rad bringt Radstand und Masse mit (außer sie sind ausdrücklich angegeben)
    const bike = opts.params?.bike ?? DEFAULT_PARAMS.bike;
    this.params = { ...DEFAULT_PARAMS, wheelbase: bike.wheelbase, bikeMass: bike.mass, ...opts.params };
    const p = this.params;
    this.ground = p.wheelbase > 0 ? track.forBike(p.wheelbase, p.rearShare) : track;
    this.minHTable = minHeightTable(p);
    this.state = {
      s: track.wrap(opts.s ?? track.start), v: opts.speed ?? 15 / 3.6, h: p.comLow + (p.comHigh - p.comLow) * NEUTRAL_HEIGHT, hd: 0, air: null,
      dist: 0, time: 0, lap: 0, progress: 0, laps: [], lapStart: 0, normal: 0, legForce: 0, legPower: 0, grip: 0, sliding: false,
      landingLoss: 0, work: { legs: 0, rolling: 0, air: 0, landing: 0, slide: 0 }, over: null, pitch: 0, pitchRate: 0,
    };
  }

  get mass(): number {
    return this.params.riderMass + this.params.bikeMass;
  }

  /**
   * Echtzeit-Schritt: dt Sekunden mit festem Takt nachrechnen (Rest wird aufgehoben).
   * input darf eine Funktion sein, dann wird sie in jedem Teilschritt neu gefragt (Bot, Wiederholungen).
   */
  advance(dt: number, input: RiderInput | ((sim: Simulation) => RiderInput)): void {
    // Das ganze Bild-Intervall in gleich große Schritte (≈ 1/rate) teilen: mit festem Schritt und Rest liefen mal 8,
    // mal 9 Schritte pro Bild, das Rad sprang dadurch von Bild zu Bild leicht vor und zurück (Zittern)
    const T = Math.min(dt, 0.25), n = Math.max(1, Math.round(T * this.params.rate));
    for (let i = 0; i < n; i++) this.step(T / n, typeof input === 'function' ? input(this) : input);
  }

  /** ein fester Physik-Schritt */
  step(dt: number, input: RiderInput): void {
    const st = this.state;
    if (st.over) return;
    const guard = !this.tumble, e0 = guard ? this.energy() : 0, w0 = this.netWork();
    this.stepInner(dt, input);
    // Energie-Wächter: Grenzen (Arm-/Beinlänge, Anschläge) dürfen nie Schwung erzeugen. Was mehr da ist als
    // die Beine hineingesteckt haben, wird der Fahrt abgezogen.
    if (guard && !this.tumble && !st.air) {
      const extra = this.energy() - e0 - (this.netWork() - w0);
      // Kleine Reste (Lastverteilung zittert mit den Gliedergrenzen, der Körper wird dabei nachgesetzt) nimmt die
      // Körperhöhe auf statt der Fahrt: sonst bliebe das Rad z. B. in einer Senke kleben, statt auszupendeln
      const dh = extra / (this.params.riderMass * this.params.g);
      if (extra > 1e-3 && dh < 0.005 && st.h - dh > this.params.comLow) st.h -= dh;
      else if (extra > 1e-3) {
        const allowed = e0 + (this.netWork() - w0), v = st.v, hd = st.hd;
        let lo = 0, hi = 1;
        for (let k = 0; k < 30; k++) {
          const m = (lo + hi) / 2;
          st.v = v * m; st.hd = hd * m;
          if (this.energy() > allowed) hi = m; else lo = m;
        }
        st.v = v * lo; st.hd = hd * lo; // Scheinenergie: nicht als Verlust gebucht, sie war nie echt
      }
    }
  }

  private netWork(): number {
    const w = this.state.work;
    return w.legs - w.rolling - w.air - w.landing - w.slide;
  }

  private stepInner(dt: number, input: RiderInput): void {
    const st = this.state;
    // Schnelles Aufstehen: Ziel über die gestreckte Höhe hinaus, damit die Beine mit Schwung in den Anschlag gehen (Absprung).
    // Langsames Aufstehen bremst vorher ab und bleibt am Boden.
    let tgt = this.target(input);
    // Beinsteuerung: sinkt die Hüfte nur, weil er sich zurücklehnt (Stick links unverändert), lässt er die Beine nicht locker
    // fallen, sondern geht kontrolliert mit (sonst nahm das Fallen die Last vom Rad und es kippte im Stand, Jannik)
    if (input.legs && !st.air && !Number.isNaN(this.tgtPrev) && !(this.uPeak - Math.min(1, Math.max(0, input.height)) > 0.02))
      tgt = Math.max(tgt, Math.min(this.tgtPrev, st.h) - this.params.leanDropSpeed * dt);
    this.tgtPrev = tgt;
    this.tgtNow = tgt;
    if (Number.isNaN(this.tFilt)) this.tFilt = tgt;
    this.tFilt += (tgt - this.tFilt) * Math.min(1, dt / 0.15);
    // Stickgeschwindigkeit = wie viel Kraft er in die Beine steckt. Erst ein richtig schneller Ruck nach oben gibt den Absprung.
    const p = this.params, u = Math.min(1, Math.max(0, input.height));
    this.uNow = u;
    if (Number.isNaN(this.uSlow)) this.uSlow = u;
    this.uSlow += (u - this.uSlow) * Math.min(1, dt / 0.03);
    // hat er den linken Stick gerade nach unten bewegt (nicht nur zurückgelehnt, wobei die Hüfte von selbst tiefer geht)?
    this.uPeak = Number.isNaN(this.uPeak) ? u : Math.max(u, this.uPeak - dt);
    const rate = (u - this.uSlow) / 0.03; // Anteil des ganzen Stickwegs je Sekunde
    const e = Math.max(0, Math.min(1, (rate - p.hopRateMin) / (p.hopRateFull - p.hopRateMin)));
    const eDown = Math.max(0, Math.min(1, (-rate - p.hopRateMin) / (p.hopRateFull - p.hopRateMin)));
    this.effortDown = st.hd >= 0 ? eDown : Math.max(this.effortDown, eDown);
    if (st.hd <= 0 && !st.air) { this.effort = e; this.fullUp = u >= 0.95; }
    else { this.effort = Math.max(this.effort, e); this.fullUp ||= u >= 0.95; }
    // nur bei ruckartigem, ganzem Aufstehen zielen die Beine über den Anschlag hinaus
    this.tEff = tgt + (input.height >= 0.95 ? p.hopFlick * this.effort * Math.max(0, tgt - this.tFilt) : 0);
    // Höhe des Bodens unter dem Schwerpunkt vor jeder Änderung der Lastverteilung (s. Ausgleich unten)
    const z0 = !st.air && !this.tumble ? this.groundAt(st.s).z : NaN, r0 = this.bodyShare;
    // schnelles Zurückreißen am Stick (nicht die Körperbewegung, die läuft auch bei langsamem Stick schnell nach):
    // dann kommt der Hintern kurz hinter den Sattel bzw. weiter nach hinten (Schwung für den Manual)
    const sIn = input.shift ?? 0;
    if (Number.isNaN(this.shiftSlow)) this.shiftSlow = sIn;
    this.shiftSlow += (sIn - this.shiftSlow) * Math.min(1, dt / 0.03);
    const sRate = (sIn - this.shiftSlow) / 0.03;
    this.fastBack = sRate < -p.hopRateMin && sIn < 0 ? 0.6 : Math.max(0, this.fastBack - dt);
    this.updateLimbLimits(dt);
    // Gewicht vor/zurück: das Rad rollt unter dem Körper vor oder zurück, der Körper weicht etwas entgegen (s. unten)
    // Ziel nur bis dahin, wo Arme und Beine gestreckt sind: dort bremst der Körper weich ab statt anzuschlagen
    // vorn: Stick ganz vorn = so weit vor, wie Arme und Beine reichen; liegt die vorderste Möglichkeit schon hinter der
    // Grundhaltung (Vorderrad hoch: Lenker nah am Körper), entspricht sie einer Stickstellung im hinteren Bereich
    const back = Math.max(1e-6, Math.min(this.shareMax, this.limbHi) - p.rearShare);
    const sLo = -1, sHi = this.limbLo > p.rearShare ? -(this.limbLo - p.rearShare) / back : (p.rearShare - this.limbLo) / p.shiftRange;
    const want = Math.max(-1, sLo, Math.min(1, sHi, input.shift ?? 0));
    this.shiftWant = input.shift ?? 0;
    // will er weiter vor, als Arme und Beine bei hochgekipptem Rad reichen, drückt er den Lenker von sich weg (Front runter)
    this.pushOver = !st.air && st.pitch > 0 ? Math.max(0, Math.min(1, (input.shift ?? 0) - Math.max(sHi, this.shift))) : 0;
    // Der Körper hat Masse: er beschleunigt und bremst begrenzt (shiftAccel), statt sofort mit voller Geschwindigkeit zu laufen
    const A = p.shiftAccel / (p.shiftRange * p.wheelbase), err = want - this.shift;
    const vWant = Math.sign(err) * Math.min(p.shiftRate, Math.sqrt(2 * A * Math.abs(err)));
    this.shiftVel += Math.max(-A * dt, Math.min(A * dt, vWant - this.shiftVel));
    if (Math.abs(err) < 1e-4 && Math.abs(this.shiftVel) < A * dt) this.shiftVel = 0;
    let ns = this.shift + this.shiftVel * dt;
    // vor bzw. zurück nur so weit, wie Brust und Kopf am Lenker bzw. der Hintern über dem Hinterrad vorbeipassen
    if (ns !== this.shift && !st.air && !this.tumble && this.minHeightFor(this.shareFor(ns)) > st.h + 1e-4 && Math.abs(ns) < Math.abs(this.shift)) {
      // zurück zur Mitte nie blockieren: ganz vorn und tief steckt er vor dem Vorbau, dazwischen liegt eine Kante
      // (Schritt über dem Vorbau). Er drückt sich beim Zurückgehen so weit hoch, wie es zum Vorbeikommen nötig ist.
      st.h = this.minHeightFor(this.shareFor(ns)); st.hd = Math.max(0, st.hd);
    } else if (ns !== this.shift && !st.air && !this.tumble && this.minHeightFor(this.shareFor(ns)) > st.h + 1e-4) {
      let lo = this.shift, hi = ns;
      for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (this.minHeightFor(this.shareFor(m)) > st.h + 1e-4) hi = m; else lo = m; }
      ns = lo; this.shiftVel = 0;
    }
    // Beinsteuerung: zurück nur so schnell, wie er dabei tiefer kommt. Bei gleicher Höhe nach hinten streckten sich sonst
    // erst die Beine (Arme gestreckt, Hüfte noch oben) und er sank danach in die Haltung (Jannik)
    // (ganz unten geht es nicht tiefer: dann strecken sich die Beine eben etwas)
    if (ns < this.shift && !Number.isNaN(this.legWant) && !st.air && !this.tumble && st.pitch === 0 && st.h > p.comLow + 0.005 && ns < 0) {
      const cap = this.legWant + 0.005;
      const s0 = Math.min(0, this.shift);
      if (this.legExt(st.h, this.shareFor(s0)) > cap) { ns = s0; this.shiftVel = 0; } // erst tiefer kommen
      else if (this.legExt(st.h, this.shareFor(ns)) > cap) {
        let lo = s0, hi = ns;
        for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (this.legExt(st.h, this.shareFor(m)) > cap) hi = m; else lo = m; }
        ns = lo; this.shiftVel = Math.max(this.shiftVel, (ns - this.shift) / dt);
      }
    }
    this.shift = ns;
    // Lastverteilung geändert (Stick oder Grenzen von Armen/Beinen): der Körper bleibt, wo er ist, nur das Rad
    // rollt unter ihm. Ohne diesen Ausgleich würde jede Änderung auf Steigungen Energie erzeugen (Pumpen ohne Arbeit).
    // Rad und Fahrer sind ein System: Arme und Beine schieben das Rad und stoßen sich dabei selbst ab.
    // Der gemeinsame Schwerpunkt bleibt (Impuls erhalten): das Rad rollt nur um den Anteil mr/M unter ihm weg,
    // der Körper bewegt sich um mb/M in die Gegenrichtung (Rad vor = Körper zurück)
    if (!Number.isNaN(z0)) {
      const d = (this.bodyShare - r0) * p.wheelbase; // Rad gegenüber dem Körper nach vorn
      if (d !== 0) {
        const dx = (-p.bikeMass / this.mass) * d;
        st.s = this.track.wrap(st.s + dx);
        if (this.track.closed) st.progress += dx;
      }
      st.h -= this.groundAt(st.s).z - z0;
    }
    this.limitBody();
    // Beschleunigung des Körpers gegenüber dem Rad (vor = +): Abbremsen einer Rückwärtsbewegung reißt am Lenker
    // aus der gewollten Körperbewegung (Stick, schon auf die Gliederreichweite begrenzt), nicht aus der begrenzten Lastverteilung:
    // deren Grenzen schwanken mit Höhe und Gelände, das wären Scheinrucke
    const xr = p.shiftRange * this.shift * p.wheelbase;
    if (!Number.isNaN(this.riderX) && !st.air) {
      const vx = (xr - this.riderX) / dt;
      this.riderAx += ((vx - this.riderVx) / dt - this.riderAx) * Math.min(1, dt / 0.03);
      this.riderVx = vx;
      this.backTimer = vx < -0.05 ? 0.06 : Math.max(0, this.backTimer - dt);
      // schnellste Rückwärtsbewegung seit Beginn dieser Bewegung (für die Stärke des Reißens beim Abfangen)
      this.backSpeed = vx < -0.05 ? Math.max(this.backSpeed, -vx) : this.backTimer > 0 ? this.backSpeed : 0;
    } else { this.riderVx = 0; this.riderAx = 0; this.backTimer = 0; }
    this.riderX = xr;
    if (this.tumble) this.stepTumble(dt);
    else {
      if (st.air) this.stepAir(dt);
      else this.stepGround(dt);
      this.stepPitch(dt);
    }
    st.time += dt;
    // im Spiel rollt er einfach weiter (auch rückwärts durch die Senke); nur Tests brechen bei Stillstand ab
    if (this.stopWhenSlow && !st.air && st.v < 0.25 && st.time > 1) st.over = 'stopped';
  }


  /**
   * Umriss von Rad und Fahrer als Kreise [x, z, Radius] in Rad-Koordinaten (Ursprung am Aufstandspunkt des Hinterrads,
   * x nach vorn, z hoch), wie im Bild: 0 Hinterrad, 1 Vorderrad, 2 Lenker/Hände, 3 Hintern, 4 Rücken, 5 Schultern, 6 Kopf.
   */
  bodyPoints(): Contact[] {
    const p = this.params, wb = p.wheelbase, R = p.bike.wheelR, r = this.shareFor(this.shift), xc = (1 - r) * wb;
    const ps = riderPose(this.state.h, r, p), dx = Math.cos(ps.tilt), dz = Math.sin(ps.tilt);
    const [hx, hz] = ps.hip, [sx, sz] = ps.shoulder;
    return [
      [0, R, R], [wb, R, R], [wb / 2 + p.bike.grip[0], p.bike.grip[1] + 0.04, 0.05],
      [xc + hx, hz, 0.12], [xc + hx + 0.26 * dx, hz + 0.26 * dz, 0.13], [xc + sx, sz, 0.13],
      [xc + ps.head[0], ps.head[1], 0.13],
    ];
  }

  /** Teil (außer dem Drehpunkt), das bei Neigung th am tiefsten unter den Boden käme, sonst −1 */
  private lowestBelow(pts: Contact[], piv: number, th: number): number {
    const c = Math.cos(th), sn = Math.sin(th), P = pts[piv];
    let best = -1, bz = -1e-4;
    for (let j = 0; j < pts.length; j++) {
      if (j === piv) continue;
      const z = P[2] + (pts[j][0] - P[0]) * sn + (pts[j][1] - P[1]) * c - pts[j][2];
      if (z < bz) { bz = z; best = j; }
    }
    return best;
  }

  /** Purzeln: Rad und Fahrer als ein Körper, der über seinen Umriss abrollt; sp = Station des Berührpunkts */
  tumble: { pts: Contact[]; i: number; th: number; w: number; sp: number } | null = null;

  /** Schwerpunkt in Rad-Koordinaten (Gewicht vor/zurück verschiebt ihn auch beim Purzeln) */
  private tumbleCom(): [number, number] {
    return [(1 - this.shareFor(this.shift)) * this.params.wheelbase, this.comHeight()];
  }

  /** vom Berührpunkt zum Schwerpunkt (Welt, horizontal entlang der Strecke und senkrecht) */
  private tumbleArm(): [number, number] {
    const T = this.tumble!, C = this.tumbleCom(), P = T.pts[T.i], c = Math.cos(T.th), sn = Math.sin(T.th);
    return [(C[0] - P[0]) * c - (C[1] - P[1]) * sn, (C[0] - P[0]) * sn + (C[1] - P[1]) * c + P[2]];
  }

  /** neuen Bodenkontakt suchen: Stoß um den neuen Berührpunkt (Drall bleibt erhalten), dann ggf. zurück auf die Räder */
  private settleTumble(): void {
    const T = this.tumble!, st = this.state, k2 = 0.1;
    for (let n = 0; n < 3; n++) {
      const j = this.lowestBelow(T.pts, T.i, T.th);
      if (j < 0) break;
      const c = Math.cos(T.th), sn = Math.sin(T.th), P = T.pts[T.i], Q = T.pts[j];
      const ro = this.tumbleArm();
      const qx = (Q[0] - P[0]) * c - (Q[1] - P[1]) * sn;
      T.i = j; T.sp += qx;
      const rn = this.tumbleArm();
      T.w *= (k2 + ro[0] * rn[0] + ro[1] * rn[1]) / (k2 + rn[0] * rn[0] + rn[1] * rn[1]);
    }
    // wieder auf einem Reifen: zurück ins normale Fahren (Manual bzw. nur Vorderrad)
    const back = (T.i === 0 && T.th >= 0 && T.th < 1.2) || (T.i === 1 && T.th <= 0 && T.th > -1.2);
    if (back) {
      // Bezugspunkt wie beim Kippen (Station des Schwerpunkts = Hinterrad-Aufstand + Schwerpunktabstand), damit das Rad
      // beim Aufrichten nicht springt; Körperhöhe gleich in den erlaubten Bereich, bevor der Energie-Wächter wieder greift
      // (sonst hielte er das Hochkommen des Körpers für Scheinenergie und nähme dem Rad den Schwung)
      const p = this.params, wb = p.wheelbase;
      const rear = T.i === 0 ? T.sp : T.sp - wb * Math.cos(T.th);
      this.tumble = null;
      this.limitBody();
      const x = systemCom(st.h, this.bodyShare, p, Math.max(0, -this.shift))[0];
      st.s = this.track.wrap(rear + x);
      st.pitch = T.th; st.pitchRate = T.w;
      this.lockRel = 0; // kommt starr zurück aufs Rad: Fahrer dreht mit, bis das Rad zurückkippt
    }
  }

  private stepTumble(dt: number): void {
    const T = this.tumble!, st = this.state, p = this.params, g = p.g, k2 = 0.1;
    const [rx, rz] = this.tumbleArm();
    const I = k2 + rx * rx + rz * rz, body = T.i >= 2;
    // liegt ein Körperteil (fast) am Boden, kann er sich damit abstützen
    const c = Math.cos(T.th), sn = Math.sin(T.th), P = T.pts[T.i];
    const near = body || T.pts.some((q, j) => j >= 2 && P[2] + (q[0] - P[0]) * sn + (q[1] - P[1]) * c - q[2] < p.pushReach);
    // Schwerkraft um den Berührpunkt; am Boden aufliegend kann er sich mit Gewichtsverlagerung abstützen und hochdrücken
    let acc = (-g * rx) / I;
    if (near) acc -= p.pushUp * this.shift;
    if (body) {
      // Schleifen: der Berührpunkt bremst, der Schwung des Körpers darüber dreht ihn nach vorn
      const dv = Math.min(Math.abs(st.v), p.groundDrag * dt);
      if (dv > 0) acc -= (Math.sign(st.v) * (dv / dt) * rz) / I;
      st.v -= Math.sign(st.v) * dv;
    } else st.v -= g * this.track.at(T.sp).slope * dt;
    T.w += acc * dt;
    // liegt er langsam auf zwei Punkten auf (Rücken und Rad, Kopf und Hintern ...), bleibt er ruhig liegen,
    // statt bei jedem Schritt zwischen beiden Auflagen hin- und herzukippen
    // Drückt er sich dabei ab (Gewicht verlagert), stützt er sich auf die andere Auflage und dreht um diese weiter
    const jr = Math.abs(T.w) < 0.6 ? this.lowestBelow(T.pts, T.i, T.th + T.w * dt) : -1;
    if (jr >= 0) {
      if (near && Math.abs(this.shift) > 0.3 && jr !== T.i) {
        const P0 = T.pts[T.i], Q = T.pts[jr];
        T.sp += (Q[0] - P0[0]) * c - (Q[1] - P0[1]) * sn;
        T.i = jr;
      } else T.w = 0;
    }
    const dth = T.w * dt;
    T.th += dth;
    if (T.th > Math.PI) T.th -= 2 * Math.PI;
    if (T.th <= -Math.PI) T.th += 2 * Math.PI;
    // rund (Reifen, Kopf, Rücken) rollt es ab: nase hoch = rückwärts
    T.sp = this.track.wrap(T.sp + st.v * dt - T.pts[T.i][2] * dth);
    st.normal = this.mass * g; st.hd = 0; st.legPower = 0; st.grip = 0;
    this.tailDown = near ? 1 : 0;
    this.settleTumble();
    if (this.tumble) st.s = this.track.wrap(this.tumble.sp + this.tumbleArm()[0]);
  }

  /** Lage beim Purzeln fürs Bild: Station und Höhe des Hinterrad-Aufstandspunkts (Ursprung der Rad-Koordinaten), Neigung */
  tumbleView(): { s: number; z: number; th: number } | null {
    const T = this.tumble;
    if (!T) return null;
    const P = T.pts[T.i], c = Math.cos(T.th), sn = Math.sin(T.th);
    return { s: T.sp - (P[0] * c - P[1] * sn), z: this.track.at(T.sp).z + P[2] - (P[0] * sn + P[1] * c), th: T.th };
  }


  /** Höhe des Gesamtschwerpunkts über dem Boden (Rad-Schwerpunkt etwa 0,45 m) */
  private comHeight(): number {
    const p = this.params;
    return (p.bikeMass * p.bike.comZ + p.riderMass * this.state.h) / this.mass;
  }

  /**
   * Kippen des Rads. Am Boden um den Reifen, der noch Kontakt hat: Schwerkraft samt Kurven- und Pumplast (Normalkraft)
   * dreht um diesen Reifen. Das Vorderrad hebt sich nur, wenn der Gesamtschwerpunkt hinter der Hinterachse liegt;
   * dann den Schwerpunkt genau über der Achse halten = Manual.
   * In der Luft: Vorlehnen dreht nach vorn, Zurücklehnen nach hinten.
   */
  private stepPitch(dt: number): void {
    const st = this.state, p = this.params;
    this.tailDown = 0;
    if (st.air) {
      // Ohne Eingabe hält der Fahrer das Rad parallel zum Boden darunter (wie man es instinktiv tut),
      // Vor- oder Zurücklehnen dreht es nach vorn bzw. hinten
      // Zwei Körper in der Luft: Rad und Fahrer zusammen drehen mit dem Schwung vom Absprung weiter (airSys). Dazu dreht
      // der Fahrer das leichte Rad gegenüber seinem Körper (airRel), so weit Arme und Beine reichen (ca. ±0,9 rad):
      // Lenker vordrücken = Front runter, zurückziehen = Front hoch, ohne Eingabe parallel zum Boden darunter
      this.airSys += this.airSysRate * dt;
      const lean = Math.min(1, Math.abs(this.shift)), ground = this.chordPitch(st.s, this.airShare);
      // wie weit das Rad gegen den Körper drehen kann: Front hoch, bis der Lenker an der Brust ist; Front runter, bis Arme
      // oder Beine gestreckt sind (hängt von der Körperhöhe ab: angezogen geht hoch weniger)
      const [relLo, relHi] = this.airRelRange();
      const target = Math.max(relLo, Math.min(relHi, (1 - lean) * (ground - this.airSys) - 0.9 * this.shift));
      const want = Math.max(-p.airRotate, Math.min(p.airRotate, 10 * (target - this.airRel)));
      this.airRelRate += Math.max(-p.airSpinAccel * dt, Math.min(p.airSpinAccel * dt, want - this.airRelRate));
      this.airRel += this.airRelRate * dt;
      if (this.airRel > relHi || this.airRel < relLo) {
        // Anschlag (Lenker an der Brust bzw. Arme gestreckt): der Drall des Rads geht auf beide zusammen über
        const Ib = p.bikeMass * (p.bikeGyration ** 2 + 0.12), Isys = Ib + p.riderMass * 0.35;
        this.airSysRate += (Ib * this.airRelRate) / Isys;
        this.airRelRate = 0;
        this.airRel = Math.max(relLo, Math.min(relHi, this.airRel));
      }
      st.pitch = this.airSys + this.airRel;
      // Reifen nie unter den Boden: berührt einer schon den Boden, während die Radmitte noch in der Luft ist,
      // dreht ihn der Boden mit (das Rad legt sich auf den Reifen, der aufsetzt), statt dass er eintaucht
      {
        const r = this.airShare, wb = p.wheelbase, bz = st.air.z - (p.riderMass / this.mass) * st.h;
        let lo = -Infinity, hi = Infinity;
        for (const x of [-(1 - r) * wb, r * wb]) {
          if (Math.abs(x) < 0.05) continue;
          const need = (this.track.at(st.s + x).z - bz) / x; // x·tanθ ≥ z − bz
          if (x > 0) lo = Math.max(lo, need); else hi = Math.min(hi, need);
        }
        const t = Math.tan(st.pitch);
        // deutlich schief (Front hoch bzw. runter) und der tiefere Reifen berührt: das ist die Landung auf diesem Rad,
        // nicht ein Hinlegen des Rads in der Luft (sonst klappte es vor dem Aufsetzen waagerecht)
        const tilt = st.pitch - this.chordPitch(st.s, r);
        this.wheelTouch = lo <= hi && ((t > hi && tilt > 0.08) || (t < lo && tilt < -0.08));
        if (lo <= hi && (t < lo || t > hi)) {
          const th = Math.atan(t < lo ? lo : hi), into = t < lo ? this.airRelRate + this.airSysRate < 0 : this.airRelRate + this.airSysRate > 0;
          this.airRel = th - this.airSys;
          if (into) {
            const Ib = p.bikeMass * (p.bikeGyration ** 2 + 0.12), Isys = Ib + p.riderMass * 0.35;
            this.airSysRate += (Ib * this.airRelRate) / Isys;
            this.airRelRate = 0;
          }
          st.pitch = th;
        }
      }
      st.pitchRate = this.airSysRate + this.airRelRate;
      return;
    }
    // Zwei Körper: das Rad kippt allein um den Reifen am Boden, der Fahrer kippt NICHT mit, er steht mit seinem
    // Schwerpunkt (aus den Körperteilen) dort, wo Lastverteilung und Höhe ihn hinstellen. Er wirkt nur über Kräfte:
    //  - sein Gewicht samt Pumplast (Beine) drückt dort, wo sein Schwerpunkt steht: hinter dem Reifen hebt das die Front
    //  - beschleunigt er waagerecht, schiebt bzw. zieht er am Rad, das dabei auch rollt: dreht nur, soweit die Kraft
    //    über bzw. unter dem Rad-Schwerpunkt angreift. Abfangen einer Rückwärtsbewegung über die Arme (hoch am Lenker,
    //    reißt die Front hoch), sonst über die Füße (an den Pedalen, knapp unter dem Rad-Schwerpunkt: kaum Drehung)
    //  - reichen Arme oder Beine nicht mehr (Rad weiter gekippt, als er hinterher kann), reißt das Rad ihn mit:
    //    ab da drehen beide starr zusammen (lockRel = Neigung des Rads gegenüber dem Fahrer), bis es wieder zurückkippt
    const mr = p.riderMass, mb = p.bikeMass, B = p.bike, wb = p.wheelbase, R = B.wheelR;
    const reach = Math.max(0, -this.shift), [xr0, zr0] = riderCom(st.h, this.bodyShare, p, reach);
    const N = Math.max(0, st.normal), gl = this.gLoad;
    const Fr = Math.max(0, N - mb * gl), Fb = mb * gl;
    // Waagerechte Körperbewegung stützt sich über die Füße am Rad ab (Pedale knapp unter dem Rad-Schwerpunkt: kaum Drehung).
    // Reißen am Lenker beim Abfangen einer Rückwärtsbewegung gibt es nicht mehr (Jannik: machte nur Probleme)
    const tLim = p.catchTorque + (p.armTorque - p.catchTorque) * this.effort;
    // Schieben/Ziehen an den Pedalen braucht Druck auf den Füßen: lässt er die Beine locker (Tiefgehen), rutscht er
    // über die Pedale, statt das Rad zu drehen (sonst hob ein schnelles Hocken + Zurücklehnen die Front, Jannik)
    const footGrip = Math.max(0, Math.min(1, st.legForce / (mr * p.g)));
    const tH = footGrip * Math.max(-tLim, Math.min(tLim, mr * this.riderAx * (B.bb[1] - B.comZ)));
    // Hochreißen (Bunny Hop, 1. Teil): steht er explosiv auf und bleibt dabei mit gestreckten Armen hinten, reichen Arme
    // und Beine bei flachem Rad nicht mehr bis Lenker und Pedale: er zieht die Front mit hoch (Pedale und Lenker kommen
    // dabei zu ihm), statt nach vorn zu rutschen.
    // Langsames Aufstehen (ohne Kraft in den Beinen) lässt das Rad dagegen unter ihm nach hinten rollen.
    let tArm = 0;
    // nur solange er hinten bleiben WILL: lässt er den Stick los (zurück zur Mitte), ist das kein Hochreißen
    const sw = Math.min(this.shift, this.shiftWant);
    // nur wer den Stick ganz nach oben reißt: Loslassen beider Sticks (Rückfedern zur Mitte) ist kein Hochreißen (Jannik, Video 12.35)
    if (sw < 0 && this.effort > 0 && this.fullUp && st.pitch >= 0) {
      const rWant = p.rearShare + -sw * (p.rearShareMax - p.rearShare);
      const ex = limbExcess(st.h, rWant, Math.max(0, st.pitch), p, true), e = Math.max(ex.arm, ex.leg);
      // ist die Front schon weit oben (ab ca. 35°), zieht er nicht weiter: sonst überschlägt er sich
      if (e > 0) tArm = Math.min(p.armTorque, p.armStiffness * e) * this.effort * Math.min(1, -sw) * Math.max(0, 1 - st.pitch / 0.6);
    }
    // Lenker wegdrücken (Front runter): wie das Hochreißen, über die Arme gegen den an den Pedalen abgestützten Körper
    if (Number.isNaN(this.lockRel) && st.pitch > 0) tArm -= p.armTorque * this.pushOver;
    const bx = wb / 2, bz = B.comZ, Ib = mb * (p.bikeGyration ** 2 + bx * bx + bz * bz);
    // Fahrer-Schwerpunkt vom Aufstandspunkt des Drehreifens aus, um rr mit dem Rad mitgedreht (um dessen Achse)
    const riderAt = (front: boolean, rr: number): [number, number] => {
      const px = front ? wb : 0, dx = xr0 - px, dz = zr0 - R, c = Math.cos(rr), sn = Math.sin(rr);
      return [dx * c - dz * sn, R + dx * sn + dz * c];
    };
    // Mit (fast) gestreckten Armen hängt der Fahrer am Lenker: das Rad nimmt ihn beim Kippen über die Arme mit, als
    // würde ein Teil seiner Masse mitdrehen. Mit gebeugten Armen kippt das leichte Rad frei unter ihm.
    const span = this.limbHi - this.limbLo, ext = span > 1e-3 ? Math.max(0, Math.min(1, (this.bodyShare - this.limbLo) / span)) : 1;
    // (nur passiv: reißt er gerade aktiv am Lenker, bestimmt seine Kraft die Drehung)
    const hang = st.pitch > 0 && tArm <= 0 && tH <= 0 ? Math.min(1, Math.max(0, (ext - 0.85) / 0.13)) ** 2 : 0;
    const inertia = (front: boolean, rr: number) => {
      const [x, z] = riderAt(front, rr), Ir = mr * (0.04 + x * x + z * z);
      return Ib + (Number.isNaN(this.lockRel) ? hang * Ir : Ir);
    };
    // Gewicht und Bodenkraft kippen Rad UND Fahrer: steht er auf den Pedalen und hält den Lenker, muss sein Körper
    // mit, wenn das Rad kippt (Füße und Hände gehen mit). Ganz starr ist er nicht (Knie, Hüfte, Arme geben nach),
    // darum zählt seine Trägheit zu einem Teil (manualCoupling). Sonst kippte das leichte Rad allein unter seinem
    // Gewicht viel zu schnell (Manual nicht zu halten). Reißen/Drücken am Lenker (innere Kräfte) dreht dagegen nur das Rad.
    const extInertia = (front: boolean, rr: number) => {
      const [x, z] = riderAt(front, rr), Ir = mr * (0.04 + x * x + z * z);
      return Math.max(inertia(front, rr), Ib + p.manualCoupling * Ir);
    };
    const torqueExt = (front: boolean, a: number, rr: number) => {
      const px = front ? wb : 0, c = Math.cos(a), sn = Math.sin(a);
      const xb = (bx - px) * c - (bz - R) * sn; // Rad-Schwerpunkt waagerecht vom Drehpunkt (dreht mit dem Rad)
      return -riderAt(front, rr)[0] * Fr - xb * Fb;
    };
    const torqueInt = (front: boolean) => tH + (front ? 0 : tArm);
    // Drehmoment um den Hinter- bzw. Vorderreifen bei Neigung a
    const torque = (front: boolean, a: number, rr: number) => torqueExt(front, a, rr) + torqueInt(front);
    const accel = (front: boolean, a: number, rr: number) => torqueExt(front, a, rr) / extInertia(front, rr) + torqueInt(front) / inertia(front, rr);
    let ph = st.pitch, w = st.pitchRate;
    const rrOf = (a: number) => (Number.isNaN(this.lockRel) ? 0 : a - this.lockRel);
    if (ph === 0) {
      this.lockRel = NaN;
      // beide Räder am Boden: ein Rad hebt sich nur, wenn das Moment um den anderen Reifen dorthin dreht
      const tr = torque(false, 0, 0), tf = torque(true, 0, 0);
      if (tr > 0) w = accel(false, 0, 0) * dt;
      else if (tf < 0) { this.lockRel = 0; w = (tf * dt) / inertia(true, 0); } // nur Vorderrad: Fahrer kippt mit (selten)
      else return;
    } else {
      w += accel(ph < 0, ph, rrOf(ph)) * dt;
    }
    const prev = ph;
    ph += w * dt;
    if (st.pitch >= 0 && ph < 0 && st.pitch !== 0) { ph = 0; w = 0; } // Vorderrad setzt auf
    if (st.pitch <= 0 && ph > 0 && st.pitch !== 0) { ph = 0; w = 0; } // Hinterrad setzt auf
    if (ph > 0) {
      // wieder zurückgekippt oder Arme gebeugt (Stick vor): Fahrer frei
      if (!Number.isNaN(this.lockRel) && (ph <= this.lockRel || this.shiftWant > this.shift + 0.15)) this.lockRel = NaN;
      // hängt er mit gestreckten Armen hinten (Stick zurück gehalten) und reißt nicht gerade, nimmt das Rad ihn mit
      else if (Number.isNaN(this.lockRel) && w > 0 && (!this.limbsFit(ph) || (hang >= 1 && this.shiftWant <= this.shift + 0.05))) {
        // Arme/Beine am Anschlag: der Fahrer wird mitgerissen, der Drall verteilt sich auf beide
        this.lockRel = prev;
        w = (Ib * w) / inertia(false, ph - prev);
      }
    }
    const rr = rrOf(ph);
    // Kippt das Rad so weit, dass Fahrer oder Rad (Hintern, Hände, Kopf, Reifenrand) den Boden berühren,
    // purzelt alles zusammen weiter (der Fahrer hält sich fest, kein Sturz)
    if (ph !== 0) {
      // Umrisspunkte des Fahrers stehen gegenüber dem Rad um (ph − rr) zurückgedreht
      const piv = ph > 0 ? 0 : 1, pts = this.bodyPoints(), A = pts[piv], c0 = Math.cos(ph - rr), s0 = Math.sin(ph - rr);
      for (let j = 3; j < pts.length; j++) {
        const dx = pts[j][0] - A[0], dz = pts[j][1] - A[1];
        pts[j] = [A[0] + dx * c0 + dz * s0, A[1] - dx * s0 + dz * c0, pts[j][2]];
      }
      if (this.lowestBelow(pts, piv, ph) >= 0) {
        const rear = st.s - systemCom(st.h, this.bodyShare, p, reach)[0];
        // ab jetzt dreht alles zusammen: Drall um den Drehpunkt bleibt (Rad, ggf. mitgerissener Fahrer, und der Fahrer,
        // der sich gegenüber dem Drehpunkt bewegt), verteilt auf Rad und Fahrer zusammen
        const front = piv === 1, [rx, rz] = riderAt(front, rr), px = front ? wb : 0;
        const [cx, cz] = systemCom(st.h, this.bodyShare, p, reach);
        const L = inertia(front, rr) * w + (Number.isNaN(this.lockRel) ? mr * (rx * st.hd - rz * this.riderVx) : 0);
        const Isys = this.mass * (0.1 + (cx - px) ** 2 + cz * cz);
        this.lockRel = NaN;
        this.tumble = { pts, i: piv, th: ph, w: L / Isys, sp: piv === 0 ? rear : rear + wb * Math.cos(ph) };
        this.settleTumble();
        st.pitch = this.tumble ? 0 : st.pitch;
        return;
      }
    }
    // Wechsel der Lastverteilung ausgleichen: der Körper bleibt, wo er ist
    const before = this.groundAt(st.s).z;
    st.pitch = ph;
    st.pitchRate = ph === 0 ? 0 : w;
    st.h -= this.groundAt(st.s).z - before;
    this.limitBody();
  }

  /** Neigung der Linie zwischen den Reifen (rad) */
  chordPitch(s = this.state.s, r = this.bodyShare): number {
    const wb = this.params.wheelbase;
    return Math.atan2(this.track.at(s + r * wb).z - this.track.at(s - (1 - r) * wb).z, wb);
  }

  /** Zielhöhe des Schwerpunkts aus der Eingabe */
  private target(input: RiderInput): number {
    const p = this.params, u = Math.min(1, Math.max(0, input.height));
    const h = p.comLow + (p.comHigh - p.comLow) * u;
    this.legWant = NaN;
    if (!input.legs || this.tumble) return h;
    // Beinstreckung: so weit, wie die Beine bei dieser Stickstellung in der Grundverteilung gestreckt wären
    // (Mitte = Grundhaltung, ganz oben = ganz gerade); dann die Höhe suchen, bei der sie bei der jetzigen Verteilung so lang sind
    // zurückgelehnt zählt, wo er hinwill (Stick), nicht wo ihn die Gliederlänge gerade hält: sonst hielten gestreckte Beine
    // ihn oben, und oben reichen die Arme nicht so weit nach hinten (er käme nie mit dem Po übers Hinterrad)
    // ganz oben = Beine wirklich ganz gerade (die Grundverteilung reicht bei comHigh nicht ganz bis zur vollen Länge)
    const top = Math.max(0, LEG_REACH - this.legExt(p.comHigh, p.rearShare));
    const want = this.legExt(h, p.rearShare) + top * Math.max(0, Math.min(1, (u - NEUTRAL_HEIGHT) / (1 - NEUTRAL_HEIGHT)));
    const rNow = this.state.air ? this.airShare : this.bodyShare;
    // vorgelehnt ebenso, mit der Stickstellung (Jannik: gestreckt von hinten nach vorn blieb er in der Mitte hängen, weil
    // die gestreckten Beine bei der jetzigen Verteilung schon ganz lang waren und die Höhe darum nicht nachgab)
    const r = this.state.air ? rNow
      // (zurück: Ziel etwas vor der jetzigen Verteilung her, so geht die Hüfte auf dem Beinkreis mit, statt erst über
      // gestreckte Beine nach hinten und dann runter; die Verteilung folgt nur so weit, wie die Beine es erlauben)
      : Math.min(this.shift, input.shift ?? 0) < 0 ? Math.max(rNow, Math.min(rNow + (this.legExt(this.state.h, rNow) > want + 0.005 ? 0 : 0.08), p.rearShare - Math.min(this.shift, input.shift ?? 0) * (Math.min(this.shareMax, this.limbHi) - p.rearShare)))
      : (input.shift ?? 0) > 0 ? Math.min(rNow, Math.max(p.rearShareMin, p.rearShare - p.shiftRange * Math.min(1, input.shift ?? 0))) : rNow;
    this.legWant = want;
    if (this.legExt(p.comHigh, r) <= want) return p.comHigh;
    if (this.legExt(p.comLow, r) >= want) return p.comLow;
    let a = p.comLow, b = p.comHigh;
    for (let k = 0; k < 16; k++) { const m = (a + b) / 2; if (this.legExt(m, r) < want) a = m; else b = m; }
    return (a + b) / 2;
  }
  /** Abstand Hüfte–Pedal (das weiter entfernte) bei Höhe h und Lastanteil r, Rad waagerecht */
  private legExt(h: number, r: number): number {
    return limbExcess(h, r, 0, this.params).leg + LEG_REACH;
  }

  /** gewünschte Beschleunigung der Beine (Geschwindigkeitsregler mit Begrenzung) */
  private legAccel(): number {
    const p = this.params, st = this.state;
    const dh = (this.tEff || this.tgtNow) - st.h;
    // nach unten schneller: Beine locker lassen heißt, der Körper fällt fast frei, bis er kurz vor der Zielhöhe abgefangen wird
    const want = dh < 0 ? Math.max(st.air ? -p.tuckSpeed : -p.maxDropSpeed, p.legResponse * 2 * dh) : Math.min(p.maxLegSpeed, p.legResponse * dh);
    return 4 * p.legResponse * (want - st.hd);
  }

  /** Beinkraft begrenzen. Am Boden drücken die Beine nur (tief gehen = Kraft wegnehmen); in der Luft kann man das Rad auch anziehen */
  private clampLeg(F: number, air = false): number {
    const p = this.params, W = p.riderMass * p.g;
    // beim Strecken gibt die Vorspannung zusätzliche Kraft
    const boost = !air && this.state.hd >= 0 ? 1 + p.preloadForce * this.preload : 1;
    return Math.max(air ? -(p.maxPullForce + p.handPull * this.effortDown) * W : 0, Math.min(p.maxLegForce * boost * W, F));
  }

  /**
   * Kurvenlast je kg im Anlieger: Zusatzlast senkrecht zur Fahrfläche und Seitenkraftbedarf.
   * Die Flächennormale ist um den Querneigungswinkel β zur Kurveninnenseite gekippt; die nötige Kraft
   * (Fliehkraft a_lat waagerecht, Schwerkraft g senkrecht) teilt sich in Normal- und Seitenanteil.
   */
  private groundLoad(cosT: number, v: number, kappaH: number, bank: number): { gn: number; lat: number } {
    const g = this.params.g, aLat = v * v * kappaH, cb = Math.cos(bank), sb = Math.sin(bank);
    return { gn: cosT * (g * cb - aLat * sb), lat: aLat * cb + g * sb };
  }

  private stepGround(dt: number): void {
    const st = this.state, p = this.params;
    const mr = p.riderMass, mb = p.bikeMass, M = mr + mb, g = p.g;
    const pt = this.groundAt(st.s);
    const cosT = 1 / Math.sqrt(1 + pt.slope * pt.slope), sinT = pt.slope * cosT, k = pt.kappaV, v = st.v;
    const { gn, lat } = this.groundLoad(cosT, v, pt.kappaH, pt.bank);
    const sgn = Math.sign(v), drag = 0.5 * p.airDensity * p.cdA * v * v;

    // Rollreibung hängt an der Normalkraft, die hängt an der Beinkraft: mit der Last vom letzten Schritt rechnen
    const rolling = p.crr * Math.max(0, st.normal);
    const latForce = Math.abs(lat) * M, grip = latForce / Math.max(1e-6, p.mu * Math.max(0, st.normal));
    const slideLoss = grip > 1 ? (latForce - p.mu * Math.max(0, st.normal)) * 0.3 : 0; // ein Teil der überschüssigen Seitenkraft bremst (Rutschen kostet Tempo)
    const loss = sgn * (rolling + drag + slideLoss);

    // m_r ḧ (1 − (m_r/M) sin²θ) = F − m_r g − m_r v² κ cosθ + m_r sinθ (M g sinθ + Verluste) / M
    const red = 1 - (mr / M) * sinT * sinT;
    // Gewicht des Fahrers entlang seiner Beine: im Anlieger trägt die Fläche nur den Anteil quer zu ihr (gn); mit vollem g
    // fiel er beim Lockerlassen schneller, als das Rad Last verliert, und hob es im Stand im Anlieger vom Boden (Jannik, Videos 12.35/12.47)
    const gV = gn / cosT;
    const rest = -mr * gV - mr * v * v * k * cosT + (mr * sinT * (M * g * sinT + loss)) / M;
    // Beinkraft: so viel, wie für die gewünschte Bewegung nötig ist, begrenzt auf das, was Beine können
    let F = this.clampLeg(mr * this.legAccel() * red - rest);
    let pulled = false;
    // Tiefgehen: Beine ganz locker und sich am Lenker zum Rad runterziehen. Das geht schneller als freier Fall,
    // aber nur so weit, dass das Rad gerade noch Bodenkontakt behält
    // (nicht auf einem Rad: im Manual hält die Last auf dem Hinterrad das Gleichgewicht, Ziehen nähme ihm die Schwerkraft)
    if (F === 0 && this.tgtNow < st.h && st.pitch === 0) {
      // Mitten im Absprung wieder runter: der Körper fliegt noch nach oben, Arme und Beine ziehen das Rad hinterher (Hop mit Anziehen)
      // (nur wenn er den Stick wirklich runter nimmt: vorgelehnt liegt die Zielhöhe gestreckter Beine unter dem Schwung
      // des Aufstehens, das löste sonst bei jedem Schritt Abheben + Aufsetzen aus, Jannik Video 12.47)
      if (this.effort > 0.2 && st.hd > 0.3 && this.uPeak - this.uNow > 0.05) {
        // der Ruck nach unten setzt den Schwung der Beine ins Rad um, auch wenn sie noch nicht ganz gestreckt sind
        const sp = this.popLimit();
        if ((mr / M) * sp > 0.5) {
          st.hd = sp;
          this.takeOff(pt.s, pt.z, sinT, cosT);
          this.stepAir(dt);
          return;
        }
      }
      // Restlast 10 % des Gewichts; bei einem Ruck nach unten zieht er sich am Lenker runter und hebt das Rad dabei
      // kurz etwas an (rechnerisch Last unter null, das Rad bleibt aber in der Spur)
      pulled = true;
      // Rad zu sich ziehen (crestPull) nur, wenn er mit dem linken Stick runter will: lehnt er sich bloß zurück und die Hüfte
      // sinkt dabei, bleibt Last auf den Rädern (sonst hob das Rad im Stand ab und kippte in den Manual, Jannik)
      const stickDown = Math.max(0, Math.min(1, (this.uPeak - this.uNow) / 0.2));
      const hddMin = ((0.1 - p.crestPull * stickDown - p.pullDown * this.effortDown) * M * g - M * (gn + v * v * k)) / (mr * cosT);
      const Fmin = Math.max(-(p.maxPullForce + p.handPull * this.effortDown) * mr * g, hddMin * mr * red - rest);
      F = Math.max(Fmin, Math.min(0, mr * this.legAccel() * red - rest));
    }
    let hdd = (F + rest) / (mr * red);
    // ganz unten (Hocke am Anschlag, Hintern auf dem Sattel, Brust am Lenker) stützt sich der Körper am Rad ab:
    // dann trägt das Rad sein Gewicht, statt dass er rechnerisch frei fällt
    if (hdd < 0 && st.hd <= 0 && st.h <= Math.max(p.comLow, this.minHeightFor()) + 1e-6) { hdd = 0; F = -rest; }
    // Beine drücken nur, am Boden ziehen sie das Rad nicht hoch: bremst er ein Aufrichten ab (Stick zurück zur Mitte), fliegt
    // der Körper notfalls etwas weiter, statt das Rad vom Boden zu reißen. Abheben nur beim ganzen Strecken (Schweinehopp)
    if (!pulled && !this.fullUp && gn + v * v * k > 0) hdd = Math.max(hdd, -(M * (gn + v * v * k)) / (mr * cosT));
    const acc = (-M * g * sinT - loss - mr * hdd * sinT) / M;
    // Normalkraft: Schwerkraft samt Kurvenlast im Anlieger, Krümmung der Linie, Druck aus den Beinen
    this.gLoad = gn + v * v * k;
    let N = M * (gn + v * v * k) + mr * hdd * cosT;
    if (pulled && N < 0) N = 0;
    if (N < 0 && N >= -1e-6 * M * g) N = 0;
    st.legForce = F;
    st.normal = N;
    st.grip = grip;
    st.sliding = grip > 1;


    if (N < -1e-6 * M * g) {
      this.takeOff(pt.s, pt.z, sinT, cosT);
      this.stepAir(dt);
      return;
    }

    st.hd += hdd * dt;
    st.h += st.hd * dt;
    // Beine schlagen gestreckt in den Anschlag: der Schwung des Körpers reißt das Rad mit (Schweinehopp)
    if (st.hd <= 0) this.lowPoint = st.h;
    // Abfangen lädt die Vorspannung (Bremsleistung der Beine je Körpergewicht), sie verfliegt mit preloadDecay
    if (st.hd < 0 && F > 0) this.preload += (F * -st.hd * dt) / (mr * g * p.preloadWork);
    this.preload = Math.min(1, this.preload * Math.exp(-dt / p.preloadDecay));
    // Absprung nur so stark, wie die Vorspannung erlaubt: aus halber Höhe kaum, aus der Hocke voll
    const popSpeed = Math.min(st.hd, this.popLimit());
    const pop = st.h > this.bodyHigh && st.hd > 0 ? (mr / M) * popSpeed : 0;
    this.limitBody();
    st.legPower = F * st.hd;
    st.work.legs += F * st.hd * dt;
    const ds = Math.abs(v) * dt;
    st.work.rolling += rolling * ds;
    st.work.air += drag * ds;
    st.work.slide += slideLoss * ds;

    st.v = v + acc * dt;
    // Fahrer liegt am Boden auf: schleift (bremst bis zum Stillstand, nie rückwärts beschleunigend)
    this.moveAlong(st.v * cosT * dt);
    if (pop > 0.5) { // nur bei ruckartigem Aufstehen und spürbarem Schwung, sonst fängt der Boden ihn ab
      const q = this.groundAt(st.s), c = 1 / Math.sqrt(1 + q.slope * q.slope);
      st.hd = popSpeed;
      this.takeOff(q.s, q.z, q.slope * c, c); // Schwerpunkt fliegt mit v·sinθ + (m_r/M)·ḣ
      st.hd = 0;
      st.h = this.bodyHigh;
    }
  }

  /**
   * größte Streckgeschwindigkeit, die beim Absprung ins Rad geht: hängt am Ruck des Sticks (effort), am Hubweg
   * seit dem tiefsten Punkt und an der Vorspannung aus dem Ausholen
   */
  private popLimit(): number {
    const p = this.params;
    const stroke = Math.max(0, Math.min(1, (p.comHigh - this.lowPoint) / (p.comHigh - p.comLow)));
    if (!this.fullUp) return 0; // abspringen will nur, wer den Stick ganz nach oben reißt
    // ganz nach hinten gelehnt geht kein Hop: die Beine schieben dann nur das Rad nach vorn weg.
    // Wer beim Strecken nach vorn zum Lenker kommt (Stick zurück zur Mitte oder nach vorn), springt voll.
    // Steht das Vorderrad schon hoch (Bunny Hop), schieben die Beine senkrecht vom Hinterrad weg: voller Absprung
    const lean = this.state.pitch > 0.1 ? 1 : Math.max(0, Math.min(1, 1 + this.shift));
    return lean * this.effort * p.popSpeed * Math.pow(stroke, p.popExponent) * (p.popStatic + (1 - p.popStatic) * this.preload);
  }

  /** Anteil des Gewichts auf dem Hinterrad jetzt: je tiefer er hockt, desto weiter hinten */
  /** Lastanteil hinten: auf einem Rad (Manual) trägt eins alles */
  get rearShare(): number {
    if (this.state.air) return this.airShare;
    return this.loadShare(this.shift);
  }
  private loadShare(shift: number): number {
    const ph = this.state.pitch;
    return ph > 0 ? 1 : ph < 0 ? 0 : this.shareFor(shift);
  }

  /** wo der Körper zwischen den Rädern steht (0 = über dem Vorderrad, 1 = über dem Hinterrad), fürs Bild */
  get bodyShare(): number {
    // in der Luft bleibt das Rad unter dem Körper, wo es beim Abheben war (Anziehen ändert nur den Abstand)
    return this.state.air ? this.airShare : this.shareFor(this.shift);
  }
  private airShare = 0.6;
  /** Last je kg am Boden ohne Beinarbeit (Schwerkraft samt Kurven- und Wellenlast), fürs Kippen */
  private gLoad = 9.81;
  /** Fahrer liegt bzw. rollt am Boden: ≠ 0 */
  tailDown = 0;

  /** Lastanteil hinten: nur die Verlagerung vom Stick verschiebt ihn, die Höhe nicht (Höhe = rein senkrecht) */
  private shareFor(shift: number): number {
    const p = this.params;
    // zurück: Stick ganz hinten = Arme ganz gestreckt (so weit, wie sie bei der Höhe und Neigung des Rads reichen)
    const want = shift < 0
      ? p.rearShare + -shift * Math.max(0, Math.min(this.shareMax, this.limbHi) - p.rearShare)
      : Math.max(p.rearShareMin, p.rearShare - p.shiftRange * shift);
    // Arme und Beine reichen nur so weit (gestreckt): bei der aktuellen Höhe und Steigung
    return Math.max(this.limbLo, Math.min(this.limbHi, want));
  }
  private limbLo = 0;
  private shareMax = 1.1;
  /** Neigung des Rads gegenüber dem Fahrer, ab der er mitgerissen wurde (NaN = Fahrer kippt nicht mit) */
  private lockRel = NaN;
  /** wie weit der Fahrer mit dem Rad mitgedreht ist (fürs Bild): im Manual meist 0, er steht frei hinter dem Rad */
  get riderTilt(): number {
    const st = this.state;
    if (this.tumble) return st.pitch;
    if (st.air) return this.airSys; // Neigung des Fahrers in der Luft (absolut)
    return Number.isNaN(this.lockRel) ? 0 : st.pitch - this.lockRel;
  }
  /** passt der Fahrer bei dieser Höhe mit irgendeiner Lastverteilung an das um ph hochgekippte Rad (Arme, Beine)? */
  /** Luft: Bereich der Neigung des Rads gegenüber dem Fahrer, in dem Lenker und Pedale erreichbar sind (rad) */
  private airRelRange(): [number, number] {
    const p = this.params, h = this.state.h, r = this.airShare;
    const fitsUp = (a: number) => { const e = limbExcess(h, r, a, p, false, true); return e.armShort <= 0 && e.legShort <= 0; };
    const fitsDown = (a: number) => { const e = limbExcess(h, r, a, p); return e.arm <= 0.02 && e.leg <= 0.02; };
    let hi = 0, lo = 0;
    for (let a = 0.05; a <= 0.9 + 1e-9 && fitsUp(a); a += 0.05) hi = a;
    for (let a = -0.05; a >= -0.9 - 1e-9 && fitsDown(a); a -= 0.05) lo = a;
    return [lo, hi];
  }
  private limbsFit(ph: number): boolean {
    const p = this.params, h = this.state.h;
    // nur Lastverteilungen, die er von seiner jetzigen aus sofort erreicht (er kann nicht springen)
    const r0 = this.bodyShare, lo = Math.max(p.rearShareMin, r0 - 0.1), hi = Math.min(p.rearShareManual, r0 + 0.1);
    for (let r = lo; r <= hi + 1e-9; r += 0.025) {
      const e = limbExcess(h, r, ph, p, true, true);
      if (e.arm <= 0 && e.leg <= 0 && e.legShort <= 0 && e.armShort <= 0) return true;
    }
    return false;
  }
  private tgtNow = 0;
  private wheelTouch = false;
  private backSpeed = 0;
  private shiftWant = 0;
  private pushOver = 0;
  /** Luft: Drehung von Rad und Fahrer zusammen (Schwung) und des Rads gegenüber dem Fahrer */
  private airSys = 0;
  private airSysRate = 0;
  private airRel = 0;
  private airRelRate = 0;
  private limbHi = 2;
  /** Beinsteuerung: wie weit zurück er mit Stick ganz hinten käme (Endstellung der Rücklage), NaN = unbekannt */
  private backEndShare = NaN;
  /** Endstellung der Rücklage (Lastanteil), fürs Bild */
  get backShareEnd(): number { return this.backEndShare; }

  /**
   * Oberkörperneigung in der Endstellung der Rücklage (Stick ganz zurück, Beine wie jetzt am linken Stick), fürs Bild:
   * auf dem Weg dorthin neigt sich der Oberkörper stetig von der Grundhaltung zu dieser hin (Jannik). NaN = keine.
   */
  backEndTilt(tiltU?: number): number {
    const st = this.state, p = this.params;
    if (st.air || this.tumble || st.pitch !== 0 || Number.isNaN(this.legWant) || Number.isNaN(this.backEndShare)) return NaN;
    const r = this.backEndShare;
    let hEnd: number;
    if (this.legExt(p.comHigh, r) <= this.legWant) hEnd = p.comHigh;
    else if (this.legExt(p.comLow, r) >= this.legWant) hEnd = p.comLow;
    else {
      let a = p.comLow, b = p.comHigh;
      for (let k = 0; k < 16; k++) { const m = (a + b) / 2; if (this.legExt(m, r) < this.legWant) a = m; else b = m; }
      hEnd = (a + b) / 2;
    }
    return riderPose(hEnd, r, p, tiltU, { hand: bikeGrips(r, 0, p.bike).hand, reach: 1, headLimit: true }).tilt;
  }
  private limbMaxH = Infinity;
  /** größte Höhe: Beine ganz gestreckt (auf Steigungen bzw. mit Verlagerung reichen sie nicht ganz so hoch) */
  get bodyHigh(): number { return Math.min(this.params.comHigh, this.limbMaxH); }

  /**
   * Grenzen aus Arm- und Beinlänge für diesen Schritt: Bereich der Lastverteilung, in dem Hände und Füße bei der aktuellen
   * Höhe noch Lenker und Pedale erreichen, und die größte Höhe, bei der die Beine bei der aktuellen Verteilung reichen.
   */
  private updateLimbLimits(dt = 0): void {
    const st = this.state, p = this.params;
    if (this.tumble) { this.limbLo = 0; this.limbHi = 2; this.limbMaxH = Infinity; return; }
    // Steigung bewusst nicht eingerechnet: sonst pumpt die Strecke über die Grenzen von selbst (Beine strecken sich in jeder
    // Senke, die Verlagerung folgt dem Gelände und reißt am Lenker). Das Bild gleicht Steigungen mit der Haltung aus.
    // Ausnahme Manual: kippt das Rad um den Hinterreifen hoch, kommt der Lenker zum Fahrer, er kann gestreckt weit hinten stehen
    // erst wenn die Front wirklich oben ist (ein Wackeln von 1° öffnet nicht die Grenzen fürs Manual)
    const phi = !st.air && st.pitch > 0.02 ? st.pitch - this.riderTilt : 0;
    // zurück nur so weit, wie Arme und Beine reichen (Jannik), dazu hält der Hintern Abstand zu Sattel und Hinterreifen
    const ok = (h: number, r: number) => { const e = limbExcess(h, r, phi, p, phi > 0); return e.arm <= 0.01 && e.leg <= 0; };
    const rMax = this.shareMax = phi > 0 ? p.rearShareManual : p.rearShareMax;
    let lo = NaN, hi = NaN;
    for (let r = p.rearShareMin; r <= rMax + 1e-9; r += 0.02) if (ok(st.h, r)) { if (Number.isNaN(lo)) lo = r; hi = r; }
    if (Number.isNaN(lo)) { this.limbLo = this.limbHi = p.rearShare; }
    else {
      // Ränder genauer
      let a = Math.max(p.rearShareMin, lo - 0.02), b = lo;
      if (lo > p.rearShareMin) for (let k = 0; k < 8; k++) { const m = (a + b) / 2; if (ok(st.h, m)) b = m; else a = m; }
      this.limbLo = b;
      a = hi; b = Math.min(rMax, hi + 0.02);
      if (hi < rMax) for (let k = 0; k < 8; k++) { const m = (a + b) / 2; if (ok(st.h, m)) a = m; else b = m; }
      this.limbHi = a;
    }
    // will er tiefer, als Brust und Kopf bei dieser Vorlage am Lenker vorbeipassen, weicht das Gewicht so weit nach hinten
    // aus, bis es passt (sonst blieb er vorgelehnt oben hängen, statt in die Hocke zu gehen)
    if (!st.air && phi === 0 && this.tgtNow < st.h && this.minHeightFor(this.limbLo) > Math.max(this.tgtNow, p.comLow) + 1e-3) {
      const want = Math.max(this.tgtNow, p.comLow, this.minHeightFor(Math.min(this.limbHi, p.rearShare)));
      let a = this.limbLo, b = Math.max(this.limbLo, Math.min(this.limbHi, p.rearShare));
      for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (this.minHeightFor(m) > want + 1e-3) a = m; else b = m; }
      this.limbLo = b;
    }
    // Beinsteuerung auf beiden Rädern: zurück geht die Hüfte auf dem Kreis um die Pedale (Beinlänge vom Stick), bis die
    // Arme gestreckt sind oder der Hintern an Sattel bzw. Hinterreifen stößt (nicht bei der jetzigen Höhe gerechnet,
    // sonst hielten gestreckte Beine ihn oben)
    if (!Number.isNaN(this.legWant) && !st.air && phi === 0) {
      this.limbHi = Math.max(p.rearShare, this.backLimit(this.legWant));
      this.backEndShare = this.limbHi;
      // wird die Grenze enger (Schwung vorbei, Beine gebeugt), schieben ihn die Beine zügig, aber nicht ruckartig nach vorn
      if (!Number.isNaN(this.limbHiPrev) && this.limbHi < this.limbHiPrev - 1.5 * dt) this.limbHi = this.limbHiPrev - 1.5 * dt;
    }
    this.limbHiPrev = this.limbHi;
    // Aufstehen hat Vorrang: die Beine begrenzen die Höhe nur so, wie es auch bei mittiger Lastverteilung nötig wäre
    // (Steigung). Wer zurückgelehnt aufsteht, wird dabei über das Rad nach vorn geschoben (Verteilung oben begrenzt).
    const r = p.rearShare;
    if (limbExcess(p.comHigh, r, 0, p).leg <= 0) this.limbMaxH = Infinity;
    else {
      let a = p.comLow, b = p.comHigh;
      for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (limbExcess(m, r, 0, p).leg <= 0) a = m; else b = m; }
      this.limbMaxH = a;
    }
  }

  /**
   * Strecke unter dem Schwerpunkt. Der Rahmen liegt auf beiden Reifen; unter dem Schwerpunkt ist er
   * r·Hinterrad + (1 − r)·Vorderrad hoch. So drückt jedes Rad mit seinem Lastanteil auf seine eigene Steigung.
   */
  groundAt(s: number, r = this.rearShare): TrackPoint {
    const wb = this.params.wheelbase, tr = this.track;
    if (wb <= 0) return tr.at(s);
    const a = tr.at(s - (1 - r) * wb), b = tr.at(s + r * wb), c = tr.at(s);
    const mix = (x: number, y: number) => r * x + (1 - r) * y;
    return { ...c, z: mix(a.z, b.z), slope: mix(a.slope, b.slope), kappaV: mix(a.kappaV, b.kappaV) };
  }

  /** Wunsch-Beinlänge aus dem Stick (Beinsteuerung), sonst NaN */
  private legWant = NaN;
  private backCache = new Map<number, number>();
  /** Höhe, bei der die Beine bei Lastanteil r die Länge leg haben (Hintern nicht in Sattel oder Reifen) */
  private heightForLeg(leg: number, r: number): number {
    const p = this.params;
    let a = p.comLow, b = p.comHigh;
    if (this.legExt(b, r) <= leg) a = b;
    else if (this.legExt(a, r) < leg) {
      for (let k = 0; k < 16; k++) { const m = (a + b) / 2; if (this.legExt(m, r) < leg) a = m; else b = m; }
    }
    return Math.max(a, this.minHeightFor(r));
  }
  /**
   * größter Lastanteil hinten bei Beinlänge leg: die Hüfte bleibt auf dem Kreis um die Pedale (Beine nicht länger als
   * gewollt), bis die Arme gestreckt sind (Oberkörper so flach wie möglich) oder der Hintern auf Sattel bzw. Reifen trifft
   * und die Beine sich strecken müssten
   */
  private backLimit(leg: number): number {
    const key = Math.round(leg * 200), hit = this.backCache.get(key);
    if (hit !== undefined) return hit;
    const p = this.params, L = key / 200;
    const ok = (r: number) => { const e = limbExcess(this.heightForLeg(L, r), r, 0, p); return e.arm <= 0.01 && e.leg <= L - LEG_REACH + 0.005; };
    let lo = p.rearShare, hi = p.rearShareMax;
    if (ok(hi)) lo = hi;
    else {
      for (let r = p.rearShare + 0.02; r < hi; r += 0.02) { if (ok(r)) lo = r; else { hi = r; break; } }
      for (let k = 0; k < 8; k++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
    }
    this.backCache.set(key, lo);
    return lo;
  }

  /** Körper kann nicht tiefer als ganz gebeugt und nicht höher als ganz gestreckt */
  /** tiefste Höhe, bei der Brust und Kopf bei Lastanteil r noch über Lenker und Oberrohr passen */
  minHeightFor(r = this.bodyShare): number {
    const t = this.minHTable, x = Math.max(0, Math.min(t.length - 1.001, r * 100)), i = Math.floor(x);
    return t[i] + (t[i + 1] - t[i]) * (x - i);
  }
  private minHTable: number[];

  private limitBody(): void {
    const st = this.state, p = this.params;
    // Brust und Kopf stoßen bei Vorlage an Lenker und Oberrohr
    const low = Math.max(st.air ? Math.max(p.comLow, this.airLow) : p.comLow, this.tumble ? 0 : this.minHeightFor());
    if (st.h < low) { st.h = low; if (st.hd < 0) st.hd = 0; }
    const high = Math.max(low, this.bodyHigh); // Beine ganz gestreckt
    if (st.h > high) { st.h = high; if (st.hd > 0) st.hd = 0; }
  }

  private moveAlong(dx: number): void {
    const st = this.state, tr = this.track;
    st.dist += Math.abs(dx);
    let s = st.s + dx;
    if (tr.closed) {
      st.progress += dx;
      if (st.progress >= (st.lap + 1) * tr.length) { st.lap++; st.laps.push(st.time - st.lapStart); st.lapStart = st.time; }
      s = tr.wrap(s);
    } else if (s >= tr.length) {
      s = tr.length;
      st.over = 'finish';
    } else if (s <= 0) {
      s = 0;
      st.over = 'stopped';
    }
    st.s = s;
  }

  /** Strecke seit der Startlinie (Rundkurs) */
  sinceStart(s = this.state.s): number {
    return this.track.wrap(s - this.track.start);
  }

  private takeOff(s: number, z: number, sinT: number, cosT: number): void {
    const st = this.state, p = this.params, M = this.mass, mr = p.riderMass;
    // Neigung des Fahrers am Boden, BEVOR st.air gesetzt ist (riderTilt gibt in der Luft airSys zurück, und das ist
    // noch der Wert vom letzten Flug: nach einem Überschlag drehte der Fahrer sonst beim nächsten Hopp kopfüber)
    const tilt0 = this.riderTilt;
    // Schwerpunkt und seine Geschwindigkeit aus Rad (am Boden) und Fahrer (h senkrecht darüber)
    const vx = st.v * cosT, vz = st.v * sinT;
    st.air = { x: s, z: z + (mr / M) * st.h, vx, vz: vz + (mr / M) * st.hd };
    this.airLow = Math.min(st.h, p.comHigh - p.tuckRange);
    this.airShare = this.shareFor(this.shift);
    this.preload = 0;
    // Neigung in der Luft: wie das Rad abhebt, dazu die Drehung, die die Kuppe mitgibt
    st.pitch = this.chordPitch(s) + st.pitch;
    // der schwere Fahrer dreht nicht mit, nur ein Teil der Drehung über die Kuppe bleibt im Rad
    st.pitchRate = st.pitchRate + 0.3 * st.v * this.track.at(s).kappaV;
    // Drall des Rads verteilt sich auf beide (der Fahrer dreht kaum mit); den Rest hält er gegenüber dem Rad fest
    const Ib = p.bikeMass * (p.bikeGyration ** 2 + 0.12), Isys = Ib + mr * 0.35;
    // airSys = Neigung des Fahrers (dreht mit dem gemeinsamen Schwung), airRel = Rad gegenüber dem Fahrer
    this.airSys = tilt0; this.airRel = st.pitch - this.airSys;
    this.airSysRate = (Ib * st.pitchRate) / Isys; this.airRelRate = st.pitchRate - this.airSysRate;
    st.normal = 0;
    st.grip = 0;
    st.sliding = false;
  }

  private stepAir(dt: number): void {
    const st = this.state, p = this.params, a = st.air!, M = this.mass, mr = p.riderMass, mb = p.bikeMass;
    // Beine verschieben Rad und Fahrer gegeneinander, der Schwerpunkt bleibt unbeeinflusst
    const F = this.clampLeg(mr * this.legAccel(), true);
    st.legForce = F;
    st.hd += F * (1 / mr + 1 / mb) * dt;
    st.h += st.hd * dt;
    this.limitBody();
    st.work.legs += F * st.hd * dt; // Kraft mal Relativgeschwindigkeit zwischen Rad und Fahrer
    st.legPower = 0;

    const sp = Math.hypot(a.vx, a.vz), drag = (0.5 * p.airDensity * p.cdA * sp) / M;
    a.vx -= drag * a.vx * dt;
    a.vz -= (p.g + drag * a.vz) * dt;
    st.work.air += 0.5 * p.airDensity * p.cdA * sp * sp * sp * dt;
    const ox = a.x;
    a.x += a.vx * dt;
    a.z += a.vz * dt;
    this.moveAlong(a.x - ox);
    // Rad liegt (m_r/M)·h unter dem Schwerpunkt
    const bz = a.z - (mr / M) * st.h, bvz = a.vz - (mr / M) * st.hd, surf = this.groundAt(st.s);
    if ((bz <= surf.z || this.wheelTouch) && bvz < a.vx * surf.slope) { this.wheelTouch = false; this.land(surf.slope); }
  }

  private land(slope: number): void {
    const eAir = this.energy();
    const st = this.state, p = this.params, a = st.air!, M = this.mass, mr = p.riderMass, mb = p.bikeMass;
    const cosT = 1 / Math.sqrt(1 + slope * slope), sinT = slope * cosT;
    // Geschwindigkeiten von Rad und Fahrer aus Schwerpunkt und Relativbewegung (senkrecht)
    const bvx = a.vx, bvz = a.vz - (mr / M) * st.hd, rvx = a.vx, rvz = a.vz + (mb / M) * st.hd;
    const before = 0.5 * mb * (bvx * bvx + bvz * bvz) + 0.5 * mr * (rvx * rvx + rvz * rvz);
    // Rad: Anteil quer zur Fläche geht verloren. Fahrer: fällt mit seiner senkrechten Geschwindigkeit weiter, die Beine fangen ihn ab
    st.v = bvx * cosT + bvz * sinT;
    st.hd = rvz - st.v * sinT;
    const ux = st.v * cosT, uz = st.v * sinT + st.hd;
    const after = 0.5 * mb * st.v * st.v + 0.5 * mr * (ux * ux + uz * uz);
    // schief gelandet: zuerst setzt ein Rad auf (kein Sturz, der Fahrer hält sich immer fest)
    let rel = st.pitch - this.chordPitch(st.s, this.airShare);
    rel -= 2 * Math.PI * Math.round(rel / (2 * Math.PI));
    const rate = st.pitchRate - st.v * this.track.at(st.s).kappaV;
    if (Math.abs(rel) < 0.04) { st.pitch = 0; st.pitchRate = 0; }
    else { st.pitch = rel; st.pitchRate = rate; }
    // Schwerpunkt bleibt, wo er war: landet zuerst ein Rad, liegt der Boden darunter anders hoch (sonst entstünde Energie)
    const zg = this.groundAt(st.s).z, zb = a.z - (mr / M) * st.h;
    if (Math.abs(zg - zb) > 1e-6) st.h = Math.max(p.comLow, Math.min(p.comHigh, ((a.z - zg) * M) / mr));
    const after2 = 0.5 * mb * st.v * st.v + 0.5 * mr * ((st.v * cosT) ** 2 + (st.v * sinT + st.hd) ** 2);
    st.landingLoss = Math.max(0, before - Math.min(after, after2));
    st.work.landing += st.landingLoss;
    st.air = null;
    // Lastverteilung stetig: in der Luft blieb der Körper bei airShare stehen; der Stick zieht ihn ab jetzt mit der normalen
    // Körpergeschwindigkeit dorthin, wo er hinwill (sonst sprang er beim Aufsetzen mit einem Schlag nach vorn oder hinten)
    if (Math.abs(this.shareFor(this.shift) - this.airShare) > 1e-6) {
      let lo = -1, hi = 1;
      for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (this.shareFor(m) > this.airShare) lo = m; else hi = m; }
      this.shift = (lo + hi) / 2; this.shiftVel = 0;
    }
    // Landen erzeugt nie Energie (z. B. schief auf einem Rad, wenn die Beine den Schwerpunkt nicht ganz halten können)
    const extra = this.energy() - eAir;
    if (extra > 0) {
      const ke = 0.5 * M * st.v * st.v;
      st.v *= Math.sqrt(Math.max(0, ke - extra) / Math.max(ke, 1e-9));
    }
  }

  /** mechanische Energie (kinetisch + Lage) in J, für Tests und Anzeige */
  energy(): number {
    const st = this.state, p = this.params, mr = p.riderMass, mb = p.bikeMass, M = mr + mb;
    if (st.air) {
      const a = st.air;
      return 0.5 * M * (a.vx * a.vx + a.vz * a.vz) + ((0.5 * mr * mb) / M) * st.hd * st.hd + M * p.g * a.z;
    }
    const pt = this.groundAt(st.s), cosT = 1 / Math.sqrt(1 + pt.slope * pt.slope), sinT = pt.slope * cosT;
    const ux = st.v * cosT, uz = st.v * sinT + st.hd;
    return 0.5 * mb * st.v * st.v + 0.5 * mr * (ux * ux + uz * uz) + M * p.g * pt.z + mr * p.g * st.h;
  }
}
