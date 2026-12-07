import type { TrackFile } from './format';

/** Zustand der Fahrfläche an einer Station, alles in m bzw. rad. */
export interface TrackPoint {
  s: number;
  x: number;
  y: number;
  z: number;
  /** dz/ds */
  slope: number;
  /** vertikale Krümmung der Mittellinie in 1/m, positiv in Senken, negativ auf Kuppen */
  kappaV: number;
  /** horizontale Krümmung in 1/m, positiv = Linkskurve */
  kappaH: number;
  /** Querneigung als Winkel in rad, positiv = links höher */
  bank: number;
  /** Fahrtrichtung in rad */
  heading: number;
}

/**
 * Strecke in Streckenkoordinaten. Höhe und Querneigung werden vor dem Ableiten leicht geglättet
 * (Gauß, sigma ≈ 10 cm) und dann kubisch (Catmull-Rom) interpoliert, damit Steigung und Krümmung
 * keine Sprünge an Stützstellen haben.
 */
export class Track {
  readonly name: string;
  readonly closed: boolean;
  readonly length: number;
  readonly start: number;
  readonly width: number;
  readonly step: number;
  private readonly n: number;
  private readonly x: Float64Array;
  private readonly y: Float64Array;
  private readonly z: Float64Array;
  private readonly bank: Float64Array;
  private readonly heading: Float64Array;
  private readonly slope: Float64Array;
  private readonly kappaV: Float64Array;
  private readonly kappaH: Float64Array;
  /** Richtungsänderung über eine ganze Runde (Rundkurs: Vielfaches von 2π) */
  private readonly turn: number;
  /** Querprofil: Abstände nach links und Höhen je Stützstelle (zeilenweise), oder null */
  private readonly crossD: Float64Array | null;
  private readonly crossZ: Float64Array | null;

  private readonly file: TrackFile;
  /** Radstand, über den die Höhe gemittelt wurde (0 = Fahrfläche selbst) */
  readonly wheelbase: number;

  /**
   * @param smoothSigma Glättung der Höhe vor dem Ableiten, in m
   * @param wheelbase   > 0: Höhe unter dem Schwerpunkt, zwischen Hinter- und Vorderrad gemittelt.
   *                    So sieht der Rahmen die Strecke: kurze Wellen werden flacher, wie auf dem echten Rad.
   * @param rearShare   Gewichtsanteil auf dem Hinterrad: Schwerpunkt (1 − rearShare)·wb vor dem Hinterrad, rearShare·wb hinter dem Vorderrad
   */
  constructor(file: TrackFile, smoothSigma = 0.1, wheelbase = 0, rearShare = 0.5) {
    this.file = file;
    this.wheelbase = wheelbase;
    this.name = file.name;
    this.closed = file.closed;
    this.length = file.length;
    this.start = file.start;
    this.width = file.width;
    this.step = file.step;
    const S = file.samples;
    // Rundkurs: die letzte Stützstelle liegt auf der Naht und doppelt die erste
    const n = this.closed && Math.abs(S.s[S.s.length - 1] - this.length) < 1e-6 ? S.s.length - 1 : S.s.length;
    this.n = n;
    const col = (a: number[]) => Float64Array.from(a.slice(0, n));
    this.x = col(S.x);
    this.y = col(S.y);
    const sig = smoothSigma / this.step;
    let z = col(S.z);
    if (wheelbase > 0) {
      const kr = Math.round(((1 - rearShare) * wheelbase) / this.step), kf = Math.round((rearShare * wheelbase) / this.step), raw = z;
      z = raw.map((_, i) => rearShare * raw[this.idx(i - kr)] + (1 - rearShare) * raw[this.idx(i + kf)]);
    }
    this.z = this.smooth(z, sig);
    this.bank = this.smooth(col(S.bank).map(Math.atan), sig);
    const full = unwrap(Float64Array.from(S.hd));
    this.heading = full.slice(0, n);
    this.turn = this.closed ? Math.round((full[full.length - 1] - full[0]) / (2 * Math.PI)) * 2 * Math.PI : 0;
    if (file.cross) {
      const m = file.cross.d.length;
      this.crossD = Float64Array.from(file.cross.d);
      this.crossZ = new Float64Array(n * m);
      for (let i = 0; i < n; i++) this.crossZ.set(file.cross.z[i], i * m);
    } else {
      this.crossD = this.crossZ = null;
    }
    this.slope = new Float64Array(n);
    this.kappaV = new Float64Array(n);
    this.kappaH = new Float64Array(n);
    const h = this.step;
    for (let i = 0; i < n; i++) {
      const zm = this.z[this.idx(i - 1)], z0 = this.z[i], zp = this.z[this.idx(i + 1)];
      const d1 = (zp - zm) / (2 * h);
      const d2 = (zp - 2 * z0 + zm) / (h * h);
      this.slope[i] = d1;
      this.kappaV[i] = d2 / Math.pow(1 + d1 * d1, 1.5);
      const hm = this.headingAt(i - 1), hp = this.headingAt(i + 1);
      this.kappaH[i] = (hp - hm) / (2 * h);
    }
    // die horizontale Krümmung aus Kreisbögen springt an Bogenenden: leicht glätten
    this.kappaH.set(this.smooth(this.kappaH, sig));
  }

