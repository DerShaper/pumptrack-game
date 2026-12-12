/** Haltungs-Labor: Seitenansicht, Fahrer per Sticks bewegen, Grenzen und Lastverteilung anzeigen. */
import { BIKES, DEFAULT_BIKE, type BikeGeo, type XZ } from '../physics/bikes';
import { ARM_REACH, LEG_MIN, LEG_REACH } from '../physics/pose';
import { LabView3D } from './view3d';
import { comOf, labParams, LabRider, RIDER_MASS, TORSO_MAX, type Scheme, type Sticks } from './body';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const $ = (id: string) => document.getElementById(id)!;

let bike: BikeGeo = BIKES.find((b) => b.id === localStorage.getItem('labBike')) ?? DEFAULT_BIKE;
let rider = new LabRider(bike);
const trailHip: XZ[] = [], trailHead: XZ[] = [];

const sel = $('bike') as HTMLSelectElement;
for (const b of BIKES) sel.add(new Option(b.label, b.id, false, b === bike));
let headFixed = localStorage.getItem('labHeadFixed') !== '0';
function toggleHead() { headFixed = !headFixed; rider.headFixed = headFixed; localStorage.setItem('labHeadFixed', headFixed ? '1' : '0'); }
const ls = localStorage.getItem('labScheme');
let scheme: Scheme = ls === '2' ? 2 : ls === '3' ? 3 : ls === '4' ? 4 : 1;
function setScheme(v: Scheme) {
  scheme = v; rider.scheme = v; localStorage.setItem('labScheme', String(v));
  (document.getElementById('scheme') as HTMLSelectElement).value = String(v);
  $('forces').style.display = v === 4 ? '' : 'none';
  document.querySelectorAll<HTMLElement>('[data-s]').forEach((e) => (e.style.display = e.dataset.s!.split(' ').includes(String(v)) ? '' : 'none'));
}
const FORCE_DEF = { legPush: 2.5, legPull: 0.3, armPush: 1.0, armPull: 1.0, torso: 400, legSpeed: 4 };
const forces = { ...FORCE_DEF, ...JSON.parse(localStorage.getItem('labForces2') ?? '{}') } as typeof FORCE_DEF;
let useForces = localStorage.getItem('labUseForces') !== '0';
let useBike = localStorage.getItem('labUseBike') === '1';
let useRoll = localStorage.getItem('labRoll') !== '0';
function applyForces() { rider.forces = { ...forces }; rider.useForces = useForces; rider.useBike = useBike; rider.roll = useRoll; }
function setBike(b: BikeGeo) {
  bike = b; rider = new LabRider(b); rider.headFixed = headFixed; rider.scheme = scheme; applyForces(); sel.value = b.id; localStorage.setItem('labBike', b.id);
  trailHip.length = trailHead.length = 0;
  view3d.setBike(b);
}
rider.headFixed = headFixed;
applyForces();
{
  const cb = $('f-on') as HTMLInputElement;
  cb.checked = useForces;
  cb.onchange = () => { useForces = cb.checked; localStorage.setItem('labUseForces', useForces ? '1' : '0'); applyForces(); $('f-body').style.opacity = useForces ? '1' : '0.4'; };
  $('f-body').style.opacity = useForces ? '1' : '0.4';
}
{
  const cb = $('b-on') as HTMLInputElement;
  cb.checked = useBike;
  cb.onchange = () => { useBike = cb.checked; localStorage.setItem('labUseBike', useBike ? '1' : '0'); applyForces(); };
  const cr = $('b-roll') as HTMLInputElement;
  cr.checked = useRoll;
  cr.onchange = () => { useRoll = cr.checked; localStorage.setItem('labRoll', useRoll ? '1' : '0'); applyForces(); cr.blur(); };
}
const FKEYS = ['legPush', 'legPull', 'armPush', 'armPull', 'torso', 'legSpeed'] as const;
const fmtF = (k: (typeof FKEYS)[number]) => (k === 'torso' ? `${forces[k].toFixed(0)} Nm` : k === 'legSpeed' ? `${forces[k].toFixed(1)} m/s` : `${forces[k].toFixed(2)} × Gewicht`);
for (const k of FKEYS) {
  const inp = $('f-' + k) as HTMLInputElement;
  inp.value = String(forces[k]); $('fv-' + k).textContent = fmtF(k);
  inp.oninput = () => { forces[k] = Number(inp.value); localStorage.setItem('labForces2', JSON.stringify(forces)); applyForces(); $('fv-' + k).textContent = fmtF(k); };
}
$('f-reset').onclick = () => { Object.assign(forces, FORCE_DEF); for (const k of FKEYS) { ($('f-' + k) as HTMLInputElement).value = String(forces[k]); ($('f-' + k) as HTMLInputElement).dispatchEvent(new Event('input')); } };
const schemeSel = $('scheme') as HTMLSelectElement;
schemeSel.onchange = () => setScheme(Number(schemeSel.value) as Scheme);
setScheme(scheme);
sel.onchange = () => setBike(BIKES.find((b) => b.id === sel.value) ?? DEFAULT_BIKE);
// ---------- 2D / 3D ----------
const view3d = new LabView3D($('view3d'));
view3d.setBike(bike);
view3d.renderer.domElement.addEventListener('dblclick', () => view3d.sideView());
let mode: '2d' | '3d' = localStorage.getItem('labView') === '3d' ? '3d' : '2d';
function setMode(m: '2d' | '3d') {
  mode = m; localStorage.setItem('labView', m);
  canvas.style.display = m === '2d' ? 'block' : 'none';
  view3d.setVisible(m === '3d');
  $('viewBtn').textContent = m === '2d' ? '3D' : '2D';
}
$('viewBtn').onclick = () => setMode(mode === '2d' ? '3d' : '2d');
setMode(mode);
$('clear').onclick = () => { trailHip.length = trailHead.length = 0; };
/** Fahrer und Rad zurück in die Ausgangslage (Grundhaltung, Rad auf beiden Rädern, steht) */
function resetRider() { setBike(bike); }
$('reset').onclick = () => { resetRider(); ($('reset') as HTMLButtonElement).blur(); };

