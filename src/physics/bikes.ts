/**
 * Räder zur Auswahl. Maße in Metern in der Seitenansicht: x nach vorn ab der Mitte zwischen den Achsen, z über dem Boden.
 * Physik (Radstand, Masse, Reichweite von Armen und Beinen, Platz für Körper und Hintern) und Bild nehmen alles von hier.
 */
export type XZ = [number, number];

export interface BikeGeo {
  id: string;
  label: string;
  wheelbase: number;
  /** Radius über den Reifen */
  wheelR: number;
  mass: number;
  /** Höhe des Rad-Schwerpunkts */
  comZ: number;
  /** Tretlager; Pedale waagerecht, je crankX vor und hinter dem Tretlager */
  bb: XZ;
  crankX: number;
  /** Sitzrohr oben (Knoten Sitz-/Oberrohr), Steuerrohr oben und unten */
  seatCluster: XZ;
  headTop: XZ;
  headBottom: XZ;
  /** Griffe (Mitte des Griffs), halbe Lenkerbreite */
  grip: XZ;
  barHalf: number;
  /** Sattel: Oberkante, von x0 (hinten) bis x1 (vorn) */
  saddle: { x0: number; x1: number; z: number };
  /** Rohrdicke Rahmen (Radius) fürs Bild und für den Abstand zum Oberrohr */
  tubeR: number;
  colors: { frame: number; fork: number; stanchion: number; parts: number; tire: number };
}

/** bisheriges allgemeines Pumptrack-Rad */
export const GENERIC: BikeGeo = {
  id: 'generic',
  label: 'Pumptrack-Rad (allgemein)',
  wheelbase: 1.15,
  wheelR: 0.33,
  mass: 13,
  comZ: 0.45,
  bb: [-0.05, 0.32],
  crankX: 0.09,
  seatCluster: [-0.2, 0.72],
  headTop: [0.425, 0.75],
  headBottom: [0.45, 0.65],
  grip: [0.375, 0.95],
  barHalf: 0.38,
  saddle: { x0: -0.38, x1: -0.12, z: 0.84 },
  tubeR: 0.022,
  colors: { frame: 0x1f6feb, fork: 0x1f6feb, stanchion: 0x1f6feb, parts: 0x222222, tire: 0x222222 },
};

/**
 * COMMENCAL Absolut (Bomber, Pure White), 26", Größe L. Herstellerwerte: Reach 440, Stack 566, Lenkwinkel 69°,
 * Sitzwinkel 72°, Steuerrohr 120, Sitzrohr 310, Kettenstreben 390, Tretlager −25 (unter den Achsen), Radstand 1082,
 * Gabel 470 (Marzocchi Bomber DJ, 100 mm). Reifen ca. 2,4" (Radius 0,34 m), Kurbel 165 mm.
 * Nicht angegeben und geschätzt: Lenker 780 mm mit ca. 50 mm Rise, Vorbau 40 mm, Sattel ganz versenkt, Gewicht 13 kg.
 */
export const ABSOLUT_L: BikeGeo = (() => {
  const wb = 1.082, R = 0.34, rad = (d: number) => (d * Math.PI) / 180;
  const rearX = -wb / 2;
  const bb: XZ = [rearX + Math.sqrt(0.39 ** 2 - 0.025 ** 2), R - 0.025];
  const headTop: XZ = [bb[0] + 0.44, bb[1] + 0.566];
  const ha = rad(69), sa = rad(72);
  const headBottom: XZ = [headTop[0] + 0.12 * Math.cos(ha), headTop[1] - 0.12 * Math.sin(ha)];
  const seatCluster: XZ = [bb[0] - 0.31 * Math.cos(sa), bb[1] + 0.31 * Math.sin(sa)];
  // Steuerrohr verlängert (Spacer/Vorbau ca. 3 cm), Vorbau 40 mm nach vorn, Lenker 50 mm hoch
  const grip: XZ = [headTop[0] - 0.03 * Math.cos(ha) + 0.04, headTop[1] + 0.03 * Math.sin(ha) + 0.05];
  return {
    id: 'absolut-l',
    label: 'COMMENCAL Absolut 26" (L)',
    wheelbase: wb,
    wheelR: R,
    mass: 11.5,
    comZ: 0.42,
    bb,
    crankX: 0.08,
    seatCluster,
    headTop,
    headBottom,
    grip,
    barHalf: 0.39,
    // Sattel ganz unten auf dem Sitzrohr (Stütze ca. 4 cm, Sattel 5 cm hoch)
    saddle: { x0: seatCluster[0] - 0.18, x1: seatCluster[0] + 0.08, z: seatCluster[1] + 0.09 },
    tubeR: 0.026,
    colors: { frame: 0xf4f4f2, fork: 0x1b1b1b, stanchion: 0xb9bec4, parts: 0x1b1b1b, tire: 0x2a2a2a },
  };
})();

export const BIKES: BikeGeo[] = [ABSOLUT_L, GENERIC];
export const DEFAULT_BIKE = ABSOLUT_L;
