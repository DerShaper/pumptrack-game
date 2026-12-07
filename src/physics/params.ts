/**
 * Startwerte der Fahrphysik (Schritt 3 im Plan). Alle Werte sollen später im Spiel einstellbar sein.
 * Rollwiderstand und Luftwiderstand stammen aus dem bisherigen Spielmodus des Planers, damit man vergleichen kann.
 */
export interface PhysicsParams {
  /** Masse des Fahrers in kg */
  riderMass: number;
  /** Masse des Rads in kg */
  bikeMass: number;
  /** Radstand in m */
  wheelbase: number;
  /** Rollwiderstandsbeiwert */
  crr: number;
  /** cw · A in m² */
  cdA: number;
  /** Luftdichte in kg/m³ */
  airDensity: number;
  /** Haftreibung Reifen/Boden */
  mu: number;
  /** Körperhöhe über dem Tretlager: ganz tief und ganz gestreckt, in m */
  hipLow: number;
  hipHigh: number;
  /** größte Beinkraft als Vielfaches der Gewichtskraft des Fahrers */
  maxLegForce: number;
  /** größte Streck- bzw. Beugegeschwindigkeit in m/s */
  maxLegSpeed: number;
  /** Takt der Physik in Hz */
  rate: number;
  g: number;
}

export const DEFAULT_PARAMS: PhysicsParams = {
  riderMass: 75,
  bikeMass: 13,
  wheelbase: 1.15,
  crr: 0.015,
  cdA: 0.55,
  airDensity: 1.2,
  mu: 0.8,
  hipLow: 0.45,
  hipHigh: 0.95,
  maxLegForce: 2,
  maxLegSpeed: 1.5,
  rate: 500,
  g: 9.81,
};
