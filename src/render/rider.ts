import * as THREE from 'three';
import type { Simulation } from '../physics/sim';
import { riderPose, LEG, ARM, ARM_MIN, ARM_REACH, TORSO } from '../physics/pose';

/**
 * Rad und Fahrer aus einfachen Formen. Das Rad folgt der Fahrfläche unter Vorder- und Hinterrad,
 * der Fahrer steht mit seinem Schwerpunkt h senkrecht darüber; Beine und Arme strecken und beugen sich mit h.
 * In Kurven legt sich alles so weit in die Kurve, wie es Fliehkraft und Querneigung verlangen.
 */
export class RiderModel {
  readonly root = new THREE.Group();
  private yaw = new THREE.Group();
  private lean = new THREE.Group();
  private bike = new THREE.Group();
  private body = new THREE.Group();
  /** je Seite Oberschenkel, Unterschenkel, Oberarm, Unterarm, Schuh */
  private thighs: THREE.Mesh[] = [];
  private shins: THREE.Mesh[] = [];
  private uppers: THREE.Mesh[] = [];
  private fores: THREE.Mesh[] = [];
  private shoes: THREE.Mesh[] = [];
  private torso: THREE.Mesh;
  private head: THREE.Mesh;
  private wheels: THREE.Mesh[] = [];
  private pitch = 0;
  private roll = 0;
  private spin = 0;
  /** Haltung 0 = Hocke, 1 = gestreckt (geglättet), und die Haltung beim Abheben */
  private poseU = NaN;
  private lastTilt: number | undefined;
  private airU = 0;
  /** Fahrer im Bild starr mit der Neigung des Rads über dem Gelände (Beine bewegen sich nur durch Eingaben) */
  rigid = true;
  private chord = 0;
  private lift = 0;
  private sinceAir = 1;
  private tiltS = 0;
  private wasAir = false;
  /** Mitte des Rads liegt so weit vor dem Schwerpunkt */
  private get off(): number { return (this.share - 0.5) * this.sim.params.wheelbase; }
  /** Lastanteil hinten fürs Bild, geglättet (beim Landen springt er sonst) */
  private share = NaN;
  /**
   * Seitenansicht fürs Höhenprofil, genau wie im 3D-Bild: Punkte [x, z] relativ zum Bezugspunkt (Station s, Höhe z),
   * x entlang der Strecke, z nach oben. Rad: Achsen, Rahmenknoten, Griff, Sattel; Fahrer: je Seite Fuß, Knie, Hand, Ellbogen.
   */
  side: {
    s: number; z: number;
    bike: Record<'rear' | 'front' | 'bb' | 'seat' | 'headTop' | 'headBot' | 'grip' | 'saddle0' | 'saddle1' | 'stem', [number, number]>;
    hip: [number, number]; shoulder: [number, number]; head: [number, number];
    knee: [number, number][]; foot: [number, number][]; elbow: [number, number][]; hand: [number, number][];
  } | null = null;

