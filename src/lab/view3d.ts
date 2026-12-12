/**
 * 3D-Ansicht fürs Haltungs-Labor: Rad und Fahrer wie im Spiel, aber halb durchsichtig, darin das Gerüst
 * (Gelenke und Glieder) deckend. Kamera mit der Maus drehen/zoomen, Steuerkreuz ← → dreht, ↓ = Seitenansicht.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { BikeGeo, XZ } from '../physics/bikes';
import { ARM, LEG } from '../physics/pose';
import { buildBike, setBetween } from '../render/bikeModel';
import type { Body } from './body';

/** seitlicher Abstand von der Radmitte (wie pose.ts: Hüfte, Fuß, Schulter, Hand) */
const HIP_Y = 0.1, FOOT_Y = 0.13, SHOULDER_Y = 0.19, HAND_Y = 0.3;
const OPACITY = 0.35;

const V = (p: XZ, y = 0) => new THREE.Vector3(p[0], y, p[1]);

/** Mittelgelenk zwischen a und c (Glieder l1, l2), gebeugt Richtung pole */
function ik3(a: THREE.Vector3, c: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3): THREE.Vector3 {
  const d = c.clone().sub(a), L = Math.min(Math.max(d.length(), 1e-6), l1 + l2 - 1e-6);
  const u = d.normalize();
  const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const n = pole.clone().addScaledVector(u, -pole.dot(u)).normalize();
  return a.clone().addScaledVector(u, x).addScaledVector(n, h);
}

