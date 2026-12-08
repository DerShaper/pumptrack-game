import type { Simulation } from '../physics/sim';
import type { Track } from '../track/track';

/**
 * Höhenprofil unverzerrt (1 m waagerecht = 1 m senkrecht), als Fenster um den Fahrer.
 * Ohne Simulation zeigt es das Fenster ab dem Start.
 */
let shareVis = NaN;

export function drawProfile(cv: HTMLCanvasElement, track: Track, sim: Simulation | null, span = 24) {
  const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio);
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);

  const st = sim?.state, center = st ? st.s : track.start + span / 2;
  const ppm = (w - 32) / span; // Pixel je Meter, gleich in beide Richtungen
  const s0 = center - span / 2;
  // senkrecht: Höhe des Fahrers etwa auf 60 % der Höhe, Boden unten
  // immer die Streckenhöhe unter dem Fahrer, auch in der Luft (sonst springt das Bild beim Abheben um die Schwerpunkthöhe)
  const zMid = track.at(center).z;
  const X = (s: number) => 16 + (s - s0) * ppm, Z = (z: number) => h * 0.72 - (z - zMid) * ppm;

  // Raster alle 1 m
  g.strokeStyle = '#2a3530'; g.lineWidth = 1; g.beginPath();
  for (let m = Math.ceil(s0); m <= s0 + span; m++) { g.moveTo(X(m), 8); g.lineTo(X(m), h - 8); }
  for (let z = Math.floor(zMid - 3); z <= zMid + 3; z += 0.5) { g.moveTo(16, Z(z)); g.lineTo(w - 16, Z(z)); }
  g.stroke();

  // Fahrfläche
  g.beginPath();
  const N = Math.ceil(span / 0.05);
  for (let i = 0; i <= N; i++) { const s = s0 + i * 0.05, y = Z(track.at(s).z); if (i) g.lineTo(X(s), y); else g.moveTo(X(s), y); }
  g.lineTo(X(s0 + span), h); g.lineTo(X(s0), h); g.closePath();
  g.fillStyle = '#6b5638'; g.fill();
  g.strokeStyle = '#e3ebe5'; g.lineWidth = 2; g.stroke();

  if (sim && st) {
    const tr = sim.track, wb = sim.params.wheelbase, M = sim.mass, mr = sim.params.riderMass, bike = sim.params.bike, r = bike.wheelR;
    let mid: number, pitch: number;
    // in der Luft die Neigung aus der Physik, am Boden die Linie zwischen den Reifen plus Manual-Neigung
    if (st.air) { mid = st.air.z - (mr / M) * st.h; pitch = st.pitch; } else { mid = 0; pitch = 0; }
    shareVis = Number.isNaN(shareVis) ? sim.bodyShare : shareVis + (sim.bodyShare - shareVis) * 0.2;
    const rs = shareVis, off = (rs - 0.5) * wb;
    if (!st.air) {
      const zf = tr.at(st.s + rs * wb).z, zr = tr.at(st.s - (1 - rs) * wb).z;
      pitch = Math.atan2(zf - zr, wb) + st.pitch;
      mid = st.pitch >= 0 ? zr + (1 - rs) * wb * Math.sin(pitch) : zf - rs * wb * Math.sin(pitch);
    }
    const c = Math.cos(pitch), sn = Math.sin(pitch);
    const P = (x: number, z: number) => [X(st.s + x * c - z * sn), Z(mid + x * sn + z * c)] as const;
    g.strokeStyle = '#4dabf7'; g.lineWidth = 2;
    for (const x of [off - wb / 2, off + wb / 2]) { const [cx, cy] = P(x, r); g.beginPath(); g.arc(cx, cy, r * ppm, 0, Math.PI * 2); g.stroke(); }
    const [bx, by] = P(off + bike.bb[0], bike.bb[1]), [hx, hy] = P(off + bike.grip[0], bike.grip[1]);
    const com = [X(st.s), Z(mid + st.h)] as const;
    g.strokeStyle = '#ffa94d'; g.lineWidth = 3; g.beginPath(); g.moveTo(bx, by); g.lineTo(com[0], com[1]); g.lineTo(hx, hy); g.stroke();
    g.fillStyle = '#ffa94d'; g.beginPath(); g.arc(com[0], com[1], 0.12 * ppm, 0, Math.PI * 2); g.fill();
    // Normalkraft als Pfeil am Boden (Länge: 1 m je Körpergewicht)
    const load = st.normal / (M * sim.params.g);
    if (!st.air) { const [ax, ay] = P(0, 0); g.strokeStyle = '#69db7c'; g.lineWidth = 3; g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax, ay + load * ppm * 0.5); g.stroke(); }
  }
  g.fillStyle = '#94a39a'; g.font = '12px system-ui';
  g.fillText('Höhenprofil 1:1, Raster 1 m · 0,5 m', 16, h - 10);
  if (sim) g.fillText('grün: Last am Boden (0,5 m = Körpergewicht)', 230, h - 10);
}
