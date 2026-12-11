// Grabación y reproducción de repeticiones (instantáneas de las poses a 30 fps).
import { NJ } from './physics/constants.js';

export const REPLAY_FPS = 30;
const STRIDE = NJ * 2;

export class Recorder {
  constructor(entries, meta) {
    this.entries = entries; // [{look, lane, z, name}]
    this.meta = meta;       // {eventId, focus, ...}
    this.frames = entries.map(() => []);
    this.hurdles = [];
    this.hState = new Map();
    this.next = 0;
    this.t = 0;
  }
  /** t: tiempo de la prueba; poses: arrays planos o {x,y}; courses para vallas */
  sample(t, poses, courses) {
    this.t = t;
    if (courses) courses.forEach((c, e) => {
      if (!c || !c.hurdles) return;
      c.hurdles.forEach((h, i) => {
        const k = e * 100 + i;
        if (h.down && !this.hState.get(k)) { this.hState.set(k, true); this.hurdles.push({ e, i, t }); }
      });
    });
    while (t >= this.next) {
      poses.forEach((p, e) => {
        const f = this.frames[e];
        if (!p) { for (let k = 0; k < STRIDE; k++) f.push(NaN); return; }
        if (typeof p[0] === 'number') for (let k = 0; k < STRIDE; k++) f.push(p[k]);
        else for (let k = 0; k < NJ; k++) { f.push(p[k].x, p[k].y); }
      });
      this.next += 1 / REPLAY_FPS;
    }
  }
  /** Devuelve la repetición (opcionalmente recortada a [t0, t1]). */
  build(extra = {}, t0 = 0, t1 = Infinity) {
    const n = this.frames[0] ? this.frames[0].length / STRIDE : 0;
    const f0 = Math.max(0, Math.floor(t0 * REPLAY_FPS));
    const f1 = Math.min(n, Math.ceil(t1 * REPLAY_FPS));
    return {
      ...this.meta, ...extra,
      fps: REPLAY_FPS, t0: f0 / REPLAY_FPS,
      entries: this.entries,
      frames: this.frames.map(f => new Float32Array(f.slice(f0 * STRIDE, f1 * STRIDE))),
      hurdles: this.hurdles.slice(),
      duration: (f1 - f0) / REPLAY_FPS,
    };
  }
}

export class ReplayPlayer {
  constructor(rep) {
    this.rep = rep;
    this.t = 0;
    this.speed = 1;
    this.playing = true;
    this.out = rep.entries.map(() => new Array(STRIDE).fill(0));
    this.visible = rep.entries.map(() => true);
  }
  get duration() { return this.rep.duration; }
  update(dt) {
    if (this.playing) this.t += dt * this.speed;
    if (this.t > this.duration) { this.t = this.duration; this.playing = false; }
    if (this.t < 0) this.t = 0;
    const fr = this.t * this.rep.fps;
    const i0 = Math.floor(fr), a = fr - i0;
    this.rep.frames.forEach((f, e) => {
      const n = f.length / STRIDE;
      if (n === 0) { this.visible[e] = false; return; }
      const j0 = Math.min(n - 1, i0), j1 = Math.min(n - 1, i0 + 1);
      const o = this.out[e];
      let vis = true;
      for (let k = 0; k < STRIDE; k++) {
        const v0 = f[j0 * STRIDE + k], v1 = f[j1 * STRIDE + k];
        if (Number.isNaN(v0)) { vis = false; break; }
        o[k] = Number.isNaN(v1) ? v0 : v0 + (v1 - v0) * a;
      }
      this.visible[e] = vis;
    });
  }
  /** Aplica el estado de vallas derribadas al tiempo actual. */
  applyHurdles(courses) {
    const tAbs = this.t + (this.rep.t0 || 0);
    courses.forEach(c => c && c.hurdles && c.hurdles.forEach(h => { h.down = false; }));
    for (const h of this.rep.hurdles) if (h.t <= tAbs && courses[h.e] && courses[h.e].hurdles) courses[h.e].hurdles[h.i].down = true;
  }
  focusX() {
    const e = this.rep.focus ?? 0;
    return this.out[e][2 * 2]; // cadera
  }
}