// ---------- Eingabe ----------
const keys = new Set<string>();
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyM') setBike(BIKES[(BIKES.indexOf(bike) + 1) % BIKES.length]);
  if (e.code === 'KeyK') toggleHead();
  if (e.code === 'KeyV') setMode(mode === '2d' ? '3d' : '2d');
  if (e.code === 'KeyR') view3d.sideView();
  if (e.code === 'Backspace') { e.preventDefault(); resetRider(); }
  if (e.code === 'Digit1') setScheme(1);
  if (e.code === 'Digit2') setScheme(2);
  if (e.code === 'Digit3') setScheme(3);
  if (e.code === 'Digit4') setScheme(4);
  if (e.code === 'Tab') { e.preventDefault(); setScheme(((scheme % 4) + 1) as Scheme); }
  if (e.code.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
const kb = { lx: 0, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0 };
let lastX = false, lastView = false, lastY = false, lastMenu = false, lastB = false, lastDown = false, lastDownAt = -1e9;
/** von außen setzbar (Tests/Bilder) */
let forced: Sticks | null = null;

function readSticks(dt: number): Sticks {
  if (forced) return forced;
  const dz = (v: number) => (Math.abs(v) < 0.08 ? 0 : (v - Math.sign(v) * 0.08) / 0.92);
  const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p && p.connected);
  // Tastatur fährt die Werte weich an (0,25 s ganzer Weg)
  const ramp = (cur: number, want: number) => cur + Math.max(-dt * 4, Math.min(dt * 4, want - cur));
  const k = (a: string, b: string) => (keys.has(b) ? 1 : 0) - (keys.has(a) ? 1 : 0);
  kb.lx = ramp(kb.lx, k('KeyA', 'KeyD')); kb.ly = ramp(kb.ly, k('KeyS', 'KeyW'));
  kb.rx = ramp(kb.rx, k('ArrowLeft', 'ArrowRight')); kb.ry = ramp(kb.ry, k('ArrowDown', 'ArrowUp'));
  kb.lt = ramp(kb.lt, keys.has('KeyQ') ? 1 : 0); kb.rt = ramp(kb.rt, keys.has('KeyE') ? 1 : 0);
  const s = { ...kb };
  if (pad) {
    const a = pad.axes, ry = pad.mapping === 'standard' ? a[3] : a[4] ?? a[3];
    const rx = pad.mapping === 'standard' ? a[2] : a[3] ?? a[2];
    s.lx += dz(a[0] ?? 0); s.ly -= dz(a[1] ?? 0); s.rx += dz(rx ?? 0); s.ry -= dz(ry ?? 0);
    s.lt = Math.max(s.lt, pad.buttons[6]?.value ?? 0); s.rt = Math.max(s.rt, pad.buttons[7]?.value ?? 0);
    const back = !!pad.buttons[9]?.pressed; // Menü-Taste: Steuerung wechseln
    if (back && !lastMenu) setScheme(((scheme % 4) + 1) as Scheme);
    lastMenu = back;
    const bB = !!pad.buttons[1]?.pressed;
    if (bB && !lastB) setMode(mode === '2d' ? '3d' : '2d');
    lastB = bB;
    if (pad.buttons[14]?.pressed) view3d.rotate(-dt * 1.5);
    if (pad.buttons[15]?.pressed) view3d.rotate(dt * 1.5);
    if (pad.buttons[12]?.pressed) view3d.elevate(dt * 1.2);
    const down = !!pad.buttons[13]?.pressed;
    if (down) view3d.elevate(-dt * 1.2);
    // Doppelt antippen = zurück zur Seitenansicht (wie 2D)
    if (down && !lastDown) { const now = performance.now(); if (now - lastDownAt < 350) view3d.sideView(); lastDownAt = now; }
    lastDown = down;
    const view = !!pad.buttons[8]?.pressed;
    if (view && !lastView) setBike(BIKES[(BIKES.indexOf(bike) + 1) % BIKES.length]);
    lastView = view;
    const x = !!pad.buttons[2]?.pressed;
    if (x && !lastX) resetRider();
    lastX = x;
    const y = !!pad.buttons[3]?.pressed;
    if (y && !lastY) toggleHead();
    lastY = y;
    $('pad').textContent = `Gamepad: links ${fmt(s.lx)} / ${fmt(s.ly)} · rechts ${fmt(s.rx)} / ${fmt(s.ry)} · LT ${s.lt.toFixed(2)} · RT ${s.rt.toFixed(2)}`;
  } else $('pad').textContent = 'kein Gamepad erkannt (einmal einen Knopf drücken)';
  const c = (v: number) => Math.max(-1, Math.min(1, v));
  if (scheme !== 1) { s.lx = 0; s.rx = 0; } // nur senkrechte Achsen
  return { lx: c(s.lx), ly: c(s.ly), rx: c(s.rx), ry: c(s.ry), lt: c(s.lt), rt: c(s.rt) };
}
const fmt = (v: number) => (v >= 0 ? ' ' : '') + v.toFixed(2);

