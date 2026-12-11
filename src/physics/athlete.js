// Modelo físico plano de un atleta controlado por dos piernas independientes.
// - Cada tecla de pierna la levanta y la balancea hacia delante (con la rodilla doblada).
// - Al soltarla la pierna se estira, apoya el pie y empuja hacia atrás (modelo de muelle).
// - El torso es un péndulo invertido: frenazos, zancadas malas o mantener las dos
//   piernas en el aire lo desequilibran -> de rodillas o caída en ragdoll.
import {
  DT, G, THIGH, SHIN, FOOT, TORSO, NECK_HEAD, UPPER_ARM, FOREARM,
  LEG_REST, J, NJ, SURFACE,
} from './constants.js';
import { Ragdoll } from './ragdoll.js';

const KL = 175, DL = 19;          // motor de cadera de la pierna libre
const KS = 330, CS = 12;          // muelle de la pierna de apoyo
const PUSH = 34, VMAX = 12.4;     // empuje de cadera / velocidad máx. teórica
const KP = 55, KD = 11;           // estabilizador del torso con apoyo
const FWD = 1.2, BACK = -0.62;    // ángulos objetivo de la cadera

export class Athlete {
  /**
   * @param {object} course  geometría de la prueba (ver game/events.js -> buildCourse)
   */
  constructor(course, startX = 0) {
    this.course = course;
    this.joints = Array.from({ length: NJ }, () => ({ x: 0, y: 0 }));
    this.prevJoints = Array.from({ length: NJ }, () => ({ x: 0, y: 0 }));
    this.reset(startX);
  }

  reset(startX) {
    this.x = startX; this.y = 0.9; this.vx = 0; this.vy = 0;
    this.phi = 0.05; this.w = 0;
    this.legs = [0, 1].map(i => ({
      a: i === 0 ? 0.15 : -0.15, av: 0, b: 0.1, stance: false, footX: 0, prevLen: LEG_REST,
      key: false, kf: i === 0 ? 1 : 0, prevA: 0,
    }));
    this.mode = this.course.kind === 'sprint' || this.course.kind === 'hurdles' || this.course.kind === 'steeple'
      ? 'blocks' : 'stand';
    this.time = 0;
    this.started = false;
    this.leanKey = false;
    this.jumpAir = false;      // en vuelo de un salto (control aéreo de piernas)
    this.jumpPhase = 0;        // triple salto: 0 aún no ha saltado, 1..3
    this.landT = -1;
    this.leanBuffer = 0;
    this.kneeCount = 0; this.lastKneeKey = -1;
    this.ragdoll = null; this.ragdollT = 0;
    this.fouled = false; this.failed = false;
    this.markX = null;         // marca (salto) en coordenada x
    this.events = [];
    this.coastPhase = 0;
    this.lastAx = 0;
    this.lastPlant = -1; this.lastPlantT = -9; this.lastLandT = -9;
    this.wet = 0;
    this.finished = false;
    this.computeJoints();
    for (let i = 0; i < NJ; i++) { this.prevJoints[i].x = this.joints[i].x; this.prevJoints[i].y = this.joints[i].y; }
  }

  get hasStance() { return this.legs[0].stance || this.legs[1].stance; }
  /** Punto del pecho que cruza la meta. */
  get chestX() { return this.joints[J.CHEST].x; }

  /** Comienza la carrera (disparo de salida). */
  go() { if (this.mode === 'blocks') { this.mode = 'set'; this.started = true; } }

  /**
   * Avanza un paso fijo.
   * @param {{left:boolean,right:boolean,lean:boolean}} inp
   */
  step(inp) {
    this.events.length = 0;
    for (let i = 0; i < NJ; i++) { this.prevJoints[i].x = this.joints[i].x; this.prevJoints[i].y = this.joints[i].y; }
    const keys = [!!inp.left, !!inp.right];
    const leanEdge = inp.lean && !this.leanKey;
    this.leanKey = !!inp.lean;
    const edges = [keys[0] && !this.legs[0].key, keys[1] && !this.legs[1].key];
    if (leanEdge) this.leanBuffer = 0.14;
    else this.leanBuffer = Math.max(0, this.leanBuffer - DT);

    switch (this.mode) {
      case 'blocks':
        break;
      case 'set':
        if (edges[0] || edges[1]) this.startFromBlocks(edges[0] ? 0 : 1);
        break;
      case 'stand':
        if (edges[0] || edges[1]) this.startStanding(edges[0] ? 0 : 1);
        break;
      case 'run':
        this.stepRun(keys, edges);
        break;
      case 'knees':
        this.stepKnees(keys, edges);
        break;
      case 'ragdoll':
        this.stepRagdoll();
        break;
      case 'coast':
        this.stepCoast();
        break;
    }
    this.legs[0].key = keys[0]; this.legs[1].key = keys[1];
    if (this.started) this.time += DT;
    if (this.mode !== 'ragdoll') this.computeJoints();
    if (this.mode !== 'blocks' && this.mode !== 'set' && this.mode !== 'stand') this.checkHurdles();
    return this.events;
  }

