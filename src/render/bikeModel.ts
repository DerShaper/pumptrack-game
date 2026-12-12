import * as THREE from 'three';
import type { BikeGeo } from '../physics/bikes';

/** Rad aus einfachen Formen (x nach vorn ab Radmitte, y quer, z hoch). Für Spiel und Labor. */
export function buildBike(B: BikeGeo): { group: THREE.Group; wheels: THREE.Mesh[] } {
  const group = new THREE.Group(), wheels: THREE.Mesh[] = [];
  const wb = B.wheelbase, R = B.wheelR, C = B.colors;
  const dark = new THREE.MeshStandardMaterial({ color: C.parts, roughness: 0.6 });
  const tireMat = new THREE.MeshStandardMaterial({ color: C.tire, roughness: 0.9 });
  const frameMat = new THREE.MeshStandardMaterial({ color: C.frame, roughness: 0.35, metalness: 0.2 });
  const forkMat = new THREE.MeshStandardMaterial({ color: C.fork, roughness: 0.5, metalness: 0.2 });
  const stanchionMat = new THREE.MeshStandardMaterial({ color: C.stanchion, roughness: 0.25, metalness: 0.8 });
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
    wheels.push(w);
    group.add(w);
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
  group.add(tube(seat, headTop.clone().lerp(headBot, 0.25), t, frameMat), tube(bb, headBot.clone().lerp(headTop, 0.2), t * 1.25, frameMat),
    tube(bb, seat, t, frameMat), tube(headBot, headTop, t * 1.35, frameMat));
  for (const y of [-0.06, 0.06]) {
    group.add(tube(bb.clone().setY(y * 0.6), rear.clone().setY(y), t * 0.7, frameMat), tube(seat.clone().setY(y * 0.3), rear.clone().setY(y), t * 0.6, frameMat));
  }
  // Sattel ganz versenkt auf kurzer Stütze
  const saddleX = (B.saddle.x0 + B.saddle.x1) / 2, saddleLen = B.saddle.x1 - B.saddle.x0;
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(saddleLen, 0.12, 0.05), dark);
  saddle.position.set(saddleX, 0, B.saddle.z - 0.025);
  saddle.castShadow = true;
  group.add(saddle, tube(seat, new THREE.Vector3(saddleX, 0, B.saddle.z - 0.04), 0.014, dark));
  // Federgabel: Krone unter dem Steuerrohr, Standrohre (blank) und Tauchrohre bis zur Achse, beidseitig
  const crown = headBot.clone().add(new THREE.Vector3(0.01, 0, -0.03));
  for (const y of [-0.07, 0.07]) {
    const top = crown.clone().setY(y), axle = front.clone().setY(y);
    const mid = top.clone().lerp(axle, 0.45);
    group.add(tube(top, mid, 0.017, stanchionMat), tube(mid, axle, 0.022, forkMat));
  }
  group.add(tube(crown.clone().setY(-0.08), crown.clone().setY(0.08), 0.02, forkMat));
  // Vorbau und Lenker mit Rise: von der Klemmung hoch zu den Griffen
  const steerTop = headTop.clone().add(new THREE.Vector3(-0.011, 0, 0.03));
  const clamp = new THREE.Vector3(B.grip[0], 0, steerTop.z + 0.005);
  group.add(tube(headTop, steerTop, 0.017, dark), tube(steerTop, clamp, 0.02, dark));
  const gripL = V(B.grip, B.barHalf), gripR = V(B.grip, -B.barHalf);
  const bendL = new THREE.Vector3(clamp.x, 0.16, clamp.z), bendR = bendL.clone().setY(-0.16);
  group.add(tube(bendR, bendL, 0.016, dark), tube(bendL, gripL, 0.014, dark), tube(bendR, gripR, 0.014, dark));
  for (const g of [gripL, gripR]) group.add(tube(g.clone().setY(g.y * 0.8), g, 0.018, dark));
  // Kettenblatt und Kurbeln (waagerecht), Single Speed
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.008, 6, 28), rimMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.copy(bb).setY(-0.05);
  group.add(ring, tube(bb.clone().add(new THREE.Vector3(B.crankX, -0.12, 0.01)), bb.clone().setY(-0.12), 0.012, dark),
    tube(bb.clone().add(new THREE.Vector3(-B.crankX, 0.12, 0.01)), bb.clone().setY(0.12), 0.012, dark), tube(bb.clone().setY(-0.12), bb.clone().setY(0.12), 0.012, dark));

  return { group, wheels };
}

export function setBetween(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, len?: number) {
  const d = b.clone().sub(a), l = d.length();
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  // Glieder werden auf die Länge gezogen; Körperteile mit fester Form (len gesetzt) bleiben, wie sie sind
  m.scale.set(1, len ? 1 : l, 1);
}
