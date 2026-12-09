import { DEFAULT_BIKE, type BikeGeo } from './bikes';
/**
 * Startwerte der Fahrphysik. Alle Werte sollen später im Spiel einstellbar sein.
 * Rollwiderstand und Luftwiderstand stammen aus dem bisherigen Spielmodus des Planers, damit man vergleichen kann.
 */
export interface PhysicsParams {
  /** Masse des Fahrers in kg */
  riderMass: number;
  /** Masse des Rads in kg */
  /** Rad (Geometrie, Aussehen); wheelbase und bikeMass kommen von dort */
  bike: BikeGeo;
  bikeMass: number;
  /** Radstand in m: der Rahmen sieht die Strecke gemittelt über Vorder- und Hinterrad */
  wheelbase: number;
  /**
   * Anteil des Gewichts auf dem Hinterrad (0,5 = mittig). In der Attack-Position hängt die Hüfte hinter dem Tretlager,
   * der Schwerpunkt liegt also näher am Hinterrad. Bestimmt, wo zwischen den Rädern der Rahmen die Strecke abgreift.
   */
  rearShare: number;
  /** Gewichtsverlagerung am Stick: so viel Lastanteil verschiebt ganz vor/zurück, Grenzen, und wie schnell (ganzer Weg je s) */
  shiftRange: number;
  /** Körper vor/zurück: größte Beschleunigung (m/s²) und wirksame Masse × Hebelhöhe, mit der Abbremsen am Rad dreht (kg·m) */
  shiftAccel: number;
  /** Trägheitsradius des Rads um seinen Schwerpunkt (m), fürs Kippen */
  bikeGyration: number;
  /** größtes Moment, das Arme und Beine beim Reißen und Schieben aufs Rad bringen (Nm) */
  armTorque: number;
  /** größtes Kippmoment beim Abfangen einer Rückwärtsbewegung am Lenker (N·m) */
  catchTorque: number;
  manualCoupling: number;
  buttBehind: number;
  /** wie stark der Lenker hochgezogen wird, wenn die gestreckten Arme beim Aufstehen nicht mehr reichen (Nm je m) */
  armStiffness: number;
  rearShareMin: number;
  rearShareMax: number;
  /** im Manual (Vorderrad hoch) kann er so weit hinten stehen, wie die Arme am hochgekippten Lenker reichen */
  rearShareManual: number;
  shiftRate: number;
  /** Größte Neigung (Fahrer berührt spätestens dann den Boden), Drehung in der Luft je Vorlehnen (rad/s²) */
  pitchMax: number;
  /** Fahrer liegt am Boden: Abstützen/Hochdrücken mit Gewichtsverlagerung (rad/s² bei voller Eingabe), Schleifbremse (m/s²) */
  pushUp: number;
  /** so nah muss ein Körperteil am Boden sein, damit er sich abstützen kann (Armlänge), m */
  pushReach: number;
  groundDrag: number;
  airRotate: number;
  /** wie schnell Arme und Beine das Rad in der Luft drehen können (rad/s²) */
  airSpinAccel: number;
  /** Rollwiderstandsbeiwert */
  crr: number;
  /** cw · A in m² */
  cdA: number;
  /** Luftdichte in kg/m³ */
  airDensity: number;
  /** Haftreibung Reifen/Boden */
  mu: number;
  /** Höhe des Fahrer-Schwerpunkts über dem Boden (entlang der Flächennormalen): ganz tief und ganz gestreckt, in m */
  comLow: number;
  comHigh: number;
  /** größte Druckkraft der Beine als Vielfaches der Gewichtskraft des Fahrers */
  maxLegForce: number;
  /** größte Zugkraft an Lenker und Pedalen (Rad in der Luft anziehen) als Vielfaches der Gewichtskraft des Fahrers */
  maxPullForce: number;
  /** größte Streckgeschwindigkeit (hochdrücken) in m/s */
  maxLegSpeed: number;
  /** größte Sinkgeschwindigkeit relativ zum Rad beim Lockerlassen in m/s; so schnell wird man nur, wenn die Strecke das Rad hochdrückt (Senke, Wellenanfang) */
  maxDropSpeed: number;
  /** schnelles Aufstehen zielt so weit über die gestreckte Höhe hinaus (× wie weit das Ziel der Eingabe vorauseilt): sorgt für den Absprung */
  hopFlick: number;
  /** Stickgeschwindigkeit (ganzer Weg je s), ab der ein Absprung beginnt, und ab der er voll ist */
  hopRateMin: number;
  /** Beinsteuerung: so schnell (m/s) sinkt die Hüfte höchstens, wenn sie nur durchs Zurücklehnen tiefer muss */
  leanDropSpeed: number;
  hopRateFull: number;
  /** Runterziehen am Lenker bei einem Ruck nach unten: so viel Gewicht (× Gesamtgewicht) unter null darf die Last am Rad kurz fallen */
  pullDown: number;
  /** wie stark er das Rad beim Tiefgehen immer zu sich ziehen kann (× Gesamtgewicht unter null), z. B. auf der Kuppe gegen den Nachschwung */
  crestPull: number;
  /** zusätzliche Zugkraft der Arme am Lenker beim Ruck nach unten (× Gewicht des Fahrers) */
  handPull: number;
  /** Absprung: größte Streckgeschwindigkeit, die beim Anschlag ins Rad geht (aus ganz tiefer Hocke), in m/s */
  popSpeed: number;
  /** wie stark der Absprung von der Vorspannung abhängt: Anteil Hubweg hoch diese Zahl */
  popExponent: number;
  /** Absprung aus gehaltener Hocke (ohne Vorspannung) als Anteil des vollen Absprungs */
  popStatic: number;
  /** Mehrkraft der Beine beim Strecken mit voller Vorspannung (0,4 = 40 % mehr) */
  preloadForce: number;
  /** Abfangarbeit (in m × Körpergewicht), die die Vorspannung ganz füllt */
  preloadWork: number;
  /** wie schnell die Vorspannung verfliegt (Zeitkonstante in s) */
  preloadDecay: number;
  /** so weit (m) kann der Fahrer in der Luft das Rad zum Körper ziehen (0,45 = bis in die tiefste Hocke) */
  tuckRange: number;
  /** so schnell (m/s, relativ) zieht er das Rad in der Luft höchstens heran */
  tuckSpeed: number;
  /** wie schnell die Beine die Zielhöhe anfahren, in 1/s */
  legResponse: number;
  /** Takt der Physik in Hz */
  rate: number;
  g: number;
}