  // ---------------------------------------------------------------- salida
  startFromBlocks(leg) {
    this.mode = 'run'; this.started = true;
    this.x = this.course.startX - 0.05; this.y = 0.78; this.vx = 1.2; this.vy = 0.6;
    this.phi = 0.7; this.w = -0.4;
    this.initLegs(leg);
  }
  startStanding(leg) {
    this.mode = 'run'; this.started = true;
    this.y = 0.88; this.vx = 0.6; this.phi = 0.25; this.w = 0;
    this.initLegs(leg);
  }
  initLegs(leg) {
    const o = 1 - leg;
    const L = this.legs[leg], S = this.legs[o];
    L.stance = false; L.a = -0.35; L.av = 6; L.b = 1.0;
    S.stance = true; S.footX = this.x + 0.18; S.a = -0.2; S.b = 0.1; S.prevLen = Math.hypot(0.18, this.y);
  }

  // ---------------------------------------------------------------- carrera
  stepRun(keys, edges) {
    const c = this.course;
    let fx = 0, fy = -G;
    const air = this.jumpAir;

    for (let i = 0; i < 2; i++) {
      const L = this.legs[i];
      const key = keys[i];
      L.prevA = L.a;
      if (L.stance && key) { // levantar la pierna
        L.stance = false;
        L.av = Math.max(L.av, 2);
      }
      if (!L.stance) {
        const desc = air && this.vy < -0.5;
        const target = air ? (key ? 1.35 : desc ? 0.25 : 0.1) : (key ? FWD : BACK);
        L.av += (KL * (target - L.a) - DL * L.av) * DT;
        L.av = clamp(L.av, -15, 15);
        L.a = clamp(L.a + L.av * DT, -1.05, 1.65);
        const bT = air ? (key ? 0.12 : desc ? 0.25 : 1.8) : (key ? 1.75 : 0.1);
        L.b += (bT - L.b) * Math.min(1, 15 * DT);
        // ¿apoya el pie?
        const ank = this.ankleRel(L);
        const ay = this.y + ank.y;
        const footVy = this.vy + L.av * (Math.sin(L.a) * THIGH);
        if (!key && ay <= 0 && a_eff(ank) > -0.4 && footVy < 0.5) {
          this.plant(L, this.x + ank.x);
        }
      }
      if (L.stance) {
        const dx = this.x - L.footX, dy = this.y;
        const len = Math.hypot(dx, dy) || 1e-6;
        const a = Math.atan2(-dx, dy);
        L.a = a;
        L.av = (a - L.prevA) / DT;
        const comp = LEG_REST - len;
        if (comp < -0.015 || a < -0.95 || dy < 0.25) {
          L.stance = false;
        } else {
          const ux = dx / len, uy = dy / len;
          const dlen = (len - L.prevLen) / DT;
          const Fs = Math.max(0, KS * comp - CS * dlen);
          fx += Fs * ux; fy += Fs * uy;
          const drive = clamp((a - BACK) * 2.2, 0, 1);
          let push = PUSH * drive * Math.max(0, 1 - this.vx / VMAX);
          if (this.leanKey) push *= 0.55;
          if (this.wet > 0) push *= 0.5;
          fx += push * uy; fy += push * -ux;
          // longitud de rodilla para pintar
          L.b = kneeFromLen(len);
          L.prevLen = len;
        }
      }
    }
    if (this.wet > 0) { this.wet -= DT; fx -= this.vx * 1.5; }
    fx -= this.vx * Math.abs(this.vx) * 0.006; // aire

    this.vx += fx * DT; this.vy += fy * DT;
    this.x += this.vx * DT; this.y += this.vy * DT;
    this.lastAx = fx;

    // ----- torso
    const stance = this.hasStance;
    let alpha = 0;
    if (stance) {
      alpha = 9 * Math.sin(this.phi);
      const phiT = 0.12 + Math.min(this.vx, 10) * 0.012 + (this.leanKey ? 0.5 : 0);
      alpha += -KP * (this.phi - phiT) - KD * this.w;
      alpha -= clamp(fx, -60, 60) * 0.32;
    } else if (air) {
      if (this.leanKey) alpha += 7;
      // conservación del momento: subir las piernas echa el torso hacia atrás
      const dav = (this.legs[0].a - this.legs[0].prevA) + (this.legs[1].a - this.legs[1].prevA);
      this.w -= dav * 0.35;
      alpha -= this.w * 0.5;
    } else {
      alpha -= this.w * 2;
    }
    this.w += alpha * DT;
    this.phi += this.w * DT;

    // ----- saltos (tecla de inclinarse)
    const tripleWin = c.kind === 'triple' && this.jumpPhase > 0 && this.jumpPhase < 3 && !air && this.time - this.landT < 0.32;
    if (this.leanBuffer > 0 && (stance || tripleWin)) this.tryJump();

    // ----- aterrizajes
    if (air) {
      const lowest = Math.min(this.y + this.ankleRel(this.legs[0]).y, this.y + this.ankleRel(this.legs[1]).y);
      if (this.hasStance || lowest <= 0 || this.y < 0.45) {
        this.land();
        if (this.mode !== 'run') return;
      }
    }
    // triple salto: ventana de batida tras el apoyo
    if (c.kind === 'triple' && this.jumpPhase > 0 && this.jumpPhase < 3 && !this.jumpAir && !this.failed) {
      if (this.time - this.landT > 0.32) {
        this.failed = true; this.events.push('tripleFail');
      }
    }

    // tabla de batida: pisar más allá sin saltar = nulo
    if ((c.kind === 'long' || c.kind === 'triple') && this.jumpPhase === 0 && !this.fouled) {
      for (const L of this.legs) if (L.stance && L.footX > c.boardX + 0.04) { this.fouled = true; this.events.push('foul'); }
    }

    // ----- desequilibrio
    if (this.phi > 1.2 || this.phi < -0.75) { this.toRagdoll(); return; }
    if (this.y < 0.5 && !air) { this.toKnees(); return; }
    if (this.y < 0.3) { this.toRagdoll(); return; }
  }