// ---------- Zeichnen ----------
let scale = 400, ox = 0, oz = 0;
function resize() {
  const dpr = devicePixelRatio || 1;
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  scale = Math.min(innerWidth / 3.4, innerHeight / 2.3);
  ox = innerWidth * 0.5; oz = innerHeight * 0.93;
}
addEventListener('resize', resize);
resize();
const P = (p: XZ): [number, number] => [ox + p[0] * scale, oz - p[1] * scale];

function line(a: XZ, b: XZ, color: string, w: number) {
  ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(...P(a)); ctx.lineTo(...P(b)); ctx.stroke();
}
function circle(c: XZ, r: number, color: string, w = 2, fill?: string, dash?: number[]) {
  ctx.beginPath(); ctx.arc(...P(c), r * scale, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (w > 0) { ctx.setLineDash(dash ?? []); ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke(); ctx.setLineDash([]); }
}
function poly(pts: XZ[], color: string, w: number) {
  ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(...P(p)) : ctx.moveTo(...P(p)))); ctx.stroke();
}

function drawBike(b: BikeGeo) {
  const rear: XZ = [-b.wheelbase / 2, b.wheelR], front: XZ = [b.wheelbase / 2, b.wheelR];
  for (const w of [rear, front]) { circle(w, b.wheelR, '#3d4a43', 9); circle(w, b.wheelR - 0.05, '#2b352f', 1.5); }
  const fc = '#cfd6d1';
  poly([rear, b.bb, b.seatCluster, rear], fc, 5);
  poly([b.bb, b.headBottom, b.headTop, b.seatCluster], fc, 5);
  line(b.headTop, front, '#8a949b', 5);
  line(b.headTop, b.grip, '#8a949b', 4);
  circle(b.grip, 0.02, '#e3ebe5', 2, '#e3ebe5');
  line([b.saddle.x0, b.saddle.z], [b.saddle.x1, b.saddle.z], '#6c757d', 7);
  line(b.seatCluster, [(b.saddle.x0 + b.saddle.x1) / 2, b.saddle.z], '#6c757d', 3);
  line([b.bb[0] - b.crankX, b.bb[1]], [b.bb[0] + b.crankX, b.bb[1]], '#8a949b', 4);
  for (const s of [-1, 1]) line([b.bb[0] + s * b.crankX - 0.05, b.bb[1] + 0.01], [b.bb[0] + s * b.crankX + 0.05, b.bb[1] + 0.01], '#e3ebe5', 4);
}

