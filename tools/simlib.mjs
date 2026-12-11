// Simulación sin gráficos para ajustar la física: node tools/sim.mjs [evento] [nivel] [n]
import { Athlete } from '../src/physics/athlete.js';
import { AIController } from '../src/game/ai.js';
import { buildCourse, resetCourse, EVENTS } from '../src/game/events.js';
import { DT } from '../src/physics/constants.js';

function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export function runOne(id, level, seed, verbose = false) {
  const c = buildCourse(id); resetCourse(c);
  const a = new Athlete(c, 0);
  const ai = new AIController(level, mulberry(seed));
  a.go();
  const stats = { falls: 0, knees: 0, hits: 0, foul: false, fail: false, maxV: 0, result: null };
  for (let t = 0; t < 40 / DT; t++) {
    const inp = ai.think(a);
    const ev = a.step(inp);
    stats.maxV = Math.max(stats.maxV, a.vx);
    for (const e of ev) {
      if (e === 'fall') stats.falls++;
      if (e === 'knees') stats.knees++;
      if (e === 'hurdleHit') stats.hits++;
      if (e === 'foul') stats.foul = true;
      if (e === 'tripleFail') stats.fail = true;
      if (verbose && e !== 'step') console.log((t * DT).toFixed(2), e, a.x.toFixed(2), a.vx.toFixed(2), a.phi.toFixed(2));
    }
    if (c.finishX !== null && a.chestX >= c.finishX) { stats.result = a.time; break; }
    if (ev.includes('measured')) { stats.result = a.markX - c.boardX; break; }
    if (verbose && t % 24 === 0) console.log(`t=${(t * DT).toFixed(2)} x=${a.x.toFixed(2)} y=${a.y.toFixed(2)} vx=${a.vx.toFixed(2)} phi=${a.phi.toFixed(2)} mode=${a.mode} st=${+a.legs[0].stance}${+a.legs[1].stance} a=${a.legs[0].a.toFixed(2)},${a.legs[1].a.toFixed(2)}`);
  }
  return stats;
}