  plant(L, footX) {
    L.stance = true; L.footX = footX;
    const li = this.legs.indexOf(L), O = this.legs[1 - li];
    if (!this.jumpAir && this.vx > 2.5 && this.time - this.lastLandT > 0.3) {
      // misma pierna dos veces seguidas (saltar a la pata coja) o caer con los dos pies a la vez
      if (this.lastPlant === li && this.time - this.lastPlantT < 0.9) {
        this.vx *= 0.8; this.w += 1.3; this.events.push('stumble');
      } else if (O.stance || (this.time - this.lastPlantT < 0.07)) {
        this.vx *= 0.82; this.w += 1.6; this.events.push('stumble');
      }
    }
    this.lastPlant = li; this.lastPlantT = this.time;
    const dx = this.x - footX;
    L.prevLen = Math.hypot(dx, this.y);
    const a = Math.atan2(-dx, this.y);
    // zancada demasiado larga: frena y lanza el torso hacia delante
    if (a > 0.42 && !this.jumpAir) {
      const k = Math.min(0.5, (a - 0.42) * 0.9);
      this.vx *= 1 - k * 0.35;
      this.w += k * 3.2;
    }
    if (this.course.water && footX > this.course.water[0] && footX < this.course.water[1]) {
      if (this.wet <= 0) this.events.push('splash');
      this.wet = 0.45;
    }
    this.events.push('step');
  }

