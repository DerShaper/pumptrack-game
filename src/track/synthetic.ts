import type { TrackFile } from './format';

/**
 * Künstliche Strecke für Tests und Experimente: Höhe z(s) und horizontale Krümmung kappaH(s)
 * (1/m, positiv = Linkskurve) als Funktionen der Station. Querneigung optional als bank(s) (dz/dQuer).
 */
export function syntheticTrack(opts: {
  length: number;
  closed?: boolean;
  z: (s: number) => number;
  kappaH?: (s: number) => number;
  bank?: (s: number) => number;
  width?: number;
  step?: number;
  name?: string;
}): TrackFile {
  const step = opts.step ?? 0.05, n = Math.round(opts.length / step);
  const S: TrackFile['samples'] = { s: [], x: [], y: [], z: [], h: [], bank: [], hd: [] };
  let x = 0, y = 0, hd = 0;
  for (let i = 0; i <= n; i++) {
    const s = i * step;
    S.s.push(s); S.x.push(x); S.y.push(y); S.z.push(opts.z(s)); S.h.push(opts.z(s));
    S.bank.push(opts.bank ? opts.bank(s) : 0); S.hd.push(hd);
    const k = opts.kappaH ? opts.kappaH(s + step / 2) : 0;
    const mid = hd + (k * step) / 2;
    x += Math.cos(mid) * step; y += Math.sin(mid) * step; hd += k * step;
  }
  return {
    format: 'pumptrack-track', version: 1, name: opts.name ?? 'Teststrecke', closed: opts.closed ?? false,
    length: n * step, step, start: 0, width: opts.width ?? 1.5, origin: { lat: 0, lng: 0 }, samples: S, features: [],
  };
}