let prevBd: ReturnType<LabRider['body']> | null = null;
const speed = { leg: 0, tilt: 0, hip: 0, peakLeg: 0, peakTilt: 0, peakHip: 0 };
function frame(dt: number) {
  const s = readSticks(dt);
  rider.step(s, dt);
  const bd = rider.body();
  const com = comOf(bd, bike, RIDER_MASS);
  trailHip.push([...bd.hip]); trailHead.push([...bd.head]);
  if (trailHip.length > 600) { trailHip.shift(); trailHead.shift(); }

  const L0 = bd.limits, c = com.all;
  // gemessenes Tempo (geglättet): Beinlänge (vorderes Bein), Oberkörperneigung, Hüfte
  if (prevBd && dt > 0) {
    const k = Math.min(1, dt * 12);
    speed.leg += (Math.abs(bd.legLen[1] - prevBd.legLen[1]) / dt - speed.leg) * k;
    speed.tilt += ((Math.abs(bd.tilt - prevBd.tilt) * 180) / Math.PI / dt - speed.tilt) * k;
    speed.hip += (Math.hypot(bd.hip[0] - prevBd.hip[0], bd.hip[1] - prevBd.hip[1]) / dt - speed.hip) * k;
    speed.peakLeg = Math.max(speed.peakLeg * Math.exp(-dt / 2), speed.leg);
    speed.peakTilt = Math.max(speed.peakTilt * Math.exp(-dt / 2), speed.tilt);
    speed.peakHip = Math.max(speed.peakHip * Math.exp(-dt / 2), speed.hip);
  }
  prevBd = bd;
  $('spd').textContent = `Beine ${speed.leg.toFixed(2)} m/s · Oberkörper ${speed.tilt.toFixed(0)} °/s · Hüfte ${speed.hip.toFixed(2)} m/s`;
  if (scheme === 4 && !useForces) $('fnow').textContent = 'Kräfte-Physik aus';
  else if (scheme === 4) {
    const u = rider.used, W = RIDER_MASS * 9.81, red = (b: boolean, t: string) => (b ? `<b style="color:#ff6b6b">${t}</b>` : t);
    const pp = (v: number) => `${v >= 0 ? 'drückt' : 'zieht'} ${(Math.abs(v) / W).toFixed(2)} × G`;
    $('fnow').innerHTML = `Beine ${red(u.legLim, pp(u.leg))} · Arme ${red(u.armLim, pp(u.arm))} · Hüfte ${red(u.torsoLim, Math.abs(u.torso).toFixed(0) + ' Nm')}`;
  }
  {
    const bk = rider.bk, on = rider.useBike && rider.useForces && scheme === 4;
    view3d.setPose(on ? bk.th : 0, on ? bk.off : [0, 0]);
    if (!on) $('bnow').textContent = scheme === 4 && useForces ? 'Rad-Physik aus' : 'nur mit Kräfte-Physik';
    else {
      const W = RIDER_MASS * 9.81, G = (v: number) => (v / W).toFixed(2);
      const pd = (v: number) => `${v >= 0 ? 'drückt' : 'zieht'} ${G(Math.abs(v))}`;
      const gz = -bk.grip[1];
      $('bnow').innerHTML = `Radlast hinten ${G(bk.Nr)} · vorn ${G(bk.Nf)} × G<br>Fuß hinten ${pd(bk.feet[0])} · vorn ${pd(bk.feet[1])}<br>Griff ${gz >= 0 ? 'drückt runter' : 'zieht hoch'} ${G(Math.abs(gz))}, ${bk.grip[0] >= 0 ? 'vor' : 'zurück'} ${G(Math.abs(bk.grip[0]))}<br>`
        + (bk.pivot === 2 ? `<b style="color:#4dabf7">in der Luft ${(bk.air * 100).toFixed(1)} cm</b> · ` : '') + `zuletzt höchstens ${(bk.maxAir * 100).toFixed(1)} cm Luft<br>`
        + (rider.burst > 0 ? '<b style="color:#ff922b">explosiv!</b> · ' : '') + `${bk.pivot === 2 ? `Rad geneigt ${(Math.abs(bk.th) * 57.3).toFixed(1)}° ${bk.th >= 0 ? 'Front hoch' : 'Front runter'}` : bk.th > 0.002 ? `<b style="color:#ffd43b">Front hebt ab ${(bk.th * 57.3).toFixed(1)}°</b>` : bk.th < -0.002 ? `<b style="color:#ffd43b">Heck hebt ab ${(-bk.th * 57.3).toFixed(1)}°</b>` : 'beide Räder am Boden'} · ${rider.roll ? `Rad rollt ${(bk.vx * 100).toFixed(0)} cm/s, ${(bk.x * 100).toFixed(0)} cm vom Start` : 'Reifen haften'}`;
    }
  }
  if (mode === '3d') {
    view3d.update(bd, com.all, com.rider, {
      legs: bd.legLen.map((l) => Math.abs(l - LEG_REACH) < 0.004 || Math.abs(l - LEG_MIN) < 0.004),
      arms: L0.has('arm-lang') || L0.has('arm-kurz'),
      torso: Math.abs(bd.torsoLen - TORSO_MAX) > 0.005,
    });
  } else {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    // Boden und Raster
    ctx.fillStyle = '#1a221d'; ctx.fillRect(0, oz, innerWidth, innerHeight - oz);
    ctx.strokeStyle = '#1d2621'; ctx.lineWidth = 1;
    for (let x = -1.2; x <= 1.21; x += 0.1) { ctx.beginPath(); ctx.moveTo(...P([x, 0])); ctx.lineTo(...P([x, 2])); ctx.stroke(); }
    for (let z = 0.1; z <= 2; z += 0.1) { ctx.beginPath(); ctx.moveTo(...P([-1.2, z])); ctx.lineTo(...P([1.2, z])); ctx.stroke(); }

    // Rad-Physik: alles, was am Rad hängt, um die Kippachse drehen
    const bk = rider.bk, tilted = rider.useBike && rider.useForces && scheme === 4;
    ctx.save();
    if (tilted && (bk.th !== 0 || bk.off[0] !== 0 || bk.off[1] !== 0)) {
      // Welt = Drehung(th) · Punkt + off
      const [x0, y0] = P([0, 0]);
      ctx.translate(bk.off[0] * scale, -bk.off[1] * scale);
      ctx.translate(x0, y0); ctx.rotate(-bk.th); ctx.translate(-x0, -y0);
    }
    // Reichweiten
    for (const f of bd.feet) circle(f, LEG_REACH, '#2f5a46', 1, undefined, [5, 5]);
    circle(bd.grip, ARM_REACH, '#5a4a2f', 1, undefined, [5, 5]);
    circle(bd.grip, rider.armMin, '#5a4a2f', 1, undefined, [2, 6]);
    for (const f of bd.feet) circle(f, LEG_MIN, '#2f5a46', 1, undefined, [2, 6]);

    // Ziele der Sticks
    const t = rider.targets(s);
    circle(t.hip, 0.025, '#4dabf7', 2);
    circle(t.shoulder, 0.025, '#f783ac', 2);

    // Spuren
    poly(trailHip, '#4dabf766', 2);
    poly(trailHead, '#f783ac66', 2);

    drawBike(bike);

    // Fahrer
    const L = L0, red = '#ff6b6b';
    const legC = (i: number) => (Math.abs(bd.legLen[i] - LEG_REACH) < 0.004 || Math.abs(bd.legLen[i] - LEG_MIN) < 0.004 ? red : '#e9ecef');
    const armC = L.has('arm-lang') || L.has('arm-kurz') ? red : '#e9ecef';
    const torsoC = Math.abs(bd.torsoLen - TORSO_MAX) > 0.005 ? '#ffd43b' : '#e9ecef';
    poly([bd.hip, bd.knees[0], bd.feet[0]], '#adb5bd', 11); // hinteres Bein
    poly([bd.shoulder, bd.elbow, bd.grip], armC, 9);
    line(bd.hip, bd.shoulder, torsoC, 16);
    poly([bd.hip, bd.knees[1], bd.feet[1]], legC(1), 12);
    if (legC(0) === red) poly([bd.hip, bd.knees[0], bd.feet[0]], red, 4);
    circle(bd.head, 0.095, '#e9ecef', 0, '#e9ecef');
    circle(bd.hip, 0.02, '#4dabf7', 0, '#4dabf7');
    circle(bd.shoulder, 0.02, '#f783ac', 0, '#f783ac');

    // Schwerpunkt und Lastverteilung
    line([c[0], 0], [c[0], c[1]], '#69db7c88', 2);
    circle(c, 0.035, '#69db7c', 3, '#0f1411');
    circle(com.rider, 0.018, '#69db7c', 0, '#69db7c');
    ctx.fillStyle = '#69db7c'; ctx.font = '12px system-ui';
    const [cx, cz] = P(c); ctx.fillText('Schwerpunkt', cx + 10, cz - 8);
    // Kräfte aufs Rad (Pfeile, 1 × Körpergewicht = 30 cm): Pedale, Griff, Radlasten
    if (tilted) {
      const W = RIDER_MASS * 9.81, k = 0.3 / W;
      const arrow = (at: XZ, f: XZ, color: string) => {
        const e: XZ = [at[0] + f[0] * k, at[1] + f[1] * k];
        line(at, e, color, 3);
        const a = Math.atan2(e[1] - at[1], e[0] - at[0]), hl = 0.03;
        line(e, [e[0] - hl * Math.cos(a - 0.4), e[1] - hl * Math.sin(a - 0.4)], color, 3);
        line(e, [e[0] - hl * Math.cos(a + 0.4), e[1] - hl * Math.sin(a + 0.4)], color, 3);
      };
      for (let i = 0; i < 2; i++) arrow(bd.feet[i], [0, -bk.feet[i]], '#ffa94d');
      arrow(bike.grip, bk.grip, '#ffa94d');
      ctx.restore();
      if (bk.Nr > 5) arrow([-bike.wheelbase / 2, 0], [0, bk.Nr], '#69db7c');
      if (bk.Nf > 5) arrow([bike.wheelbase / 2, 0], [0, bk.Nf], '#69db7c');
    } else ctx.restore();
  }
  const L = L0;
  // HUD
  const r = com.rearLoad;
  $('load').textContent = `${Math.round(r * 100)} % hinten · ${Math.round((1 - r) * 100)} % vorn`;
  const bar = $('loadbar').firstElementChild as HTMLElement;
  bar.style.width = `${Math.max(0, Math.min(100, r * 100))}%`;
  bar.style.background = r > 1 || r < 0 ? '#ff6b6b' : '#69db7c';
  $('com').textContent = `${(c[0] - bike.bb[0]).toFixed(2)} m ${c[0] >= bike.bb[0] ? 'vor' : 'hinter'} Tretlager · ${c[1].toFixed(2)} m`;
  $('torso').textContent = `${Math.round((bd.tilt * 180) / Math.PI)}° · ${(bd.torsoLen * 100).toFixed(0)} cm`;
  $('legs').textContent = `${(bd.legLen[0] * 100).toFixed(0)} · ${(bd.legLen[1] * 100).toFixed(0)} cm (max ${(LEG_REACH * 100).toFixed(0)})`;
  $('arms').textContent = `${(bd.armLen * 100).toFixed(0)} cm (${(rider.armMin * 100).toFixed(0)}–${(ARM_REACH * 100).toFixed(0)})`;
  $('hip').textContent = `${((bd.hip[0] - bike.bb[0]) * 100).toFixed(0)} cm · ${((bd.hip[1] - bike.bb[1]) * 100).toFixed(0)} cm hoch`;
  $('head').textContent = `${((bd.head[0] - bike.bb[0]) * 100).toFixed(0)} cm vor TL · ${(bd.head[1] * 100).toFixed(0)} cm hoch`;
  const names: Record<string, string> = {
    'bein-lang': 'Beine gestreckt', 'bein-kurz': 'Beine ganz gebeugt', 'arm-lang': 'Arme gestreckt', 'arm-kurz': 'Arme ganz gebeugt',
    'rumpf-lang': 'Rücken gerade', 'rumpf-kurz': 'Rücken ganz rund', 'rumpf-steil': 'Oberkörper senkrecht', 'rumpf-flach': 'Oberkörper waagerecht', lenker: 'Brust am Lenker', 'schulter-lenker': 'Schultern auf Lenkerhöhe', 'schulter-vorn': 'Schultern über dem Lenker', sattel: 'Po auf dem Sattel',
    oberrohr: 'Schritt am Oberrohr', huefte: 'Hüftwinkel am Anschlag', vorbau: 'Schritt am Vorbau', reifen: 'Po am Hinterreifen',
  };
  $('mode').textContent = headFixed ? 'bleibt stehen' : 'geht mit dem Po';
  const warn = [...L].filter((k) => !k.startsWith('rumpf-lang') && !k.startsWith('rumpf-kurz')).map((k) => names[k] ?? k);
  if (r > 1) warn.unshift('Schwerpunkt hinter Hinterachse: Front hebt ab');
  if (r < 0) warn.unshift('Schwerpunkt vor Vorderachse: Überschlag');
  $('warn').textContent = warn.join(' · ');
}