  tryJump() {
    const c = this.course;
    const L = this.legs[0].stance ? this.legs[0] : this.legs[1].stance ? this.legs[1] : (this.legs[0].a < this.legs[1].a ? this.legs[0] : this.legs[1]);
    const q = 1 - Math.min(1, Math.abs(L.a + 0.1) * 0.9);
    if (c.kind === 'hurdles' || c.kind === 'steeple') {
      this.vy = 2.75 + 0.3 * q + Math.max(0, 0.86 - this.y) * 2.5; this.vx *= 0.97;
    } else if (c.kind === 'long' || (c.kind === 'triple' && this.jumpPhase === 0)) {
      if (L.footX > c.boardX + 0.04) { this.fouled = true; this.events.push('foul'); }
      this.takeoffX = L.footX;
      this.vy = c.kind === 'triple' ? (0.9 + 0.15 * this.vx) * (0.75 + 0.25 * q) : (1.55 + 0.205 * this.vx) * (0.72 + 0.28 * q);
      this.vx *= c.kind === 'triple' ? 0.95 : 0.93;
      this.w += 0.6;
      this.jumpPhase = 1;
    } else if (c.kind === 'triple' && !this.failed && this.jumpPhase < 3) {
      if (this.time - this.landT > 0.32) return;
      this.jumpPhase++;
      this.vy = this.jumpPhase === 3 ? (1.5 + 0.22 * this.vx) * (0.75 + 0.25 * q) : (0.9 + 0.15 * this.vx) * (0.75 + 0.25 * q);
      this.vx *= 0.92;
      this.w += 0.3;
    } else return;
    this.leanBuffer = 0;
    for (const l of this.legs) { if (l.stance) { l.stance = false; l.av = 3; } }
    this.jumpAir = true;
    this.y += 0.02;
    this.events.push('jump');
  }

  land() {
    const c = this.course;
    const intoSand = (c.kind === 'long') || (c.kind === 'triple' && this.jumpPhase >= 3);
    if (intoSand) {
      this.toRagdoll(true);
      this.jumpAir = false;
      this.events.push('landSand');
      return;
    }
    this.jumpAir = false;
    this.lastLandT = this.time;
    if (c.kind === 'triple') { this.landT = this.time; this.events.push('landHop'); }
  }

  // ---------------------------------------------------------------- de rodillas
  toKnees() {
    this.mode = 'knees';
    this.y = 0.48; this.vy = 0; this.vx *= 0.5;
    this.kneeCount = 0; this.lastKneeKey = -1;
    for (const L of this.legs) L.stance = false;
    this.phi = Math.min(this.phi, 0.5); this.w = 0;
    this.events.push('knees');
  }

  stepKnees(keys, edges) {
    this.vx = Math.max(0, this.vx - 3 * DT);
    for (let i = 0; i < 2; i++) {
      if (edges[i]) {
        if (i !== this.lastKneeKey) { this.kneeCount++; this.vx = Math.min(this.vx + 0.85, 2.6); }
        else this.kneeCount = Math.max(0, this.kneeCount - 2);
        this.lastKneeKey = i;
        this.legs[i].kf = 1; this.legs[1 - i].kf = 0;
        this.events.push('kneeStep');
      }
    }
    for (const L of this.legs) L.kfS = (L.kfS ?? L.kf) + (L.kf - (L.kfS ?? L.kf)) * Math.min(1, 12 * DT);
    this.x += this.vx * DT;
    this.phi += (0.3 - this.phi) * Math.min(1, 5 * DT);
    if (this.kneeCount >= 6) this.standUp();
  }

  standUp() {
    const leg = this.lastKneeKey < 0 ? 0 : this.lastKneeKey;
    this.mode = 'run';
    this.y = 0.86; this.vy = 0.3; this.phi = 0.3; this.w = 0;
    this.vx = Math.max(this.vx, 1.5);
    this.initLegs(leg);
    this.events.push('standUp');
  }

  // ---------------------------------------------------------------- ragdoll
  toRagdoll(measure = false) {
    this.computeJoints();
    const c = this.course;
    this.ragdoll = new Ragdoll(this.joints, this.prevJoints, c.surfaceAt);
    if (measure) this.ragdoll.measureFrom = c.boardX - 3;
    this.measuring = measure;
    this.mode = 'ragdoll'; this.ragdollT = 0;
    this.events.push(measure ? 'landRagdoll' : 'fall');
  }

  stepRagdoll() {
    const r = this.ragdoll;
    r.step();
    this.ragdollT += DT;
    for (let i = 0; i < NJ; i++) { this.joints[i].x = r.p[i].x; this.joints[i].y = r.p[i].y; }
    this.x = r.hip.x;
    if (this.measuring) {
      if (r.contactMinX < Infinity) this.markX = r.contactMinX;
      if ((r.settled || this.ragdollT > 2.6) && !this.measureDone) {
        this.measureDone = true; this.events.push('measured');
      }
      return;
    }
    if (this.finished) return;
    if (this.ragdollT > 1.7 && (r.settled || this.ragdollT > 2.6)) {
      // levantarse y seguir de rodillas
      this.x = r.hip.x; this.vx = 0; this.phi = 0.4;
      this.toKnees();
      this.ragdoll = null;
    }
  }

