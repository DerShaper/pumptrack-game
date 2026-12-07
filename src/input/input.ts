import type { RiderInput } from '../physics/sim';

/**
 * Körperhöhe aus Gamepad oder Tastatur.
 * Gamepad: rechter Trigger = drücken (strecken, Rad in die Senke drücken), linker Trigger = entlasten (einknicken).
 *          Alternativ linker Stick: hoch = drücken, runter = entlasten. Ohne Eingabe steht der Fahrer in der Mitte.
 * Tastatur: ↑ oder W = drücken, ↓ oder S = entlasten.
 */
export class Controls {
  private keys = new Set<string>();
  /** zuletzt benutztes Gerät, für die Anzeige */
  device: 'tastatur' | 'gamepad' = 'tastatur';
  private pressed = new Set<string>();
  private padPrev: boolean[] = [];

  constructor(target: Window = window) {
    target.addEventListener('keydown', e => {
      if (['ArrowUp', 'ArrowDown', ' '].includes(e.key)) e.preventDefault();
      if (!this.keys.has(e.key.toLowerCase())) this.pressed.add(e.key.toLowerCase());
      this.keys.add(e.key.toLowerCase());
      this.device = 'tastatur';
    });
    target.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    target.addEventListener('blur', () => this.keys.clear());
  }

  private pad(): Gamepad | null {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  read(): RiderInput {
    let push = this.keys.has('arrowup') || this.keys.has('w') ? 1 : 0;
    let relax = this.keys.has('arrowdown') || this.keys.has('s') ? 1 : 0;
    const p = this.pad();
    if (p) {
      const rt = p.buttons[7]?.value ?? 0, lt = p.buttons[6]?.value ?? 0, stick = -(p.axes[1] ?? 0);
      const sp = Math.max(rt, stick > 0.15 ? stick : 0), sr = Math.max(lt, stick < -0.15 ? -stick : 0);
      if (sp > 0.05 || sr > 0.05) this.device = 'gamepad';
      push = Math.max(push, sp);
      relax = Math.max(relax, sr);
    }
    return { height: Math.min(1, Math.max(0, 0.5 + 0.5 * push - 0.5 * relax)) };
  }

  /** wurde die Aktion seit dem letzten Aufruf ausgelöst? (Taste oder Gamepad-Knopf) */
  took(action: 'restart' | 'camera' | 'bot' | 'pause'): boolean {
    const keys = { restart: ['r', ' '], camera: ['c'], bot: ['b'], pause: ['p', 'escape'] }[action];
    let hit = keys.some(k => this.pressed.has(k));
    keys.forEach(k => this.pressed.delete(k));
    const p = this.pad();
    if (p) {
      const btn = { restart: 0, camera: 3, bot: 2, pause: 9 }[action];
      const now = !!p.buttons[btn]?.pressed;
      if (now && !this.padPrev[btn]) { hit = true; this.device = 'gamepad'; }
      this.padPrev[btn] = now;
    }
    return hit;
  }
}
