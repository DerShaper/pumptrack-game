import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Controls } from './input/input';
import { pumpBot } from './physics/bot';
import { Simulation, type RiderInput } from './physics/sim';
import { BIKES, DEFAULT_BIKE, type BikeGeo } from './physics/bikes';
import { drawProfile } from './render/profile';
import { RiderModel } from './render/rider';
import { buildTrackMesh } from './render/trackMesh';
import { parseTrackFile } from './track/format';
import { Track } from './track/track';

/*
 * Spiel: Strecke laden, Physik mit festem Takt rechnen, Fahrer und Kamera nachführen, Anzeige aktualisieren.
 */

const $ = (id: string) => document.getElementById(id)!;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
$('app').appendChild(renderer.domElement);

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbfd3df);
scene.fog = new THREE.Fog(0xbfd3df, 60, 220);
scene.add(new THREE.HemisphereLight(0xffffff, 0x6b5a45, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 80 });
scene.add(sun, sun.target);

const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 2000);
camera.up.set(0, 0, 1);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;

/** Starttempo in km/h */
const START_KMH = 22;
const controls = new Controls();
addEventListener('gamepadconnected', e => { $('status').textContent = `Controller verbunden: ${(e as GamepadEvent).gamepad.id}`; });
const bot = pumpBot();
let track: Track | null = null, sim: Simulation | null = null, rider: RiderModel | null = null, trackObj: THREE.Group | null = null;
let view: 'follow' | 'orbit' = 'follow', useBot = false, paused = false, best = Infinity;
// Rad: Auswahl im Menü oben links (oder M / View-Taste), wird gemerkt
let bike: BikeGeo = BIKES.find(b => b.id === localStorage.getItem('bike')) ?? DEFAULT_BIKE;
const bikeSel = $('bike') as HTMLSelectElement;
for (const b of BIKES) bikeSel.add(new Option(b.label, b.id));
bikeSel.value = bike.id;
function setBike(b: BikeGeo) {
  bike = b;
  bikeSel.value = b.id;
  localStorage.setItem('bike', b.id);
  best = Infinity;
  restart();
  bikeSel.blur();
}
bikeSel.addEventListener('change', () => setBike(BIKES.find(b => b.id === bikeSel.value) ?? DEFAULT_BIKE));

// Fahrer starr am Rad (Haltung ändert sich nur durch Eingaben) oder senkrecht wie in der Physik; Taste H / Steuerkreuz hoch
let rigidPose = localStorage.getItem('rigidPose') !== '0';
// linker Stick steuert die Beinstreckung (neu, Standard) oder die Körperhöhe (alt)
// startet immer mit Beinsteuerung (Jannik); die alte Höhensteuerung gilt nur bis zum Neuladen
let legMode = true;
function restart() {
  if (!track) return;
  if (rider) scene.remove(rider.root);
  sim = new Simulation(track, { speed: START_KMH / 3.6, params: { bike } });
  rider = new RiderModel(sim);
  rider.rigid = rigidPose;
  scene.add(rider.root);
  rider.update(0);
  paused = false;
}

function load(json: unknown) {
  track = new Track(parseTrackFile(json));
  if (trackObj) scene.remove(trackObj);
  trackObj = buildTrackMesh(track);
  scene.add(trackObj);
  $('name').textContent = track.name;
  best = Infinity;
  const box = new THREE.Box3().setFromObject(trackObj), mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  orbit.target.copy(mid);
  camera.position.set(mid.x, mid.y - Math.max(size.x, size.y), mid.z + Math.max(size.x, size.y) * 0.6);
  restart();
}

// Verfolgerkamera: hinter und über dem Fahrer, Blick ein Stück voraus, weich nachgeführt
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
let camInit = false;
/** Kamerawinkel um den Fahrer, 0 = von hinten, ±π/2 = von der Seite */
let camAngle = 0;
let camZ = 0;

function followCamera(dt: number) {
  if (!sim || !track) return;
  const st = sim.state, p = track.at(st.s), ahead = track.at(st.s + 4), back = track.at(st.s - 4.5);
  // Bezugshöhe = Boden unter dem Rad, in der Luft die Höhe des Rads (gleiche Rechnung wie fürs Bild), damit die Kamera
  // beim Abheben und Aufsetzen (auch kurz im Manual über Wellen) nicht um die Körperhöhe springt; senkrecht extra ruhig
  const zWant = st.air ? st.air.z - (sim.params.riderMass / sim.mass) * st.h : p.z;
  camZ = camInit ? camZ + (zWant - camZ) * (1 - Math.exp(-dt * 3)) : zWant;
  const z = camZ;
  let wantPos: THREE.Vector3, wantLook: THREE.Vector3;
  if (Math.abs(camAngle) < 0.02) {
    wantPos = new THREE.Vector3(back.x, back.y, Math.max(z, back.z) + 2.1);
    wantLook = new THREE.Vector3(ahead.x, ahead.y, z + (ahead.z - p.z) * 0.5 + 0.6);
  } else {
    // schräg: um den Fahrer gedreht, Blick auf den Fahrer und etwas voraus
    const a = p.heading + Math.PI + camAngle, d = 4.2;
    wantPos = new THREE.Vector3(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, z + 1.6);
    const f = 1.5 * Math.cos(camAngle);
    wantLook = new THREE.Vector3(p.x + Math.cos(p.heading) * f, p.y + Math.sin(p.heading) * f, z + 0.7);
  }
  const k = camInit ? 1 - Math.exp(-dt * 5) : 1;
  camPos.lerp(wantPos, k);
  camLook.lerp(wantLook, k);
  camInit = true;
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}