  // ---------------------------------------------------------------- tras la meta
  finish() {
    this.finished = true;
    if (this.mode === 'run' || this.mode === 'knees') { this.mode = 'coast'; this.coastPhase = 0; }
  }
  stepCoast() {
    this.vx = Math.max(0, this.vx - 3.2 * DT);
    this.x += this.vx * DT;
    this.coastPhase += this.vx * DT / 2.1 * Math.PI * 2;
    const amp = Math.min(1, this.vx / 6) * 0.65 + 0.05;
    for (let i = 0; i < 2; i++) {
      const s = Math.sin(this.coastPhase + i * Math.PI);
      const L = this.legs[i];
      L.stance = false; L.a = s * amp; L.b = Math.max(0.1, -Math.cos(this.coastPhase + i * Math.PI)) * 1.3 * amp + 0.1;
    }
    this.y = 0.88 + 0.03 * Math.abs(Math.sin(this.coastPhase));
    this.phi += (0.08 - this.phi) * Math.min(1, 3 * DT);
  }

  // ---------------------------------------------------------------- vallas
  checkHurdles() {
    const hs = this.course.hurdles;
    if (!hs) return;
    const pts = [J.KNEE_L, J.ANKLE_L, J.KNEE_R, J.ANKLE_R, J.HIP];
    for (const h of hs) {
      if (h.down) continue;
      if (this.joints[J.HIP].x < h.x - 1.5 || this.prevJoints[J.HIP].x > h.x + 1.5) continue;
      for (const j of pts) {
        const p0 = this.prevJoints[j], p1 = this.joints[j];
        if (p0.x < h.x && p1.x >= h.x) {
          const t = (h.x - p0.x) / ((p1.x - p0.x) || 1e-6);
          const y = p0.y + (p1.y - p0.y) * t;
          if (y < h.h) { this.hitHurdle(h, j); return; }
        }
      }
    }
  }
  hitHurdle(h, joint) {
    if (this.mode === 'ragdoll') { if (!h.fixed) { h.down = true; h.downV = this.vx; } return; }
    this.events.push('hurdleHit');
    if (h.fixed) {
      this.vx *= 0.55; this.w += 3.5; // tropiezo con barrera fija
      this.toRagdoll();
      return;
    }
    h.down = true; h.downV = this.vx;
    const severe = joint === J.HIP || joint === J.KNEE_L || joint === J.KNEE_R;
    this.vx *= severe ? 0.6 : 0.82;
    this.w += severe ? 2.2 : 0.8;
  }

  // ---------------------------------------------------------------- geometría
  ankleRel(L) {
    const kx = THIGH * Math.sin(L.a), ky = -THIGH * Math.cos(L.a);
    const s = L.a - L.b;
    return { x: kx + SHIN * Math.sin(s), y: ky - SHIN * Math.cos(s) };
  }