// Parameter-Übersicht (aktualisiert sich, wenn Regler bewegt werden)
let paramsKey = '';
function updateParams() {
  const groups = labParams(rider), key = JSON.stringify(groups);
  if (key === paramsKey) return;
  paramsKey = key;
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  $('ptab').innerHTML = groups.map(([t, rows]) => `<h4>${esc(t)}</h4>${rows.map(([n, v, d]) => `<div class="prow"><span>${esc(n)}</span><b>${esc(v)}</b></div>${d ? `<div class="pdesc">${esc(d)}</div>` : ''}`).join('')}`).join('');
}
setInterval(updateParams, 500);
updateParams();

let last = performance.now();
function loop(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  frame(dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

/** für Bilder und Tests: Sticks fest vorgeben (null = wieder frei), sofort einschwingen lassen */
(window as unknown as { lab: unknown }).lab = {
  set(s: Sticks | null, settle = 2) { forced = s; if (s) for (let i = 0; i < settle * 60; i++) rider.step(s, 1 / 60); },
  scheme(v: Scheme) { setScheme(v); },
  view(m: '2d' | '3d') { setMode(m); },
  view3d,
  headFixed(v: boolean) { if (v !== headFixed) toggleHead(); },
  clearTrail() { trailHip.length = trailHead.length = 0; },
  get body() { return rider.body(); },
};
