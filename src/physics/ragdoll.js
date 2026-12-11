// Ragdoll Verlet plano: se activa cuando el atleta pierde el equilibrio
// o al caer en el foso de arena. Determinista con paso fijo.
import { DT, G, J, NJ, HEAD_R } from './constants.js';

const BONES = [
  [J.HEAD, J.NECK], [J.NECK, J.CHEST], [J.CHEST, J.HIP], [J.NECK, J.HIP], [J.HEAD, J.CHEST],
  [J.NECK, J.ELBOW_L], [J.ELBOW_L, J.HAND_L], [J.NECK, J.ELBOW_R], [J.ELBOW_R, J.HAND_R],
  [J.HIP, J.KNEE_L], [J.KNEE_L, J.ANKLE_L], [J.ANKLE_L, J.TOE_L], [J.KNEE_L, J.TOE_L],
  [J.HIP, J.KNEE_R], [J.KNEE_R, J.ANKLE_R], [J.ANKLE_R, J.TOE_R], [J.KNEE_R, J.TOE_R],
];
// distancias mínimas (evitan que las articulaciones se plieguen del todo)
const MINS = [
  [J.HIP, J.ANKLE_L, 0.3], [J.HIP, J.ANKLE_R, 0.3],
  [J.NECK, J.HAND_L, 0.18], [J.NECK, J.HAND_R, 0.18],
  [J.HEAD, J.HIP, 0.6], [J.CHEST, J.KNEE_L, 0.25], [J.CHEST, J.KNEE_R, 0.25],
];

export class Ragdoll {
  constructor(joints, prevJoints, surfaceAt) {
    this.p = joints.map(v => ({ x: v.x, y: v.y }));
    this.o = prevJoints.map(v => ({ x: v.x, y: v.y }));
    this.len = BONES.map(([a, b]) => dist(this.p[a], this.p[b]));
    this.surfaceAt = surfaceAt; // (x) => SURFACE
    this.time = 0;
    this.contactMinX = Infinity; // punto de contacto más atrasado (para saltos)
    this.measureFrom = -Infinity;
    this.settled = false;
    this.speed = 0;
  }

  step() {
    const p = this.p, o = this.o;
    const g = G * DT * DT;
    for (let i = 0; i < NJ; i++) {
      const vx = (p[i].x - o[i].x) * 0.997;
      const vy = (p[i].y - o[i].y) * 0.997;
      o[i].x = p[i].x; o[i].y = p[i].y;
      p[i].x += vx; p[i].y += vy - g;
    }
    for (let it = 0; it < 10; it++) {
      for (let k = 0; k < BONES.length; k++) {
        const [a, b] = BONES[k];
        solve(p[a], p[b], this.len[k], 0.5);
      }
      for (const [a, b, m] of MINS) {
        const d = dist(p[a], p[b]);
        if (d < m) solve(p[a], p[b], m, 0.3);
      }
      this.collide();
    }
    this.collide(true);
    this.time += DT;
    let sp = 0;
    for (let i = 0; i < NJ; i++) sp += Math.abs(p[i].x - o[i].x) + Math.abs(p[i].y - o[i].y);
    this.speed = sp / DT / NJ;
    if (this.time > 0.6 && this.speed < 0.08) this.settled = true;
  }

  collide(final = false) {
    const p = this.p, o = this.o;
    for (let i = 0; i < NJ; i++) {
      const r = i === J.HEAD ? HEAD_R : 0.04;
      if (p[i].y <= r + 1e-4) {
        p[i].y = r;
        if (final) {
          const s = this.surfaceAt(p[i].x);
          const fr = s === 1 ? 0.35 : s === 2 ? 0.2 : 0.1;
          const vx = p[i].x - o[i].x;
          o[i].x = p[i].x - vx * (1 - fr);
          const vy = p[i].y - o[i].y;
          if (vy < 0) o[i].y = p[i].y + vy * 0.2; // pequeño rebote
          if (p[i].x >= this.measureFrom && p[i].x < this.contactMinX) this.contactMinX = p[i].x;
        }
      }
    }
  }

  get hip() { return this.p[J.HIP]; }
}

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function solve(a, b, rest, k) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 1e-6;
  const diff = (d - rest) / d * k;
  a.x += dx * diff; a.y += dy * diff;
  b.x -= dx * diff; b.y -= dy * diff;
}
