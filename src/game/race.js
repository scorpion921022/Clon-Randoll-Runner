// Carrera: todos los atletas a la vez, cada uno en su calle.
import { Athlete } from '../physics/athlete.js';
import { DT } from '../physics/constants.js';
import { buildCourse } from './events.js';
import { Recorder } from '../replay.js';

/** Calles: los humanos en el centro. */
export function assignLanes(comps) {
  const order = [3, 4, 2, 5, 1, 6, 0, 7];
  const humans = comps.map((c, i) => i).filter(i => !comps[i].isAI);
  const ais = comps.map((c, i) => i).filter(i => comps[i].isAI);
  const lanes = new Array(comps.length);
  [...humans, ...ais].forEach((ci, n) => { lanes[ci] = order[n]; });
  return lanes;
}

export class RaceRunner {
  /**
   * @param ev evento
   * @param comps competidores [{id,name,type:'human'|'ai'|'remote',look,...}]
   * @param ctx {isLocal(k), input(k, athlete), rng(), onLocalState?(k, athlete), audible(k), sound(name)}
   */
  constructor(ev, comps, ctx) {
    this.ev = ev; this.comps = comps; this.ctx = ctx;
    this.lanes = assignLanes(comps);
    this.courses = comps.map(() => buildCourse(ev.id));
    this.athletes = comps.map((c, k) => new Athlete(this.courses[k], 0));
    this.remote = comps.map(() => null);
    this.results = comps.map(() => ({ value: null, done: false, dnf: false }));
    this.penalty = comps.map(() => 0);
    this.state = 'marks';
    this.timer = 0;
    this.raceT = 0;
    this.acc = 0;
    this.setHold = 1.0 + ctx.rng() * 1.2;
    this.msgs = [];
    this.firstFinish = null;
    this.limit = ev.dist * 0.42 + 12;
    this.recorder = new Recorder(comps.map((c, k) => ({ look: c.look, lane: this.lanes[k], name: c.name })), { eventId: ev.id, type: 'race' });
    this.done = false;
    this.prevChest = comps.map(() => 0);
  }

  say(text, kind = 'info', dur = 1.4) { this.msgs.push({ text, kind, dur }); }

  /** Estado recibido de otro equipo (LAN). */
  applyRemote(k, snap) {
    this.remote[k] = snap;
    if (snap.res != null && !this.results[k].done) this.setResult(k, snap.res, snap.dnf);
    if (snap.hd) this.courses[k].hurdles?.forEach((h, i) => { if (snap.hd & (1 << i)) h.down = true; });
  }

  setResult(k, value, dnf = false) {
    const r = this.results[k];
    r.value = dnf ? null : value; r.dnf = dnf; r.done = true;
    if (!dnf && this.firstFinish === null) this.firstFinish = this.raceT;
  }

  update(dt) {
    this.timer += dt;
    const ctx = this.ctx;
    switch (this.state) {
      case 'marks':
        if (this.timer > 1.4) { this.state = 'set'; this.timer = 0; this.say('¡Listos!', 'big', 1.0); ctx.sound('beep'); }
        else if (this.timer < dt * 1.5) { this.say('A sus puestos…', 'big', 1.3); }
        break;
      case 'set':
        // salida en falso: tocar una tecla antes del disparo -> castigo de 1 s
        this.comps.forEach((c, k) => {
          if (!ctx.isLocal(k) || c.isAI) return;
          const i = ctx.input(k, this.athletes[k]);
          if ((i.left || i.right) && this.penalty[k] === 0) {
            this.penalty[k] = 1.0; this.say(`¡Salida en falso de ${c.name}! (+1 s)`, 'warn', 2); ctx.sound('whistle');
          }
        });
        if (this.timer > this.setHold) {
          this.state = 'run'; this.timer = 0;
          this.athletes.forEach(a => a.go());
          ctx.sound('pistol'); ctx.sound('crowdUp');
        }
        break;
      case 'run':
        this.acc += dt;
        while (this.acc >= DT) { this.acc -= DT; this.fixedStep(); }
        break;
    }
    this.recorder.sample(this.raceT, this.poses(), this.courses);
  }

  fixedStep() {
    const ctx = this.ctx;
    this.raceT += DT;
    this.athletes.forEach((a, k) => {
      if (!ctx.isLocal(k)) return;
      if (this.results[k].done && a.mode !== 'coast' && a.mode !== 'ragdoll') { a.finish(); }
      let inp = ctx.input(k, a);
      if (this.penalty[k] > 0 && this.raceT < this.penalty[k]) inp = { left: false, right: false, lean: false };
      const chest0 = a.chestX;
      const evs = a.step(inp);
      if (ctx.audible(k)) for (const e of evs) ctx.athleteEvent(k, e, a);
      if (!this.results[k].done && a.chestX >= this.ev.dist) {
        const f = (this.ev.dist - chest0) / Math.max(1e-6, a.chestX - chest0);
        this.setResult(k, Math.round((this.raceT - DT + f * DT) * 1000) / 1000);
        a.finish();
        ctx.finished?.(k, this.results[k].value);
      }
      ctx.onLocalState?.(k, a, this.results[k]);
    });
    // fin de la carrera
    const allDone = this.results.every(r => r.done);
    const humansDone = this.comps.every((c, k) => c.isAI || this.results[k].done);
    const tooLong = this.raceT > this.limit;
    const afterFirst = this.firstFinish !== null && this.raceT - this.firstFinish > Math.max(6, this.ev.dist * 0.12);
    if (allDone || tooLong || (humansDone && this.firstFinish !== null && this.raceT - this.firstFinish > 1.2) || afterFirst) {
      if (!this.endT) this.endT = this.raceT;
      if (this.raceT - this.endT > (allDone ? 1.0 : 0.3)) {
        this.results.forEach((r, k) => { if (!r.done) { r.done = true; r.dnf = true; r.value = null; } });
        this.done = true;
      }
    }
  }

  poses() {
    return this.athletes.map((a, k) => this.ctx.isLocal(k) ? a.joints : (this.remote[k]?.j ?? a.joints));
  }
  focusX(k) {
    if (this.ctx.isLocal(k)) return this.athletes[k].joints[2].x;
    return this.remote[k]?.j ? this.remote[k].j[4] : 0;
  }
  /** Clasificación final (puesto, tiempo). */
  standings() {
    const idx = this.comps.map((c, k) => k);
    idx.sort((a, b) => (this.results[a].value ?? 1e9) - (this.results[b].value ?? 1e9));
    return idx.map((k, p) => ({ k, place: this.results[k].value == null ? null : p + 1, value: this.results[k].value }));
  }
}
