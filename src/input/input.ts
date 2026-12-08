import { NEUTRAL_HEIGHT } from '../physics/sim';
import type { RiderInput } from '../physics/sim';

/**
 * Körperhöhe aus Gamepad oder Tastatur.
 * Gamepad: linker Stick hoch/runter = Höhe des Oberkörpers, direkt: ganz hoch = gestreckt, ganz runter = tief, Mitte = Grundhaltung.
 *          Zusätzlich RT = drücken (strecken), LT = entlasten (einknicken). Ohne Eingabe steht der Fahrer in der Mitte.
 * Tastatur: ↑ oder W = drücken, ↓ oder S = entlasten.
 * Gewicht vor/zurück: rechter Stick hoch/runter, Tastatur → / ← (oder D / A).
 */
export class Controls {
  private keys = new Set<string>();
  /** zuletzt benutztes Gerät, für die Anzeige */
  device: 'tastatur' | 'gamepad' = 'tastatur';
  private pressed = new Set<string>();
  private padPrev: boolean[] = [];

  constructor(target: Window = window) {
    target.addEventListener('keydown', e => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (!this.keys.has(e.key.toLowerCase())) this.pressed.add(e.key.toLowerCase());
      this.keys.add(e.key.toLowerCase());
      this.device = 'tastatur';
    });
    target.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    target.addEventListener('blur', () => this.keys.clear());
  }

  /** erster verbundener Controller (der Browser meldet ihn erst nach dem ersten Tastendruck am Controller) */
  pad(): Gamepad | null {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  /**
   * Trigger-Werte 0 … 1. Bei Standardbelegung sind die Trigger Knöpfe 6/7 mit Wert;
   * manche Browser (z. B. Firefox oder Safari am Mac mit Xbox-Controller) melden sie als Achsen 2/5 von −1 bis 1.
   */
  triggers(p: Gamepad): { lt: number; rt: number } {
    const b = (i: number) => p.buttons[i]?.value ?? 0;
    let lt = b(6), rt = b(7);
    if (p.mapping !== 'standard' && p.axes.length >= 6) {
      const ax = (i: number) => { const v = p.axes[i] ?? -1; return v === 0 && !this.seenAxis[i] ? 0 : (v + 1) / 2; };
      for (const i of [2, 5]) if ((p.axes[i] ?? 0) !== 0) this.seenAxis[i] = true;
      lt = Math.max(lt, ax(2));
      rt = Math.max(rt, ax(5));
    }
    return { lt, rt };
  }
  private seenAxis: boolean[] = [];

  /** rechter Stick, senkrecht: Standardbelegung Achse 3, sonst meist Achse 4 */
  private rightY(p: Gamepad): number {
    return p.mapping === 'standard' || p.axes.length < 5 ? 3 : 4;
  }

  read(): RiderInput {
    // Gewicht vor/zurück: rechter Stick senkrecht (hoch = nach vorn), Tastatur → / D vor, ← / A zurück
    let shift = (this.keys.has('arrowright') || this.keys.has('d') ? 1 : 0) - (this.keys.has('arrowleft') || this.keys.has('a') ? 1 : 0);
    const pp = this.pad();
    if (pp) {
      const ry = -(pp.axes[this.rightY(pp)] ?? 0); // nach oben ist am Gamepad negativ
      if (Math.abs(ry) > 0.15) { shift = Math.sign(ry) * (Math.abs(ry) - 0.15) / 0.85; this.device = 'gamepad'; }
    }
    return { ...this.readHeight(), shift };
  }

  private readHeight(): RiderInput {
    let push = this.keys.has('arrowup') || this.keys.has('w') ? 1 : 0;
    let relax = this.keys.has('arrowdown') || this.keys.has('s') ? 1 : 0;
    const p = this.pad();
    if (p) {
      // linker Stick, senkrecht: Achse 1 (nach oben negativ)
      const ry = p.axes[1] ?? 0;
      if (Math.abs(ry) > 0.12) {
        this.device = 'gamepad';
        // Totzone um die Mitte herausrechnen, dann direkt als Höhe: hoch = gestreckt, runter = tief
        const v = Math.sign(ry) * (Math.abs(ry) - 0.12) / 0.88;
        // Mitte = Grundhaltung (etwas aufrechter als halbe Höhe), ganz hoch = gestreckt, ganz runter = tiefste Hocke
        const n = NEUTRAL_HEIGHT;
        return { height: Math.min(1, Math.max(0, v < 0 ? n - (1 - n) * v : n - n * v)) };
      }
      const { lt, rt } = this.triggers(p);
      if (rt > 0.05 || lt > 0.05) this.device = 'gamepad';
      push = Math.max(push, rt);
      relax = Math.max(relax, lt);
    }
    const n = NEUTRAL_HEIGHT;
    return { height: Math.min(1, Math.max(0, n + (1 - n) * push - n * relax)) };
  }

  /** kurzer Text für die Anzeige: welcher Controller, welche Werte */
  padInfo(): string {
    const p = this.pad();
    if (!p) return 'Kein Controller erkannt: Browserfenster anklicken und einmal eine Taste am Controller drücken.';
    const { lt, rt } = this.triggers(p);
    const ly = p.axes[1] ?? 0, ry = p.axes[this.rightY(p)] ?? 0;
    return `${p.id.replace(/\s*\(.*\)\s*/g, ' ').trim() || 'Controller'} · ${p.mapping || 'eigene Belegung'} · links (Beine/Höhe) ${(-ly).toFixed(2)} · rechts (vor/zurück) ${(-ry).toFixed(2)} · LT ${lt.toFixed(2)} · RT ${rt.toFixed(2)}`;
  }

  /** wurde die Aktion seit dem letzten Aufruf ausgelöst? (Taste oder Gamepad-Knopf) */
  /** Kamera um den Fahrer drehen: −1 … 1 (Steuerkreuz links/rechts, Tastatur Q/E) */
  camTurn(): number {
    let t = (this.keys.has('e') ? 1 : 0) - (this.keys.has('q') ? 1 : 0);
    const p = this.pad();
    if (p) t += (p.buttons[15]?.pressed ? 1 : 0) - (p.buttons[14]?.pressed ? 1 : 0);
    return Math.max(-1, Math.min(1, t));
  }

  took(action: 'restart' | 'camera' | 'bot' | 'pause' | 'camReset' | 'bike' | 'pose' | 'legs'): boolean {
    const keys = { restart: ['r', ' '], camera: ['c'], bot: ['b'], pause: ['p', 'escape'], camReset: ['v'], bike: ['m'], pose: ['h'], legs: ['l'] }[action];
    let hit = keys.some(k => this.pressed.has(k));
    keys.forEach(k => this.pressed.delete(k));
    const p = this.pad();
    if (p) {
      const btn = { restart: 0, camera: 3, bot: 2, pause: 9, camReset: 13, bike: 8, pose: 12, legs: 10 }[action];
      const now = !!p.buttons[btn]?.pressed;
      if (now && !this.padPrev[btn]) { hit = true; this.device = 'gamepad'; }
      this.padPrev[btn] = now;
    }
    return hit;
  }
}
