// Saltos (largo / triple): por turnos, N intentos por atleta.
import { Athlete } from '../physics/athlete.js';
import { DT } from '../physics/constants.js';
import { buildCourse } from './events.js';
import { Recorder } from '../replay.js';

export class JumpRunner {
  constructor(ev, comps, ctx, attempts = 3) {
    this.ev = ev; this.comps = comps; this.ctx = ctx;
    this.attempts = attempts;
    this.order = [];
    for (let r = 0; r < attempts; r++) comps.forEach((c, k) => this.order.push({ k, n: r + 1 }));
    this.idx = -1;
    this.results = comps.map(() => ({ attempts: [], value: null, done: false }));
    this.msgs = [];
    this.done = false;
    this.course = buildCourse(ev.id);
    this.remoteSnap = null;
    this.remoteResult = null;
    this.next();
  }

  say(text, kind = 'info', dur = 1.6) { this.msgs.push({ text, kind, dur }); }

  get cur() { return this.order[this.idx]; }
  get k() { return this.cur.k; }

  next() {
    this.idx++;
    if (this.idx >= this.order.length) { this.done = true; return; }
    const { k, n } = this.cur;
    this.athlete = new Athlete(this.course, 0);
    this.state = 'ready';
    this.timer = 0; this.t = 0; this.acc = 0;
    this.attemptValue = undefined;
    this.remoteSnap = null; this.remoteResult = null;
    this.endReason = null;
    this.foulT = null; this.failT = null;
    this.recorder = new Recorder([{ look: this.comps[k].look, z: null, name: this.comps[k].name }], { eventId: this.ev.id, type: 'jump' });
    this.say(`${this.comps[k].name} — intento ${n}/${this.attempts}`, 'big', 1.8);
    this.ctx.turnStart?.(k, n);
  }

  /** Resultado de intento recibido por red. */
  applyRemote(snap) {
    if (snap.j && snap.n === this.cur.n) this.remoteSnap = snap;
    if (snap.res !== undefined && snap.n === this.cur.n && snap.k === this.k) this.remoteResult = snap.res;
  }

  update(dt) {
    if (this.done) return;
    this.timer += dt;
    const ctx = this.ctx, k = this.k, a = this.athlete;
    const local = ctx.isLocal(k);
    if (this.state === 'ready') {
      if (this.timer > 1.2) { this.state = 'active'; this.timer = 0; }
    } else if (this.state === 'active') {
      if (local) {
        this.acc += dt;
        while (this.acc >= DT && this.state === 'active') {
          this.acc -= DT;
          const evs = a.step(ctx.input(k, a));
          if (a.started) this.t += DT;
          for (const e of evs) { ctx.athleteEvent(k, e, a); this.onEvent(e); }
          ctx.onLocalState?.(k, a, null);
          // tiempo máximo del intento
          if (this.timer > 25 && !a.started) this.finishAttempt(null, 'time');
          if (a.started && this.t > 14 && this.state === 'active') this.finishAttempt(null, 'time');
          if (a.mode === 'run' && a.x > this.course.sandEnd + 2) this.finishAttempt(null, a.fouled ? 'foul' : 'fail');
          if (this.foulT != null && this.t - this.foulT > 1.2 && !a.jumpAir && a.mode !== 'ragdoll') this.finishAttempt(null, 'foul');
          if (this.failT != null && this.t - this.failT > 1.0 && !a.jumpAir && a.mode !== 'ragdoll') this.finishAttempt(null, 'fail');
        }
      } else if (this.remoteResult !== null) {
        this.finishAttempt(this.remoteResult.value, this.remoteResult.reason);
      } else if (this.comps[k].gone && this.timer > 0.5) {
        this.finishAttempt(null, 'fail'); // jugador desconectado
      }
    } else if (this.state === 'result') {
      if (local && a.mode !== 'ragdoll') { this.acc += dt; while (this.acc >= DT) { this.acc -= DT; a.step({ left: false, right: false, lean: false }); } }
      else if (local) { this.acc += dt; while (this.acc >= DT) { this.acc -= DT; a.step({}); } }
      if (this.timer > 3.0) this.next();
    }
    if (!this.done) this.recorder.sample(this.t, [this.pose()], null);
  }

  onEvent(e) {
    const a = this.athlete;
    if (e === 'measured') {
      if (a.fouled) this.finishAttempt(null, 'foul');
      else if (a.failed) this.finishAttempt(null, 'fail');
      else {
        const v = Math.max(0, Math.floor((a.markX - this.course.boardX) * 100) / 100);
        this.finishAttempt(v, 'ok');
      }
    }
    if (e === 'tripleFail') this.failT = this.t;
    if (e === 'foul' && a.jumpPhase === 0 && !a.jumpAir) {
      // pisó la tabla sin saltar
      this.foulT = this.t;
    }
  }

  finishAttempt(value, reason) {
    if (this.state !== 'active') return;
    const k = this.k;
    this.state = 'result'; this.timer = 0;
    this.attemptValue = value;
    this.endReason = reason;
    const r = this.results[k];
    r.attempts.push(value);
    if (value != null && (r.value == null || value > r.value)) r.value = value;
    if (r.attempts.length >= this.attempts) r.done = true;
    const txt = value != null ? `${value.toFixed(2)} m` : reason === 'foul' ? '¡NULO! (pisó la tabla)' : reason === 'fail' ? 'Nulo' : 'Sin salto';
    this.say(txt, value != null ? 'result' : 'warn', 2.6);
    this.ctx.attemptDone?.(k, this.cur.n, value, reason, this);
  }

  pose() {
    if (this.ctx.isLocal(this.k)) return this.athlete.joints;
    return this.remoteSnap?.j ?? this.athlete.joints;
  }
  focusX() { const p = this.pose(); return typeof p[0] === 'number' ? p[4] : p[2].x; }

  standings() {
    const idx = this.comps.map((c, k) => k);
    const key = (k) => {
      const at = this.results[k].attempts.filter(v => v != null).sort((a, b) => b - a);
      return at;
    };
    idx.sort((a, b) => {
      const A = key(a), B = key(b);
      for (let i = 0; i < Math.max(A.length, B.length); i++) {
        const d = (B[i] ?? -1) - (A[i] ?? -1);
        if (d) return d;
      }
      return 0;
    });
    return idx.map((k, p) => ({ k, place: this.results[k].value == null ? null : p + 1, value: this.results[k].value }));
  }
}