  constructor(private sim: Simulation) {
    const B = sim.params.bike, wb = B.wheelbase, R = B.wheelR, C = B.colors;
    const dark = new THREE.MeshStandardMaterial({ color: C.parts, roughness: 0.6 });
    const tireMat = new THREE.MeshStandardMaterial({ color: C.tire, roughness: 0.9 });
    const frameMat = new THREE.MeshStandardMaterial({ color: C.frame, roughness: 0.35, metalness: 0.2 });
    const forkMat = new THREE.MeshStandardMaterial({ color: C.fork, roughness: 0.5, metalness: 0.2 });
    const stanchionMat = new THREE.MeshStandardMaterial({ color: C.stanchion, roughness: 0.25, metalness: 0.8 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xd9a066, roughness: 0.8 });
    const shirt = new THREE.MeshStandardMaterial({ color: 0xe8590c, roughness: 0.7 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x343a40, roughness: 0.8 });
    const helmet = new THREE.MeshStandardMaterial({ color: 0xf1f3f5, roughness: 0.3 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.7 });

    // Laufräder: Reifen (dick bei Dirtjump-Reifen), Felge, Speichen
    const tireR = Math.max(0.03, R * 0.1);
    for (const x of [wb / 2, -wb / 2]) {
      const w = new THREE.Mesh(new THREE.TorusGeometry(R - tireR, tireR, 10, 40), tireMat);
      w.rotation.x = Math.PI / 2; // Reifen steht in der Fahrebene, Achse quer
      w.position.set(x, 0, R);
      w.add(new THREE.Mesh(new THREE.TorusGeometry(R - 2 * tireR, 0.012, 6, 40), rimMat));
      for (let k = 0; k < 6; k++) { // Speichen, damit man das Drehen sieht
        const sp = new THREE.Mesh(new THREE.BoxGeometry(2 * (R - 2 * tireR), 0.006, 0.006), rimMat);
        sp.rotation.z = (k * Math.PI) / 6;
        w.add(sp);
      }
      w.castShadow = true;
      this.wheels.push(w);
      this.bike.add(w);
    }
    const tube = (a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 10), mat);
      setBetween(m, a, b);
      m.castShadow = true;
      return m;
    };
    const V = (xz: [number, number], y = 0) => new THREE.Vector3(xz[0], y, xz[1]);
    const bb = V(B.bb), seat = V(B.seatCluster), headTop = V(B.headTop), headBot = V(B.headBottom);
    const rear = new THREE.Vector3(-wb / 2, 0, R), front = new THREE.Vector3(wb / 2, 0, R), t = B.tubeR;
    // Rahmen: Ober-, Unter-, Sitzrohr, Steuerrohr, Ketten- und Sitzstreben (beidseitig)
    this.bike.add(tube(seat, headTop.clone().lerp(headBot, 0.25), t, frameMat), tube(bb, headBot.clone().lerp(headTop, 0.2), t * 1.25, frameMat),
      tube(bb, seat, t, frameMat), tube(headBot, headTop, t * 1.35, frameMat));
    for (const y of [-0.06, 0.06]) {
      this.bike.add(tube(bb.clone().setY(y * 0.6), rear.clone().setY(y), t * 0.7, frameMat), tube(seat.clone().setY(y * 0.3), rear.clone().setY(y), t * 0.6, frameMat));
    }
    // Sattel ganz versenkt auf kurzer Stütze
    const saddleX = (B.saddle.x0 + B.saddle.x1) / 2, saddleLen = B.saddle.x1 - B.saddle.x0;
    const saddle = new THREE.Mesh(new THREE.BoxGeometry(saddleLen, 0.12, 0.05), dark);
    saddle.position.set(saddleX, 0, B.saddle.z - 0.025);
    saddle.castShadow = true;
    this.bike.add(saddle, tube(seat, new THREE.Vector3(saddleX, 0, B.saddle.z - 0.04), 0.014, dark));
    // Federgabel: Krone unter dem Steuerrohr, Standrohre (blank) und Tauchrohre bis zur Achse, beidseitig
    const crown = headBot.clone().add(new THREE.Vector3(0.01, 0, -0.03));
    for (const y of [-0.07, 0.07]) {
      const top = crown.clone().setY(y), axle = front.clone().setY(y);
      const mid = top.clone().lerp(axle, 0.45);
      this.bike.add(tube(top, mid, 0.017, stanchionMat), tube(mid, axle, 0.022, forkMat));
    }
    this.bike.add(tube(crown.clone().setY(-0.08), crown.clone().setY(0.08), 0.02, forkMat));
    // Vorbau und Lenker mit Rise: von der Klemmung hoch zu den Griffen
    const steerTop = headTop.clone().add(new THREE.Vector3(-0.011, 0, 0.03));
    const clamp = new THREE.Vector3(B.grip[0], 0, steerTop.z + 0.005);
    this.bike.add(tube(headTop, steerTop, 0.017, dark), tube(steerTop, clamp, 0.02, dark));
    const gripL = V(B.grip, B.barHalf), gripR = V(B.grip, -B.barHalf);
    const bendL = new THREE.Vector3(clamp.x, 0.16, clamp.z), bendR = bendL.clone().setY(-0.16);
    this.bike.add(tube(bendR, bendL, 0.016, dark), tube(bendL, gripL, 0.014, dark), tube(bendR, gripR, 0.014, dark));
    for (const g of [gripL, gripR]) this.bike.add(tube(g.clone().setY(g.y * 0.8), g, 0.018, dark));
    // Kettenblatt und Kurbeln (waagerecht), Single Speed
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.008, 6, 28), rimMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.copy(bb).setY(-0.05);
    this.bike.add(ring, tube(bb.clone().add(new THREE.Vector3(B.crankX, -0.12, 0.01)), bb.clone().setY(-0.12), 0.012, dark),
      tube(bb.clone().add(new THREE.Vector3(-B.crankX, 0.12, 0.01)), bb.clone().setY(0.12), 0.012, dark), tube(bb.clone().setY(-0.12), bb.clone().setY(0.12), 0.012, dark));

    const limb = (r1: number, r2: number, mat: THREE.Material, list: THREE.Mesh[]) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, 1, 10), mat);
      m.castShadow = true;
      list.push(m);
      this.body.add(m);
    };
    const shoeMat = new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.9 });
    for (let i = 0; i < 2; i++) {
      limb(0.075, 0.06, pants, this.thighs);
      limb(0.055, 0.045, pants, this.shins);
      limb(0.05, 0.042, shirt, this.uppers);
      limb(0.04, 0.035, skin, this.fores);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.1, 0.08), shoeMat);
      shoe.castShadow = true;
      this.shoes.push(shoe);
      this.body.add(shoe);
    }
    this.torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.42, 4, 10), shirt);
    this.torso.castShadow = true;
    this.head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), helmet);
    this.head.castShadow = true;
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), skin);
    face.position.set(0.04, 0, -0.03);
    this.head.add(face);
    this.body.add(this.torso, this.head);

    this.lean.add(this.bike, this.body);
    this.yaw.add(this.lean);
    this.root.add(this.yaw);
  }

  /** Lage aus dem Physikzustand übernehmen */
  update(dt: number): void {
    this.share = Number.isNaN(this.share) ? this.sim.bodyShare : this.share + (this.sim.bodyShare - this.share) * Math.min(1, dt * (this.sim.state.air || this.sinceAir < 0.25 ? 12 : 40));
    const sim = this.sim, st = sim.state, tr = sim.track, wb = sim.params.wheelbase, M = sim.mass, mr = sim.params.riderMass;
    const s = st.s, p = tr.at(s);
    let mid: number;
    const tv = sim.tumbleView();
    let px = p.x, py = p.y, head = p.heading, rootS = s;
    if (tv) {
      // Purzeln: Rad liegt mit dem Hinterrad-Aufstandspunkt bei tv, der Fahrer dreht mit
      this.pitch = tv.th;
      const xc = wb / 2 - this.off, q = tr.at(tv.s + xc * Math.cos(tv.th));
      rootS = tv.s + xc * Math.cos(tv.th);
      px = q.x; py = q.y; head = q.heading;
      mid = tv.z + xc * Math.sin(tv.th);
    } else if (st.air) {
      mid = st.air.z - (mr / M) * st.h;
      this.pitch = st.pitch;
    } else {
      // Schwerpunkt sitzt näher am Hinterrad: Hinterrad (1 − r)·wb dahinter, Vorderrad r·wb davor.
      // Auf einem Rad (Manual) dreht das Rad um den Reifen, der noch am Boden ist.
      const r = this.share, zf = tr.surfaceZ(s + r * wb, 0), zr = tr.surfaceZ(s - (1 - r) * wb, 0);
      this.pitch = Math.atan2(zf - zr, wb) + st.pitch;
      mid = st.pitch >= 0 ? zr + (1 - r) * wb * Math.sin(this.pitch) : zf - r * wb * Math.sin(this.pitch);
    }
    // Räder nie im Boden: kippt das Rad um den Aufstandspunkt (Physik), wandert die Achse und der Reifen taucht ein
    // (R·(1 − cos)). Das ganze Modell so weit anheben, bis der tiefere Reifen gerade aufsitzt.
    if (!tv) {
      const R = sim.params.bike.wheelR, c = Math.cos(this.pitch), sn = Math.sin(this.pitch);
      let lift = -Infinity;
      for (const x of [-wb / 2, wb / 2]) {
        const lx = x + this.off, ax = lx * c - R * sn, az = mid + lx * sn + R * c;
        lift = Math.max(lift, tr.surfaceZ(rootS + ax, 0) + R - az);
      }
      // weich: nach einer Landung (in der Luft war es angehoben) sinkt es in ~0,1 s ab statt mit einem Ruck
      this.lift = Math.max(lift, this.lift * Math.exp(-dt / 0.06), 0);
      mid += this.lift;
    }
    this.root.position.set(px, py, mid);
    this.yaw.rotation.z = head;
    this.bike.rotation.y = -this.pitch;
    this.bike.position.set(this.off * Math.cos(this.pitch), 0, this.off * Math.sin(this.pitch));
    // Schräglage: so viel, dass Schwerkraft und Fliehkraft zusammen durch die Reifen gehen
    const want = st.air ? this.roll : Math.atan2(st.v * st.v * p.kappaH, sim.params.g);
    this.roll += (want - this.roll) * Math.min(1, dt * 8);
    this.lean.rotation.x = -this.roll;
    this.spin -= (st.v * dt) / sim.params.bike.wheelR;
    for (const w of this.wheels) w.rotation.z = this.spin; // um die eigene Achse (lokal z = quer zum Rad)

    // Fahrer: tief = Attack-Position (Hüfte weit hinten, Oberkörper fast waagerecht, Kopf über dem Lenker),
    // gestreckt = aufrechter. u = 0 ganz tief, 1 ganz gestreckt.
    const P = sim.params, uh = Math.min(1, Math.max(0, (st.h - P.comLow) / (P.comHigh - P.comLow)));
    // In der Luft beim Anziehen kommt das Rad hoch, der Oberkörper bleibt oben: Haltung vom Absprung halten, nur die Beine falten sich
    if (st.air && !this.wasAir) this.airU = uh;
    this.wasAir = !!st.air;
    const poseWant = st.air ? Math.max(uh, this.airU) : uh;
    // nach dem Aufsetzen den Oberkörper weich aus der Flughaltung zurückholen (sonst schnappt er in einem Bild um)
    this.sinceAir = st.air ? 0 : this.sinceAir + dt;
    const rate = st.air ? 15 : this.sinceAir < 0.25 ? 12 : 40;
    this.poseU = Number.isNaN(this.poseU) ? poseWant : this.poseU + (poseWant - this.poseU) * Math.min(1, dt * rate);
    const u = this.poseU;
    // Kippt das Rad (Manual, Drehung in der Luft), dreht sich der Fahrer mit: er hält sich immer am Rad fest
    // Im Manual steht er frei hinter dem hochgekippten Rad (dreht nur mit, wenn ihn das Rad mitreißt)
    // Gelände-Neigung unter dem Rad (in der Luft: unter der aktuellen Stelle), geglättet: beim Aufsetzen springt sie sonst
    if (!tv) {
      const want = st.air ? sim.chordPitch(st.s) : this.pitch - st.pitch;
      this.chord += (want - this.chord) * Math.min(1, dt * (st.air ? 6 : 20));
    }
    // Neigung des Fahrers: nach dem Aufsetzen richtet er sich aus der Flughaltung weich auf (die Physik stellt ihn sofort senkrecht)
    const tiltNow = sim.riderTilt;
    this.tiltS = !st.air && this.sinceAir < 0.3 ? this.tiltS + (tiltNow - this.tiltS) * Math.min(1, dt * 12) : tiltNow;
    const rel = tv ? tv.th : this.tiltS + (this.rigid ? this.chord : 0);
    const rot = (v: THREE.Vector3) => { const c = Math.cos(rel), sn = Math.sin(rel); return new THREE.Vector3(v.x * c - v.z * sn, v.y, v.x * sn + v.z * c); };
    // Haltung wie in der Physik (Hüfte folgt der echten Höhe, damit der Hintern auch beim Anziehen über dem Hinterrad bleibt);
    // nur die Neigung des Oberkörpers hält in der Luft die Haltung vom Absprung
    // Griffe im Körper-Koordinatensystem (Rad gegen Körper um die Steigung geneigt); zurückgelehnt Arme strecken (Stick)
    const relBike = this.pitch - rel, cb = Math.cos(relBike), sb = Math.sin(relBike), hx0 = P.bike.grip[0] + this.off, gz = P.bike.grip[1];
    const ps = riderPose(st.h, this.share, P, u, { hand: [hx0 * cb - gz * sb, hx0 * sb + gz * cb], reach: Math.max(0, -sim.shift), prefer: this.lastTilt, headLimit: true });
    // Rücklage (Stick zurück): der Oberkörper neigt sich stetig von der Grundhaltung zur Endstellung, je weiter der Körper
    // auf dem Weg ist (Stickweg), statt sich unterwegs erst aufzurichten und am Ende flach zu klappen (Jannik)
    const tEnd = sim.shift < 0 && !tv ? sim.backEndTilt() : NaN;
    if (!Number.isNaN(tEnd)) {
      // Fortschritt: wie weit die Verteilung schon Richtung Endstellung ist (in der Hocke ändert sie sich kaum: dann der Stickweg)
      const rEnd = sim.backShareEnd, span = rEnd - P.rearShare;
      const q = span > 0.08 ? Math.max(0, Math.min(1, (this.share - P.rearShare) / span)) : Math.min(1, -sim.shift);
      const t0 = riderPose(st.h, P.rearShare, P, u, { hand: [hx0 * cb - gz * sb, hx0 * sb + gz * cb], reach: 0, headLimit: true }).tilt;
      // Brust nicht in den Lenker: näher am Griff als in der Haltung aus der Physik (bzw. ARM_MIN) richtet er sich auf
      const hd: [number, number] = [hx0 * cb - gz * sb, hx0 * sb + gz * cb];
      const dist = (t: number) => Math.hypot(ps.hip[0] + TORSO * Math.cos(t) - hd[0], ps.hip[1] + TORSO * Math.sin(t) - hd[1]);
      const dMin = Math.min(ARM_MIN, dist(ps.tilt)) - 1e-3, near = (t: number) => dist(t) < dMin;
      const tI = t0 + (tEnd - t0) * q;
      // Arme dabei gestreckt (Jannik: Arme und Beine bleiben gestreckt, der Körper sinkt im Bogen übers Hinterrad):
      // die Neigung nahe tI, bei der die Arme so lang sind wie gewollt (ab dem ersten Stück zurück ganz gestreckt)
      const d0 = dist(t0), want = d0 + (ARM_REACH - d0) * Math.min(1, 4 * -sim.shift);
      const cost = (t: number) => Math.abs(dist(t) - want) + 0.03 * Math.abs(t - tI);
      let best = tI;
      for (let k = -30; k <= 30; k++) { const t = tI + k * 0.02; if (t > 0 && t < 1.5 && cost(t) < cost(best)) best = t; }
      ps.tilt = best;
      for (let k = 0; k < 40 && near(ps.tilt) && ps.tilt < 1.4; k++) ps.tilt += 0.02;
      const c = Math.cos(ps.tilt), sn = Math.sin(ps.tilt);
      ps.shoulder = [ps.hip[0] + TORSO * c, ps.hip[1] + TORSO * sn];
      ps.head = [ps.shoulder[0] + 0.16 * c + 0.04, ps.shoulder[1] + 0.16 * sn + 0.11];
    }
    // Oberkörperneigung geglättet (Gelände ändert sie sonst ruckartig); Arme/Beine gleicht das Nachrücken unten aus
    if (this.lastTilt !== undefined && !tv) {
      const t = this.lastTilt + (ps.tilt - this.lastTilt) * Math.min(1, dt * 12), c = Math.cos(t), sn = Math.sin(t);
      ps.tilt = t; ps.shoulder = [ps.hip[0] + TORSO * c, ps.hip[1] + TORSO * sn];
      ps.head = [ps.shoulder[0] + 0.16 * c + 0.04, ps.shoulder[1] + 0.16 * sn + 0.11];
    }
    this.lastTilt = ps.tilt;
    let hip: THREE.Vector3, shoulder: THREE.Vector3;
    if (!tv && !st.air && st.pitch !== 0) {
      // Manual: der Fahrer steht frei hinter dem Rad, wie er bei der Neigung pf (= Rad gegen Fahrer) stünde, mit den Füßen
      // auf dem Boden unter ihm (der Bezugspunkt hebt sich mit dem Rad, er nicht). Reißt ihn das Rad mit (rel > 0),
      // dreht diese Haltung starr mit dem Rad um den Hinterreifen weiter: Lenker und Brust behalten ihren Abstand.
      // Drehpunkt: Hinterreifen (Front hoch) bzw. Vorderreifen (Heck hoch, z. B. Landung vorn zuerst)
      const r = this.share, dPiv = st.pitch > 0 ? -(1 - r) * wb : r * wb, pf = this.pitch - rel;
      const zPiv = mid + dPiv * Math.sin(this.pitch), midF = zPiv - dPiv * Math.sin(pf);
      const k = Math.min(1, Math.abs(st.pitch - sim.riderTilt) / 0.05);
      const cf = dPiv * Math.cos(pf), c0 = dPiv * Math.cos(this.pitch), c = Math.cos(rel), sn = Math.sin(rel);
      const place = (q: [number, number]) => {
        const dx = q[0] - cf, dz = q[1] + (p.z + this.lift - midF) * k + midF - zPiv;
        return new THREE.Vector3(c0 + dx * c - dz * sn, 0, zPiv + dx * sn + dz * c - mid);
      };
      hip = place(ps.hip); shoulder = place(ps.shoulder);
    } else {
      hip = rot(new THREE.Vector3(ps.hip[0], 0, ps.hip[1]));
      shoulder = rot(new THREE.Vector3(ps.shoulder[0], 0, ps.shoulder[1]));
    }
    // Punkte am Rad mit der Neigung des Rads mitdrehen
    const onBike = (x: number, y: number, z: number) => {
      const c = Math.cos(this.pitch), sn = Math.sin(this.pitch);
      x += this.off;
      return new THREE.Vector3(x * c - z * sn, y, x * sn + z * c);
    };
    // Glieder nie länger als gestreckt: reicht es (z. B. kurz beim Umschwingen) nicht, rückt der Körper ein Stück nach
    const Bk = P.bike, feet = [1, -1].map(side => onBike(Bk.bb[0] - side * Bk.crankX, side * 0.13, Bk.bb[1] + 0.01));
    const hands = [1, -1].map(side => onBike(Bk.grip[0], side * (Bk.barHalf - 0.08), Bk.grip[1]));
    for (let i = 0; i < 2; i++) {
      const hs = hip.clone().setY(i ? -0.1 : 0.1), d = hs.distanceTo(feet[i]);
      if (d > 2 * LEG) { const mv = feet[i].clone().sub(hs).setY(0).normalize().multiplyScalar(d - 2 * LEG); hip.add(mv); shoulder.add(mv); }
    }
    for (let i = 0; i < 2; i++) {
      const ss = shoulder.clone().setY(i ? -0.19 : 0.19), d = ss.distanceTo(hands[i]);
      if (d > 2 * ARM) { const mv = hands[i].clone().sub(ss).setY(0).normalize().multiplyScalar(d - 2 * ARM); hip.add(mv); shoulder.add(mv); }
    }
    const dir = shoulder.clone().sub(hip).normalize();
    const xz = (v: THREE.Vector3): [number, number] => [v.x, v.z];
    const bp = (x: number, z: number) => xz(onBike(x, 0, z));
    const knees: [number, number][] = [], elbows: [number, number][] = [];
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1;
      // Pedale waagerecht, ein Fuß vorn, einer hinten
      const foot = feet[i];
      const hipS = hip.clone().setY(side * 0.1);
      const knee = joint(hipS, foot, LEG, LEG, new THREE.Vector3(1, side * 0.25, 0.2));
      knees.push(xz(knee));
      setBetween(this.thighs[i], hipS, knee);
      setBetween(this.shins[i], knee, foot);
      this.shoes[i].position.copy(foot).add(new THREE.Vector3(0.03, 0, -0.03));
      this.shoes[i].rotation.y = -this.pitch;
      const hand = hands[i];
      const sh = shoulder.clone().setY(side * 0.19);
      // Ellbogen nach außen und etwas nach hinten, wie in der Attack-Position
      const elbow = joint(sh, hand, ARM, ARM, new THREE.Vector3(-0.4, side * 1, -0.3));
      elbows.push(xz(elbow));
      setBetween(this.uppers[i], sh, elbow);
      setBetween(this.fores[i], elbow, hand);
    }
    setBetween(this.torso, hip, shoulder, 0.6);
    this.torso.position.copy(hip).addScaledVector(dir, TORSO / 2);
    // Kopf vor den Schultern, Blick nach vorn
    this.head.position.copy(shoulder).addScaledVector(dir, 0.16).add(rot(new THREE.Vector3(0.04, 0, 0.11)));
    const Bg = P.bike, R = Bg.wheelR;
    // auch der Fahrer taucht nie ein (Hintern, Schultern, Kopf kurz vor dem Purzeln): sonst alles anheben
    if (!tv) {
      let pen = 0;
      for (const [q, rad] of [[hip, 0.1], [shoulder, 0.08], [this.head.position, 0.12]] as [THREE.Vector3, number][]) {
        pen = Math.max(pen, tr.surfaceZ(rootS + q.x, 0) - (mid + q.z - rad));
      }
      if (pen > 0) { mid += pen; this.root.position.z = mid; }
    }
    this.side = {
      s: rootS, z: mid,
      bike: {
        rear: bp(-wb / 2, R), front: bp(wb / 2, R), bb: bp(...Bg.bb), seat: bp(...Bg.seatCluster), headTop: bp(...Bg.headTop),
        headBot: bp(...Bg.headBottom), grip: bp(...Bg.grip), saddle0: bp(Bg.saddle.x0, Bg.saddle.z), saddle1: bp(Bg.saddle.x1, Bg.saddle.z),
        stem: bp(Bg.grip[0], Bg.headTop[1] + 0.035),
      },
      hip: xz(hip), shoulder: xz(shoulder), head: xz(this.head.position),
      knee: knees, foot: feet.map(xz), elbow: elbows, hand: hands.map(xz),
    };
  }
}