function fmtTime(t: number) {
  return Number.isFinite(t) ? `${t.toFixed(2)} s` : '–';
}

function hud(input: number) {
  if (!sim || !track) return;
  const st = sim.state, M = sim.mass, g = sim.params.g;
  $('speed').innerHTML = `${Math.round(Math.abs(st.v) * 3.6)} <small>km/h</small>`;
  const cur = st.time - st.lapStart;
  $('lap').textContent = track.closed ? `${st.lap + 1} · ${cur.toFixed(1)} s` : `${Math.round((st.s / track.length) * 100)} %`;
  const last = st.laps.length ? st.laps[st.laps.length - 1] : Infinity;
  $('times').textContent = `${fmtTime(last)} · ${fmtTime(best)}`;
  const load = st.air ? 0 : st.normal / (M * g);
  $('load').textContent = st.air ? 'in der Luft' : `${load.toFixed(1)} × Gewicht`;
  ($('loadbar').firstElementChild as HTMLElement).style.width = `${Math.min(100, (load / 3) * 100)}%`;
  $('gripv').textContent = st.air ? '–' : `${Math.round(Math.min(st.grip, 9.99) * 100)} %`;
  ($('grip').firstElementChild as HTMLElement).style.width = `${Math.min(100, st.grip * 100)}%`;
  ($('grip').firstElementChild as HTMLElement).style.background = st.grip > 1 ? '#ff6b6b' : '#ffd43b';
  $('power').textContent = `${Math.round(Math.max(0, st.legPower))} W · Körper ${Math.round(input * 100)} %`;
  const msg = paused ? 'Pause (P)' : st.over === 'stopped' ? 'Ende der Strecke. Leertaste oder A für neu.' : st.over === 'finish' ? 'Ziel!' : sim.tumble ? (sim.tailDown ? 'Am Boden – mit Gewicht vor/zurück abstützen und aufrichten' : 'Purzelt!') : !st.air && st.pitch > 0.05 ? `Manual ${Math.round(st.pitch * 57.3)}°` : !st.air && st.pitch < -0.05 ? 'Nur Vorderrad!' : st.sliding ? 'Rutscht!' : st.air ? 'Luft!' : useBot ? 'Bot fährt (B)' : '';
  $('status').textContent = msg;
}

let last = performance.now();
renderer.setAnimationLoop(now => {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (controls.took('restart')) restart();
  if (controls.took('camera')) { view = view === 'follow' ? 'orbit' : 'follow'; if (view === 'orbit' && sim) orbit.target.copy(rider!.root.position); }
  if (controls.took('bot')) useBot = !useBot;
  if (controls.took('bike')) setBike(BIKES[(BIKES.indexOf(bike) + 1) % BIKES.length]);
  if (controls.took('camReset')) camAngle = 0;
  if (controls.took('legs')) legMode = !legMode;
  if (controls.took('pose')) { rigidPose = !rigidPose; localStorage.setItem('rigidPose', rigidPose ? '1' : '0'); if (rider) rider.rigid = rigidPose; }
  camAngle = Math.max(-1.7, Math.min(1.7, camAngle + controls.camTurn() * 1.5 * dt));
  if (controls.took('pause')) paused = !paused;
  let input: RiderInput = { ...controls.read(), legs: legMode };
  if (sim && rider) {
    if (useBot) input = bot(sim);
    if (!paused) {
      const lapsBefore = sim.state.laps.length;
      sim.advance(dt, useBot ? bot : input);
      if (sim.state.laps.length > lapsBefore) best = Math.min(best, sim.state.laps[sim.state.laps.length - 1]);
    }
    rider.update(dt);
    const rp = rider.root.position;
    sun.position.set(rp.x + 10, rp.y - 6, rp.z + 20);
    sun.target.position.copy(rp);
    if (view === 'follow') followCamera(dt);
    else orbit.update();
    hud(input.height);
  }
  $('pad').textContent = `🎮 ${controls.padInfo()} · linker Stick: ${legMode ? 'Beine (L/LB)' : 'Höhe (L/LB)'}`;
  if (track) drawProfile($('profile') as HTMLCanvasElement, track, sim, rider);
  renderer.render(scene, camera);
});

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drop'); });
addEventListener('dragleave', () => document.body.classList.remove('drop'));
addEventListener('drop', async e => {
  e.preventDefault();
  document.body.classList.remove('drop');
  const f = e.dataTransfer?.files[0];
  if (!f) return;
  try { load(JSON.parse(await f.text())); } catch (err) { $('status').textContent = String(err instanceof Error ? err.message : err); }
});

fetch(`${import.meta.env.BASE_URL}tracks/absberg-pumptrack.track.json`).then(r => r.json()).then(load).catch(err => {
  $('status').textContent = `Strecke konnte nicht geladen werden: ${String(err)}`;
});

// für Tests im Browser
Object.assign(window, { game: { get sim() { return sim; }, restart, setBot: (b: boolean) => { useBot = b; },
  // für Screenshots und Fehlersuche
  debug: { camera, orbit, render: () => renderer.render(scene, camera), get rider() { return rider; }, setView: (v: typeof view) => { view = v; }, setPaused: (p: boolean) => { paused = p; } } } });
