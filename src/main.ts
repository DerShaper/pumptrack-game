import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { parseTrackFile } from './track/format';
import { Track } from './track/track';

/*
 * Schritt 2: Streckenansicht. Lädt eine Streckendatei aus dem Planer, zeigt die Fahrfläche in 3D
 * und darunter das Höhenprofil mit vertikaler Krümmung. Physik und Fahrer folgen in Schritt 3.
 */

const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcdd9e0);
scene.add(new THREE.HemisphereLight(0xffffff, 0x6b5a45, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(30, -20, 40);
scene.add(sun);

// z zeigt nach oben, wie im Planer
THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 2000);
camera.up.set(0, 0, 1);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

let trackGroup: THREE.Group | null = null;

function buildTrack(track: Track): THREE.Group {
  const g = new THREE.Group();
  // Fahrfläche als Gitter: längs alle 10 cm, quer an den Stützstellen des Querprofils (gewölbte Anlieger)
  const step = 0.1, D = track.crossOffsets, m = D.length, n = Math.ceil(track.length / step) + (track.closed ? 1 : 0);
  const half = track.width / 2;
  const pos: number[] = [], idx: number[] = [], col: number[] = [];
  const c = new THREE.Color(), dirt = new THREE.Color(0x9a7b55), lane = new THREE.Color();
  for (let i = 0; i <= n; i++) {
    const s = Math.min(i * step, track.length), p = track.at(s);
    const nx = -Math.sin(p.heading), ny = Math.cos(p.heading);
    // Farbe der Spur nach vertikaler Krümmung: Senken blau, Kuppen orange; außerhalb der Spur Erde
    const k = Math.max(-1, Math.min(1, p.kappaV / 1.5));
    lane.setHSL(k > 0 ? 0.58 : 0.08, Math.abs(k) * 0.7, 0.55);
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
  g.add(new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 })));

  const box = new THREE.Box3().setFromObject(g), mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(size.x + 40, size.y + 40), new THREE.MeshStandardMaterial({ color: 0x7a8f5c, roughness: 1 }));
  ground.position.set(mid.x, mid.y, box.min.z - 0.02);
  g.add(ground);

  const st = track.at(track.start);
  const flag = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6), new THREE.MeshStandardMaterial({ color: 0xe03131 }));
  flag.rotation.x = Math.PI / 2;
  flag.position.set(st.x, st.y, st.z + 0.8);
  g.add(flag);

  // ?s=30 in der Adresse: Kamera schaut aus Fahrtrichtung auf Station 30 m (praktisch, um Anlieger anzusehen)
  const at = Number(new URLSearchParams(location.search).get('s'));
  if (Number.isFinite(at) && at > 0) {
    const p = track.at(track.start + at), back = track.at(track.start + at - 5);
    controls.target.set(p.x, p.y, p.z + 0.3);
    camera.position.set(back.x, back.y, back.z + 1.8);
  } else {
    controls.target.copy(mid);
    camera.position.set(mid.x - size.x * 0.2, mid.y - Math.max(size.x, size.y) * 1.1, mid.z + Math.max(size.x, size.y) * 0.7);
  }
  return g;
}

function drawProfile(track: Track) {
  const cv = document.getElementById('profile') as HTMLCanvasElement;
  const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio);
  cv.width = w * dpr; cv.height = h * dpr;
  const g = cv.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const pad = 28, N = 1200, pts = Array.from({ length: N + 1 }, (_, i) => track.at(track.start + (i / N) * track.length));
  const zs = pts.map(p => p.z), lo = Math.min(...zs), hi = Math.max(...zs) + 0.05;
  const X = (i: number) => pad + (i / N) * (w - 2 * pad);
  const Z = (z: number) => h - pad - ((z - lo) / (hi - lo)) * (h - pad - 90);
  const K = (k: number) => 44 - Math.max(-3, Math.min(3, k)) * 10;
  g.lineWidth = 1; g.strokeStyle = '#4c6ef5'; g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(X(i), K(p.kappaV)) : g.moveTo(X(i), K(p.kappaV)))); g.stroke();
  g.lineWidth = 2; g.strokeStyle = '#e3ebe5'; g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(X(i), Z(p.z)) : g.moveTo(X(i), Z(p.z)))); g.stroke();
  g.fillStyle = '#94a39a'; g.font = '12px system-ui';
  g.fillText('Höhe', pad, h - 8);
  g.fillText('vertikale Krümmung (blau, oben)', pad + 50, h - 8);
  g.fillText(`${track.length.toFixed(1)} m ab Start`, w - pad - 110, h - 8);
}

let current: Track | null = null;
function show(json: unknown) {
  const track = new Track(parseTrackFile(json));
  current = track;
  if (trackGroup) scene.remove(trackGroup);
  trackGroup = buildTrack(track);
  scene.add(trackGroup);
  document.getElementById('name')!.textContent = track.name;
  document.getElementById('info')!.textContent = `${track.length.toFixed(1)} m · ${track.closed ? 'Rundkurs' : 'Linie'} · ${track.width} m breit`;
  drawProfile(track);
}

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  if (current) drawProfile(current);
}
addEventListener('resize', resize);
resize();

addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('on'); });
addEventListener('dragleave', () => document.body.classList.remove('on'));
addEventListener('drop', async e => {
  e.preventDefault();
  document.body.classList.remove('on');
  const f = e.dataTransfer?.files[0];
  if (!f) return;
  try { show(JSON.parse(await f.text())); } catch (err) { document.getElementById('info')!.textContent = String(err instanceof Error ? err.message : err); }
});

fetch(`${import.meta.env.BASE_URL}tracks/absberg-pumptrack.track.json`).then(r => r.json()).then(show).catch(err => {
  document.getElementById('info')!.textContent = `Strecke konnte nicht geladen werden: ${String(err)}`;
});

renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
