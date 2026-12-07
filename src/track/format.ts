/** Dateiformat, das der Flowtrail Planer mit „Fürs Game“ schreibt (`*.track.json`). */
export interface TrackFile {
  format: 'pumptrack-track';
  version: 1;
  name: string;
  /** Rundkurs: Station `length` ist wieder Station 0 */
  closed: boolean;
  /** Länge der Mittellinie in m */
  length: number;
  /** Abstand der Stützstellen in m */
  step: number;
  /** Station, an der die Fahrt beginnt (Start-Markierung im Planer) */
  start: number;
  /** Fahrbahnbreite in m */
  width: number;
  origin: { lat: number; lng: number };
  samples: {
    /** Station in m */
    s: number[];
    /** Ost in m, relativ zu `origin` */
    x: number[];
    /** Nord in m, relativ zu `origin` */
    y: number[];
    /** Höhe der Fahrfläche in m (Gelände + Features) */
    z: number[];
    /** Höhe der Features über dem Gelände in m */
    h: number[];
    /** Querneigung als Steigung quer zur Fahrtrichtung, positiv = links höher */
    bank: number[];
    /** Fahrtrichtung in rad (0 = Ost, gegen den Uhrzeigersinn) */
    hd: number[];
  };
  /**
   * Querprofil (optional, ältere Exporte haben es nicht): Höhe der Fahrfläche inkl. Gelände
   * an den Abständen `d` (m links der Mittellinie), je Stützstelle eine Zeile in `z`.
   */
  cross?: { d: number[]; z: number[][] };
  features: {
    id: string;
    catId: string;
    name: string;
    category: string;
    s: number;
    length: number;
    height: number | null;
  }[];
}

export function parseTrackFile(json: unknown): TrackFile {
  const t = json as Partial<TrackFile>;
  if (!t || t.format !== 'pumptrack-track') throw new Error('Keine Streckendatei (format "pumptrack-track" fehlt).');
  if (t.version !== 1) throw new Error(`Streckenformat Version ${String(t.version)} wird nicht unterstützt.`);
  const s = t.samples;
  if (!s || !Array.isArray(s.s) || s.s.length < 4) throw new Error('Streckendatei hat zu wenige Stützstellen.');
  const n = s.s.length;
  for (const k of ['x', 'y', 'z', 'h', 'bank', 'hd'] as const) {
    if (!Array.isArray(s[k]) || s[k].length !== n) throw new Error(`Spalte "${k}" fehlt oder hat die falsche Länge.`);
  }
  if (t.cross && (!Array.isArray(t.cross.d) || t.cross.z.length !== n || t.cross.z.some(r => r.length !== t.cross!.d.length))) {
    throw new Error('Querprofil "cross" passt nicht zu den Stützstellen.');
  }
  return t as TrackFile;
}
