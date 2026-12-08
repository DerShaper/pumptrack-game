import type { Simulation } from '../physics/sim';
import type { Track } from '../track/track';
import type { RiderModel } from './rider';

/**
 * Höhenprofil unverzerrt (1 m waagerecht = 1 m senkrecht), als Fenster um den Fahrer.
 * Ohne Simulation zeigt es das Fenster ab dem Start.
 */
let shareVis = NaN;

export function drawProfile(cv: HTMLCanvasElement, track: Track, sim: Simulation | null, rider: RiderModel | null = null, span = 24) {
  const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio);
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);

  // Pixel je Meter, gleich in beide Richtungen. Über der Fahrlinie muss der ganze Fahrer samt Hopp Platz haben (ca. 2,4 m):
  // reicht die Höhe des Fensters dafür nicht, wird der Maßstab kleiner und dafür mehr Strecke gezeigt
  const ppm = Math.min((w - 32) / span, (h * 0.84 - 8) / 2.4);
  span = (w - 32) / ppm;
  const st = sim?.state, center = st ? st.s : track.start + span / 2;
  const s0 = center - span / 2;
  // senkrecht: Fahrlinie unter dem Fahrer auf 84 % der Höhe (wenig Platz nach unten)
  // immer die Streckenhöhe unter dem Fahrer, auch in der Luft (sonst springt das Bild beim Abheben um die Schwerpunkthöhe)
  const zMid = track.at(center).z;
  const X = (s: number) => 16 + (s - s0) * ppm, Z = (z: number) => h * 0.84 - (z - zMid) * ppm;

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
    const com = [X(st.s), Z(mid + st.h)] as const;
    const sd = rider?.side;
    if (sd) {
      // Rad und Fahrer wie im 3D-Bild (gleiche Haltung), maßstabsgetreu
      const Q = (q: [number, number]) => [X(sd.s + q[0]), Z(sd.z + q[1])] as const;
      const line = (pts: [number, number][], color: string, width: number) => {
        g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath();
        pts.forEach((q, i) => { const [x, y] = Q(q); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
        g.stroke();
      };
      const k = sd.bike;
      // hintere Seite des Fahrers (Bein/Arm auf der anderen Seite) blasser
      line([sd.hip, sd.knee[1], sd.foot[1]], '#5c6670', 0.13 * ppm);
      line([sd.shoulder, sd.elbow[1], sd.hand[1]], '#8a5a3c', 0.08 * ppm);
      g.strokeStyle = '#9aa0a6'; g.lineWidth = Math.max(1.5, 0.04 * ppm);
      for (const c of [k.rear, k.front]) { const [cx, cy] = Q(c); g.beginPath(); g.arc(cx, cy, (bike.wheelR - 0.02) * ppm, 0, Math.PI * 2); g.stroke(); }
      line([k.rear, k.bb, k.seat, k.rear], '#e9ecef', Math.max(2, 0.035 * ppm));
      line([k.bb, k.headBot, k.headTop, k.seat], '#e9ecef', Math.max(2, 0.045 * ppm));
      line([k.headBot, k.front], '#868e96', Math.max(2, 0.04 * ppm));
      line([k.headTop, k.stem, k.grip], '#adb5bd', Math.max(1.5, 0.025 * ppm));
      line([k.saddle0, k.saddle1], '#adb5bd', Math.max(2, 0.05 * ppm));
      line([k.seat, [(k.saddle0[0] + k.saddle1[0]) / 2, (k.saddle0[1] + k.saddle1[1]) / 2]], '#adb5bd', Math.max(1.5, 0.02 * ppm));
      // vordere Seite: Bein, Rumpf, Arm, Kopf
      line([sd.hip, sd.knee[0], sd.foot[0]], '#868e96', 0.13 * ppm);
      line([sd.hip, sd.shoulder], '#ff8c42', 0.24 * ppm);
      line([sd.shoulder, sd.elbow[0], sd.hand[0]], '#e8a06a', 0.08 * ppm);
      const [hx, hy] = Q(sd.head);
      g.fillStyle = '#f1f3f5'; g.beginPath(); g.arc(hx, hy, 0.13 * ppm, 0, Math.PI * 2); g.fill();
      // Schwerpunkt des Fahrers
      g.fillStyle = '#ffd43b'; g.beginPath(); g.arc(com[0], com[1], Math.max(2.5, 0.04 * ppm), 0, Math.PI * 2); g.fill();
    } else {
      g.strokeStyle = '#4dabf7'; g.lineWidth = 2;
      for (const x of [off - wb / 2, off + wb / 2]) { const [cx, cy] = P(x, r); g.beginPath(); g.arc(cx, cy, r * ppm, 0, Math.PI * 2); g.stroke(); }
      const [bx, by] = P(off + bike.bb[0], bike.bb[1]), [hx, hy] = P(off + bike.grip[0], bike.grip[1]);
      g.strokeStyle = '#ffa94d'; g.lineWidth = 3; g.beginPath(); g.moveTo(bx, by); g.lineTo(com[0], com[1]); g.lineTo(hx, hy); g.stroke();
      g.fillStyle = '#ffa94d'; g.beginPath(); g.arc(com[0], com[1], 0.12 * ppm, 0, Math.PI * 2); g.fill();
    }
    // Normalkraft als Pfeil am Boden (Länge: 1 m je Körpergewicht)
    const load = st.normal / (M * sim.params.g);
    if (!st.air) { const [ax, ay] = P(0, 0); g.strokeStyle = '#69db7c'; g.lineWidth = 3; g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax, ay + load * ppm * 0.5); g.stroke(); }
  }
  g.fillStyle = '#94a39a'; g.font = '12px system-ui';
  g.fillText('Höhenprofil 1:1, Raster 1 m · 0,5 m', 16, h - 10);
  if (sim) g.fillText('grün: Last am Boden (0,5 m = Körpergewicht) · gelb: Schwerpunkt Fahrer', 230, h - 10);
}
