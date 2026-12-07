import * as THREE from 'three';
import type { Track } from '../track/track';

/** Fahrfläche als Gitter: längs alle 10 cm, quer an den Stützstellen des Querprofils (gewölbte Anlieger) */
export function buildTrackMesh(track: Track): THREE.Group {
  const g = new THREE.Group();
  const step = 0.1, D = track.crossOffsets, m = D.length, n = Math.ceil(track.length / step) + (track.closed ? 1 : 0);
  const half = track.width / 2;
  const pos: number[] = [], idx: number[] = [], col: number[] = [];
  const c = new THREE.Color(), dirt = new THREE.Color(0x9a7b55), lane = new THREE.Color();
  for (let i = 0; i <= n; i++) {
    const s = Math.min(i * step, track.length), p = track.at(s);
    const nx = -Math.sin(p.heading), ny = Math.cos(p.heading);
    // Spur heller, mit dezenten Querstreifen alle 1 m, damit man Tempo sieht; außerhalb der Spur Erde
    lane.setHSL(0.09, 0.18, Math.floor(s) % 2 ? 0.62 : 0.58);
    for (const d of D) {
      pos.push(p.x + nx * d, p.y + ny * d, track.surfaceZ(s, d));
      c.copy(Math.abs(d) <= half + 1e-3 ? lane : dirt);
      col.push(c.r, c.g, c.b);
    }
    if (i < n) for (let j = 0; j < m - 1; j++) { const a = i * m + j, b = a + m; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geom.setIndex(idx);
  geom.computeVertexNormals();
  const mesh = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.95 }));
  mesh.receiveShadow = true;
  g.add(mesh);

  const box = new THREE.Box3().setFromObject(g), mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(size.x + 80, size.y + 80), new THREE.MeshStandardMaterial({ color: 0x6f8a4e, roughness: 1 }));
  ground.position.set(mid.x, mid.y, box.min.z - 0.02);
  ground.receiveShadow = true;
  g.add(ground);

  // Startlinie
  const st = track.at(track.start), w = track.width + 0.2;
  const line = new THREE.Mesh(new THREE.PlaneGeometry(0.25, w), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  line.position.set(st.x, st.y, track.surfaceZ(track.start, 0) + 0.01);
  line.rotation.z = st.heading;
  g.add(line);
  return g;
}