  /** Stützstelle i (mit Umlauf beim Rundkurs, sonst am Rand festgehalten) */
  private idx(i: number): number {
    return this.closed ? ((i % this.n) + this.n) % this.n : Math.min(this.n - 1, Math.max(0, i));
  }

  /** Fahrtrichtung an i, beim Rundkurs über die Naht hinweg stetig */
  private headingAt(i: number): number {
    const j = this.idx(i);
    if (!this.closed) return this.heading[j];
    return this.heading[j] + Math.floor(i / this.n) * this.turn;
  }

  private smooth(a: Float64Array, sigma: number): Float64Array {
    if (sigma <= 0.3) return a;
    const r = Math.ceil(sigma * 3), w: number[] = [];
    let sum = 0;
    for (let k = -r; k <= r; k++) { const v = Math.exp(-(k * k) / (2 * sigma * sigma)); w.push(v); sum += v; }
    const o = new Float64Array(a.length);
    for (let i = 0; i < a.length; i++) {
      let v = 0;
      for (let k = -r; k <= r; k++) v += a[this.idx(i + k)] * w[k + r];
      o[i] = v / sum;
    }
    return o;
  }

  /** Station auf die Strecke abbilden (Rundkurs: Umlauf, sonst begrenzt) */
  wrap(s: number): number {
    if (this.closed) return ((s % this.length) + this.length) % this.length;
    return Math.min(this.length, Math.max(0, s));
  }

  private cr(a: Float64Array, s: number): number {
    const u = this.wrap(s) / this.step, i = Math.floor(u), t = u - i;
    const p0 = a[this.idx(i - 1)], p1 = a[this.idx(i)], p2 = a[this.idx(i + 1)], p3 = a[this.idx(i + 2)];
    return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  }

  private lin(a: Float64Array, s: number): number {
    const u = this.wrap(s) / this.step, i = Math.floor(u), t = u - i;
    return a[this.idx(i)] * (1 - t) + a[this.idx(i + 1)] * t;
  }

  at(s: number): TrackPoint {
    const w = this.wrap(s), u = w / this.step, i = Math.floor(u), t = u - i;
    const h0 = this.headingAt(i), h1 = this.headingAt(i + 1);
    return {
      s: w,
      x: this.cr(this.x, w),
      y: this.cr(this.y, w),
      z: this.cr(this.z, w),
      slope: this.cr(this.slope, w),
      kappaV: this.cr(this.kappaV, w),
      kappaH: this.lin(this.kappaH, w),
      bank: this.cr(this.bank, w),
      heading: h0 + (h1 - h0) * t,
    };
  }

  /** dieselbe Strecke, wie sie der Schwerpunkt auf einem Rad mit Radstand wb (m) erlebt */
  forBike(wb: number, rearShare = 0.5): Track {
    return new Track(this.file, 0.1, wb, rearShare);
  }

  /** Änderung der vertikalen Krümmung entlang der Station, d kappaV / ds in 1/m² */
  kappaVSlope(s: number, h = 0.05): number {
    return (this.cr(this.kappaV, s + h) - this.cr(this.kappaV, s - h)) / (2 * h);
  }

  /** Gibt es ein Querprofil aus dem Planer (gewölbte Anlieger)? */
  get hasCross(): boolean {
    return this.crossD !== null;
  }

  /** Abstände des Querprofils (m nach links), ohne Querprofil nur die Fahrbahnränder */
  get crossOffsets(): number[] {
    return this.crossD ? Array.from(this.crossD) : [-this.width / 2, 0, this.width / 2];
  }

  /**
   * Höhe der Fahrfläche quer zur Fahrtrichtung, d = Abstand nach links in m.
   * Mit Querprofil bilinear daraus (gewölbter Anlieger), sonst als schräge Ebene über die Querneigung.
   */
  surfaceZ(s: number, d: number): number {
    const D = this.crossD, Z = this.crossZ;
    if (!D || !Z) {
      const p = this.at(s);
      return p.z + Math.tan(p.bank) * d;
    }
    const m = D.length, dd = Math.min(D[m - 1], Math.max(D[0], d));
    let j = 0;
    while (j < m - 2 && D[j + 1] < dd) j++;
    const v = (dd - D[j]) / (D[j + 1] - D[j] || 1);
    const u = this.wrap(s) / this.step, i = Math.floor(u), t = u - i, a = this.idx(i) * m, b = this.idx(i + 1) * m;
    const za = Z[a + j] + (Z[a + j + 1] - Z[a + j]) * v, zb = Z[b + j] + (Z[b + j + 1] - Z[b + j]) * v;
    return za + (zb - za) * t;
  }

  get sampleCount(): number {
    return this.n;
  }
}

function unwrap(a: Float64Array): Float64Array {
  const o = Float64Array.from(a);
  for (let i = 1; i < o.length; i++) {
    let d = o[i] - o[i - 1];
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    o[i] = o[i - 1] + d;
  }
  return o;
}