  computeJoints() {
    const jt = this.joints;
    const set = (i, x, y) => { jt[i].x = x; jt[i].y = y; };
    const m = this.mode;
    let hx = this.x, hy = this.y, phi = this.phi;
    if (m === 'blocks' || m === 'set') {
      const sx = this.course.startX;
      hx = sx - 0.3; hy = m === 'set' ? 0.72 : 0.5; phi = m === 'set' ? 1.2 : 0.9;
      set(J.HIP, hx, hy);
      this.torso(hx, hy, phi);
      // manos en la línea
      const n = jt[J.NECK];
      for (const [e, h, dz] of [[J.ELBOW_L, J.HAND_L, 0.02], [J.ELBOW_R, J.HAND_R, -0.02]]) {
        const hand = { x: sx + dz, y: 0.02 };
        const el = ik(n, hand, UPPER_ARM, FOREARM, -1);
        set(e, el.x, el.y); set(h, hand.x, hand.y);
      }
      const fA = { x: sx - 0.55, y: 0.04 }, rA = { x: sx - 0.95, y: 0.04 };
      this.legIK(0, hx, hy, fA);
      this.legIK(1, hx, hy, rA);
      return;
    }
    set(J.HIP, hx, hy);
    this.torso(hx, hy, phi);
    if (m === 'knees') {
      for (let i = 0; i < 2; i++) {
        const L = this.legs[i];
        const kf = L.kfS ?? L.kf;
        const kx = hx + 0.13 * (2 * kf - 1), ky = 0.05;
        const base = i === 0 ? J.KNEE_L : J.KNEE_R;
        set(base, kx, ky);
        set(base + 1, kx - SHIN, 0.05);
        set(base + 2, kx - SHIN - 0.12, 0.12);
      }
    } else {
      for (let i = 0; i < 2; i++) {
        const L = this.legs[i];
        const base = i === 0 ? J.KNEE_L : J.KNEE_R;
        if (L.stance) {
          this.legIK(i, hx, hy, { x: L.footX, y: 0.03 });
        } else {
          const kx = hx + THIGH * Math.sin(L.a), ky = hy - THIGH * Math.cos(L.a);
          const s = L.a - L.b;
          const ax = kx + SHIN * Math.sin(s), ay = ky - SHIN * Math.cos(s);
          set(base, kx, ky); set(base + 1, ax, ay);
          const fs = s + 0.25;
          set(base + 2, ax + FOOT * Math.cos(fs), ay + FOOT * Math.sin(fs));
        }
      }
    }
    // brazos: oscilan al contrario que la pierna del mismo lado
    const n = jt[J.NECK];
    const swing = m === 'knees' ? [0.4, -0.4] : [-(this.legs[0].a) * 0.95, -(this.legs[1].a) * 0.95];
    if (m === 'stand') { swing[0] = 0.05; swing[1] = -0.05; }
    const air = this.jumpAir;
    for (let i = 0; i < 2; i++) {
      let th = swing[i];
      if (air && this.course.kind !== 'hurdles') th = this.leanKey ? 2.2 : 2.6 - i * 0.4;
      const dx = -Math.sin(phi), dy = -Math.cos(phi);
      const ux = dx * Math.cos(th) - dy * Math.sin(th), uy = dx * Math.sin(th) + dy * Math.cos(th);
      const ex = n.x + UPPER_ARM * ux, ey = n.y + UPPER_ARM * uy;
      const t2 = th + (m === 'stand' ? 0.3 : 1.45);
      const vx = dx * Math.cos(t2) - dy * Math.sin(t2), vy = dx * Math.sin(t2) + dy * Math.cos(t2);
      const e = i === 0 ? J.ELBOW_L : J.ELBOW_R;
      set(e, ex, ey); set(e + 1, ex + FOREARM * vx, ey + FOREARM * vy);
    }
  }

  torso(hx, hy, phi) {
    const s = Math.sin(phi), c = Math.cos(phi);
    const jt = this.joints;
    jt[J.CHEST].x = hx + s * TORSO * 0.5; jt[J.CHEST].y = hy + c * TORSO * 0.5;
    jt[J.NECK].x = hx + s * TORSO; jt[J.NECK].y = hy + c * TORSO;
    const hp = phi * 0.6;
    jt[J.HEAD].x = jt[J.NECK].x + Math.sin(hp) * NECK_HEAD; jt[J.HEAD].y = jt[J.NECK].y + Math.cos(hp) * NECK_HEAD;
  }

  legIK(i, hx, hy, ankle) {
    const base = i === 0 ? J.KNEE_L : J.KNEE_R;
    const k = ik({ x: hx, y: hy }, ankle, THIGH, SHIN, 1);
    const jt = this.joints;
    jt[base].x = k.x; jt[base].y = k.y;
    jt[base + 1].x = ankle.x; jt[base + 1].y = ankle.y;
    jt[base + 2].x = ankle.x + FOOT; jt[base + 2].y = Math.max(0.02, ankle.y - 0.02);
  }

  /** Estado compacto para red / repeticiones. */
  snapshot() {
    const out = new Array(NJ * 2);
    for (let i = 0; i < NJ; i++) { out[i * 2] = this.joints[i].x; out[i * 2 + 1] = this.joints[i].y; }
    return out;
  }
}

function a_eff(ank) { return Math.atan2(ank.x, -ank.y); }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function kneeFromLen(len) {
  const c = (THIGH * THIGH + SHIN * SHIN - len * len) / (2 * THIGH * SHIN);
  return Math.PI - Math.acos(clamp(c, -1, 1));
}
// IK de dos huesos; side=+1 dobla hacia delante (rodilla), -1 hacia atrás (codo)
export function ik(a, b, l1, l2, side) {
  const dx = b.x - a.x, dy = b.y - a.y;
  let d = Math.hypot(dx, dy);
  const dm = Math.min(d, l1 + l2 - 1e-4);
  const cosA = clamp((l1 * l1 + dm * dm - l2 * l2) / (2 * l1 * dm || 1), -1, 1);
  const ang = Math.atan2(dy, dx) + side * Math.acos(cosA);
  return { x: a.x + l1 * Math.cos(ang), y: a.y + l1 * Math.sin(ang) };
}