export const DEFAULT_PARAMS: PhysicsParams = {
  riderMass: 75,
  bike: DEFAULT_BIKE,
  bikeMass: DEFAULT_BIKE.mass,
  wheelbase: DEFAULT_BIKE.wheelbase,
  rearShare: 0.62,
  shiftRange: 0.45,
  shiftAccel: 14,
  bikeGyration: 0.3,
  armTorque: 450,
  catchTorque: 250,
  /** Anteil der Fahrer-Trägheit, der beim Kippen durch Gewicht/Boden mitdreht (Füße/Hände am Rad, Gelenke geben nach) */
  manualCoupling: 0.5,
  /** wie weit der Hintern auf beiden Rädern hinter das hintere Sattelende darf (m) */
  buttBehind: -0.05,
  armStiffness: 6000,
  rearShareMin: 0.15,
  rearShareMax: 1.2,
  rearShareManual: 1.4,
  shiftRate: 7,
  pitchMax: 1.4,
  pushUp: 10,
  groundDrag: 3,
  pushReach: 0.4,
  airRotate: 6,
  airSpinAccel: 60,
  crr: 0.015,
  cdA: 0.55,
  airDensity: 1.2,
  mu: 0.8,
  comLow: 0.7,
  comHigh: 1.17,
  maxLegForce: 2.5,
  maxPullForce: 0.6,
  maxLegSpeed: 3,
  maxDropSpeed: 6,
  legResponse: 12,
  hopFlick: 1.2,
  popSpeed: 2.1,
  pullDown: 0.8,
  crestPull: 0.6,
  handPull: 0.6,
  hopRateMin: 6,
  leanDropSpeed: 0.6,
  hopRateFull: 14,
  popExponent: 1.1,
  tuckRange: 0.45,
  tuckSpeed: 1.6,
  popStatic: 0.6,
  preloadForce: 0.2,
  preloadWork: 0.15,
  preloadDecay: 0.3,
  rate: 500,
  g: 9.81,
};