/**
 * Gelenk (Knie, Ellbogen) zwischen a und b bei Gliedlängen l1, l2; hint zeigt, wohin es ausweicht.
 * Ist der Abstand länger als das gestreckte Glied, liegt das Gelenk auf der Geraden.
 */
function joint(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, hint: THREE.Vector3): THREE.Vector3 {
  const ab = b.clone().sub(a), d = ab.length();
  const dir = ab.divideScalar(d || 1);
  if (d >= l1 + l2) return a.clone().addScaledVector(dir, (d * l1) / (l1 + l2));
  const dd = Math.max(d, Math.abs(l1 - l2) + 1e-3);
  const along = (l1 * l1 - l2 * l2 + dd * dd) / (2 * dd), up = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const perp = hint.clone().addScaledVector(dir, -hint.dot(dir)).normalize();
  return a.clone().addScaledVector(dir, along).addScaledVector(perp, up);
}

/** Zylinder zwischen zwei Punkten aufspannen (Höhe 1 wird auf die Länge skaliert) */
function setBetween(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, len?: number) {
  const d = b.clone().sub(a), l = d.length();
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  // Glieder werden auf die Länge gezogen; Körperteile mit fester Form (len gesetzt) bleiben, wie sie sind
  m.scale.set(1, len ? 1 : l, 1);
}
