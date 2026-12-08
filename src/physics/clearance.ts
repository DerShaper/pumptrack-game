import { riderPose } from './pose';
/**
 * Platz zwischen Oberkörper/Kopf des Fahrers und Lenker, Vorbau und Oberrohr. Geometrie wie im Bild (render/rider.ts):
 * Hüfte hinter dem Schwerpunkt, Oberkörper 18° (tief) bis 50° (gestreckt), Rumpf 12 cm, Kopf 13 cm dick.
 * Hinten muss der Hintern über dem Hinterreifen bleiben, in der Hocke über Sattel und Oberrohr.
 * Liegt das Gewicht vorn (Rad weiter hinten unter dem Körper), stoßen Brust bzw. Kopf in der Hocke an den Lenker:
 * daraus ergibt sich, wie tief er bei welcher Lastverteilung noch kommt.
 */
type P = [number, number];

function pointSeg(p: P, a: P, b: P): number {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}

function segSeg(a: P, b: P, c: P, d: P): number {
  let m = Infinity;
  for (let k = 0; k <= 20; k++) {
    const t = k / 20;
    m = Math.min(m, pointSeg([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], c, d));
    m = Math.min(m, pointSeg([c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t], a, b));
  }
  return m;
}

/** Abstand (m, < 0 = Überschneidung) bei Fahrerhöhe h und Lastanteil hinten r (x relativ zum Schwerpunkt) */
export function clearance(h: number, r: number, wb: number, comLow: number, comHigh: number, rearShare: number): number {
  const ps = riderPose(h, r, { wheelbase: wb, comLow, comHigh, rearShare });
  const c = Math.cos(ps.tilt), s = Math.sin(ps.tilt), hip = ps.hip, sh = ps.shoulder, hd = ps.head;
  const belly: P = [hip[0] + 0.15 * c, hip[1] + 0.15 * s]; // Beine umgreifen das Oberrohr: erst ab dem Bauch prüfen
  const off = (r - 0.5) * wb;
  const seat: P = [off - 0.2, 0.72], head: P = [off + wb / 2 - 0.15, 0.75], bar: P = [off + wb / 2 - 0.2, 0.95];
  const torso = Math.min(segSeg(belly, sh, seat, head), segSeg(belly, sh, head, bar)) - 0.12 - 0.025;
  const helmet = Math.min(pointSeg(hd, seat, head), pointSeg(hd, head, bar)) - 0.13 - 0.025;
  // Hintern (unteres Ende des Rumpfs) bleibt mindestens 1 cm über dem Hinterreifen (Reifen außen 0,335 m)
  const butt: P = [hip[0] + 0.05 * c, hip[1] + 0.05 * s], axle: P = [(r - 1) * wb, 0.33];
  const seat2 = Math.hypot(butt[0] - axle[0], butt[1] - axle[1]) - 0.12 - 0.335 - 0.01;
  // in der Hocke sitzt der Hintern höchstens auf dem Sattel (Oberkante 0,84 m) bzw. dem Oberrohr, nicht darin
  const saddle = pointSeg(butt, [off - 0.38, 0.84], [off - 0.12, 0.84]) - 0.12;
  const tube = pointSeg(butt, seat, head) - 0.12 - 0.022;
  return Math.min(torso, helmet, seat2, saddle, tube);
}

/** Tabelle: tiefste mögliche Höhe je Lastanteil hinten (0 … 1,2 in Schritten von 0,01) */
export function minHeightTable(wb: number, comLow: number, comHigh: number, rearShare: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= 120; i++) {
    const r = i / 100;
    let lo = comLow, hi = comHigh;
    if (clearance(lo, r, wb, comLow, comHigh, rearShare) >= 0) { out.push(lo); continue; }
    if (clearance(hi, r, wb, comLow, comHigh, rearShare) < 0) { out.push(hi); continue; }
    for (let k = 0; k < 25; k++) {
      const m = (lo + hi) / 2;
      if (clearance(m, r, wb, comLow, comHigh, rearShare) >= 0) hi = m; else lo = m;
    }
    out.push(hi);
  }
  return out;
}