export class LabView3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.05, 100);
  readonly orbit: OrbitControls;
  private scene = new THREE.Scene();
  /** alles, was am Rad hängt (Rad, Fahrer): kippt mit der Rad-Physik */
  private root = new THREE.Group();
  private bikeObj: THREE.Group | null = null;
  private skin: THREE.Mesh[] = [];
  private bones: THREE.Mesh[] = [];
  private joints: THREE.Mesh[] = [];
  private torso: THREE.Mesh;
  private head: THREE.Mesh;
  private shoes: THREE.Mesh[] = [];
  private com: THREE.Mesh;
  private comRider: THREE.Mesh;
  private comLine: THREE.Line;

  constructor(private host: HTMLElement) {
    THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
    this.camera.up.set(0, 0, 1);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    host.appendChild(this.renderer.domElement);
    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enableDamping = true;
    this.sideView();

    const sc = this.scene;
    sc.background = new THREE.Color(0x0f1411);
    sc.add(new THREE.HemisphereLight(0xffffff, 0x3a3328, 1.3));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(2, -3, 5);
    sc.add(sun);
    const grid = new THREE.GridHelper(4, 40, 0x3a4a41, 0x1d2621);
    grid.rotation.x = Math.PI / 2;
    sc.add(grid);

    sc.add(this.root);
    const mat = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, transparent: true, opacity: OPACITY, depthWrite: false });
    const pants = mat(0x343a40), shirt = mat(0xe8590c), skinM = mat(0xd9a066), helmet = mat(0xf1f3f5), shoeM = mat(0x2b2b2b);
    const limb = (r1: number, r2: number, m: THREE.Material) => {
      const x = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, 1, 12), m);
      this.skin.push(x); this.root.add(x);
    };
    // Reihenfolge je Seite: Oberschenkel, Unterschenkel, Oberarm, Unterarm
    for (let i = 0; i < 2; i++) { limb(0.075, 0.06, pants); limb(0.055, 0.045, pants); limb(0.05, 0.042, shirt); limb(0.04, 0.035, skinM); }
    for (let i = 0; i < 2; i++) {
      const sh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.08), shoeM);
      this.shoes.push(sh); this.root.add(sh);
    }
    this.torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.3, 4, 12), shirt);
    this.head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), helmet);
    this.root.add(this.torso, this.head);

    // Gerüst deckend
    const boneM = new THREE.MeshBasicMaterial({ color: 0xe9ecef });
    for (let i = 0; i < 11; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 1, 6), boneM.clone()); this.bones.push(b); this.root.add(b); }
    const jointGeo = new THREE.SphereGeometry(0.018, 10, 8);
    for (const c of [0x4dabf7, 0x4dabf7, 0xf783ac, 0xf783ac]) { const j = new THREE.Mesh(jointGeo, new THREE.MeshBasicMaterial({ color: c })); this.joints.push(j); this.root.add(j); }

    this.com = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), new THREE.MeshBasicMaterial({ color: 0x69db7c }));
    this.comRider = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), new THREE.MeshBasicMaterial({ color: 0x69db7c }));
    this.comLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0x69db7c }));
    this.root.add(this.com, this.comRider, this.comLine);
  }

  setBike(b: BikeGeo) {
    if (this.bikeObj) this.root.remove(this.bikeObj);
    const { group } = buildBike(b);
    group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m) { m.transparent = true; m.opacity = OPACITY; m.depthWrite = false; }
    });
    this.bikeObj = group;
    this.root.add(group);
  }

  sideView() {
    this.orbit.target.set(0, 0, 0.8);
    this.camera.position.set(0, -4.2, 0.95);
    this.orbit.update();
  }

  /** um die senkrechte Achse durch den Blickpunkt drehen */
  rotate(rad: number) {
    const t = this.orbit.target, p = this.camera.position.clone().sub(t);
    p.applyAxisAngle(new THREE.Vector3(0, 0, 1), rad);
    this.camera.position.copy(t).add(p);
  }

  /** Kamera um den Blickpunkt nach oben (rad > 0) oder unten schwenken, nicht über den Scheitel */
  elevate(rad: number) {
    const t = this.orbit.target, sph = new THREE.Spherical();
    const p = this.camera.position.clone().sub(t);
    // Spherical rechnet mit y oben: z-oben-Koordinaten tauschen
    sph.setFromCartesianCoords(p.x, p.z, p.y);
    sph.phi = Math.min(Math.PI / 2 + 0.35, Math.max(0.05, sph.phi - rad));
    const q = new THREE.Vector3().setFromSpherical(sph);
    this.camera.position.set(t.x + q.x, t.y + q.z, t.z + q.y);
  }

  /** Rad kippen: Winkel (rad, + = Front hoch) um die Achse bei (x, z) */
  setPitch(th: number, x: number, z: number) {
    this.root.rotation.set(0, -th, 0);
    const c = Math.cos(-th), s = Math.sin(-th);
    // Drehpunkt festhalten: Position = Drehpunkt − R·Drehpunkt (Drehung um y: x' = x cos + z sin, z' = −x sin + z cos)
    this.root.position.set(x - (x * c + z * s), 0, z - (-x * s + z * c));
  }

  setVisible(v: boolean) { this.renderer.domElement.style.display = v ? 'block' : 'none'; }

  update(bd: Body, com: XZ, comRider: XZ, red: { legs: boolean[]; arms: boolean; torso: boolean }) {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const c = this.renderer.domElement;
    if (c.width !== Math.floor(w * this.renderer.getPixelRatio()) || c.height !== Math.floor(h * this.renderer.getPixelRatio())) {
      this.renderer.setSize(w, h);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    // Seiten: Index 0 = hinteres Pedal (links, +y), 1 = vorderes Pedal (rechts, −y)
    const sides = [1, -1];
    const pts: THREE.Vector3[][] = [];
    sides.forEach((sg, i) => {
      const hip = V(bd.hip, sg * HIP_Y), foot = V(bd.feet[i], sg * FOOT_Y);
      const sh = V(bd.shoulder, sg * SHOULDER_Y), hand = V(bd.grip, sg * HAND_Y);
      const knee = ik3(hip, foot, LEG, LEG, new THREE.Vector3(1, sg * 0.15, 0));
      const elbow = ik3(sh, hand, ARM, ARM, new THREE.Vector3(-0.35, sg * 1, -0.2));
      pts.push([hip, knee, foot, sh, elbow, hand]);
      const k = i * 4;
      setBetween(this.skin[k], hip, knee); setBetween(this.skin[k + 1], knee, foot);
      setBetween(this.skin[k + 2], sh, elbow); setBetween(this.skin[k + 3], elbow, hand);
      this.shoes[i].position.copy(foot).add(new THREE.Vector3(0.02, 0, 0.03));
      const b = i * 4;
      setBetween(this.bones[b], hip, knee); setBetween(this.bones[b + 1], knee, foot);
      setBetween(this.bones[b + 2], sh, elbow); setBetween(this.bones[b + 3], elbow, hand);
      const lc = red.legs[i] ? 0xff6b6b : 0xe9ecef, ac = red.arms ? 0xff6b6b : 0xe9ecef;
      for (const [j, col] of [[b, lc], [b + 1, lc], [b + 2, ac], [b + 3, ac]] as const) (this.bones[j].material as THREE.MeshBasicMaterial).color.setHex(col);
      this.joints[i].position.copy(hip);
      this.joints[2 + i].position.copy(sh);
    });
    const hipM = V(bd.hip), shM = V(bd.shoulder), headP = V(bd.head);
    setBetween(this.bones[8], pts[0][0], pts[1][0]);
    setBetween(this.bones[9], pts[0][3], pts[1][3]);
    setBetween(this.bones[10], hipM, shM);
    (this.bones[10].material as THREE.MeshBasicMaterial).color.setHex(red.torso ? 0xffd43b : 0xe9ecef);
    // Rumpf: Kapsel zwischen Hüfte und Schulter, so lang wie der Abstand
    setBetween(this.torso, hipM, shM, 1);
    const tl = hipM.distanceTo(shM);
    this.torso.scale.set(1, Math.max(0.3, tl / 0.54), 1);
    this.head.position.copy(headP);
    this.com.position.copy(V(com));
    this.comRider.position.copy(V(comRider));
    (this.comLine.geometry as THREE.BufferGeometry).setFromPoints([V([com[0], 0]), V(com)]);
    this.orbit.update();
    this.renderer.render(this.scene, this.camera);
  }
}
