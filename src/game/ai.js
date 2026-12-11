// Rivales controlados por la máquina. Usan exactamente los mismos controles que
// un humano (dos piernas + inclinarse), con ruido y retraso según la dificultad.
import { DT } from '../physics/constants.js';

export const DIFFICULTY = {
  facil:   { name: 'Fácil',   noise: 0.18, delay: 0.05, plant: 0.6, press: -0.18, jitter: 0.07, mistake: 0.002 },
  medio:   { name: 'Medio',   noise: 0.1, delay: 0.03, plant: 0.48, press: -0.24, jitter: 0.045, mistake: 0.0008 },
  dificil: { name: 'Difícil', noise: 0.05, delay: 0.018, plant: 0.36, press: -0.28, jitter: 0.03, mistake: 0.0002 },
  experto: { name: 'Experto', noise: 0.02, delay: 0.01, plant: 0.27, press: -0.3, jitter: 0.012, mistake: 0 },
};

export class AIController {
  constructor(level = 'medio', rng = Math.random) {
    this.p = DIFFICULTY[level] ?? DIFFICULTY.medio;
    this.rng = rng;
    this.keys = [false, false];
    this.pending = [];
    this.lean = false;
    this.legTarget = [this.sample(this.p.plant), this.sample(this.p.plant)];
    this.pressAt = [this.sample(this.p.press), this.sample(this.p.press)];
    this.wait = 0.2 + this.rng() * 0.12; // reacción al disparo
    this.kneeT = 0;
    this.jumpDist = 3.0 + (this.rng() - 0.5) * this.p.noise * 4;
    this.tripleDelay = 0;
  }
  sample(base) { return base + (this.rng() - 0.5) * 2 * this.p.jitter; }

  /** Devuelve {left,right,lean} para el atleta a. */
  think(a) {
    const out = { left: this.keys[0], right: this.keys[1], lean: false };
    if (a.mode === 'blocks') return out;
    if (a.mode === 'set' || a.mode === 'stand') {
      this.wait -= DT;
      if (this.wait <= 0) { this.keys = [true, false]; this.wait = 0; }
      out.left = this.keys[0]; out.right = this.keys[1];
      return out;
    }
    if (a.mode === 'knees') {
      this.kneeT -= DT;
      if (this.kneeT <= 0) {
        this.kneeT = 0.18 + this.rng() * 0.1 * (1 + this.p.noise * 5);
        const k = a.lastKneeKey === 0 ? 1 : 0;
        this.keys = [k === 0, k === 1];
      } else if (this.kneeT < 0.08) this.keys = [false, false];
      out.left = this.keys[0]; out.right = this.keys[1];
      return out;
    }
    if (a.mode !== 'run') { return { left: false, right: false, lean: false }; }

    const c = a.course;
    for (let i = 0; i < 2; i++) {
      const L = a.legs[i], O = a.legs[1 - i];
      if (a.jumpAir) {
        // en el aire: pierna de ataque delante en vallas, ambas delante en saltos
        if (c.kind === 'long' || (c.kind === 'triple' && a.jumpPhase === 3)) {
          this.keys[i] = a.vy < 1.2;
        } else if (c.kind === 'hurdles' || c.kind === 'steeple') {
          this.keys[i] = i === 0 ? a.vy > -2.6 : false;
        } else {
          this.keys[i] = i === (a.jumpPhase % 2) && a.vy > 0.3;
        }
        continue;
      }
      if (this.keys[i]) {
        // balanceando: soltar cuando llega al ángulo de apoyo
        if (L.a >= this.legTarget[i] && O.stance) { this.keys[i] = false; this.legTarget[i] = this.sample(this.p.plant); }
        else if (L.a >= this.legTarget[i] + 0.35) { this.keys[i] = false; }
      } else {
        const behind = L.stance ? L.a < this.pressAt[i] : L.a < -0.2;
        const other = O.stance || !this.keys[1 - i];
        if (behind && other && !(this.keys[1 - i] && !O.stance)) {
          this.keys[i] = true; this.pressAt[i] = this.sample(this.p.press);
        }
      }
      if (this.rng() < this.p.mistake) this.keys[i] = !this.keys[i];
    }
    // inclinarse: meta, vallas y batidas
    if (c.finishX !== null && c.kind !== 'long' && c.kind !== 'triple') {
      const d = c.finishX - a.x;
      if (d < 1.4 && d > -0.5) out.lean = true;
    }
    if (c.hurdles) {
      const next = c.hurdles.find(h => h.x > a.x - 0.2);
      if (next) {
        const d = next.x - a.x;
        const want = this.jumpDist * Math.max(0.6, a.vx / 9.5);
        if (d < want && d > Math.min(want - 0.5, 1.9) && a.hasStance) out.lean = true;
      }
    }
    if (c.kind === 'long' || c.kind === 'triple') {
      if (a.jumpPhase === 0) {
        const stepLen = Math.max(0.8, a.vx * 0.3);
        for (const L of a.legs) {
          if (L.stance && L.footX <= c.boardX + 0.02 && L.footX > c.boardX - stepLen - this.p.noise * 2) out.lean = true;
        }
      } else if (c.kind === 'triple' && !a.jumpAir && a.jumpPhase < 3) {
        this.tripleDelay += DT;
        if (this.tripleDelay > 0.03 + this.p.delay) { out.lean = true; this.tripleDelay = 0; }
      }
    }
    // retraso de reacción simulado
    this.pending.push({ left: this.keys[0], right: this.keys[1], lean: out.lean });
    const lag = Math.round(this.p.delay / DT);
    while (this.pending.length > lag + 1) this.pending.shift();
    return this.pending[0];
  }
}
