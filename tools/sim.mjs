import { runOne } from './simlib.mjs';
import { EVENTS } from '../src/game/events.js';
const [, , ev = 'all', level = 'all', n = '6', v] = process.argv;
const evs = ev === 'all' ? EVENTS.map(e => e.id) : [ev];
const lvls = level === 'all' ? ['facil', 'medio', 'dificil', 'experto'] : [level];
for (const e of evs) for (const l of lvls) {
  const rs = [];
  let f = 0, k = 0, h = 0, fo = 0, fa = 0, mv = 0;
  for (let s = 1; s <= +n; s++) {
    const r = runOne(e, l, s, v === 'v');
    rs.push(r.result == null ? NaN : r.result);
    f += r.falls; k += r.knees; h += r.hits; fo += r.foul; fa += r.fail; mv = Math.max(mv, r.maxV);
  }
  console.log(e.padEnd(8), l.padEnd(8), rs.map(x => x.toFixed(2)).join(' '), `| caídas ${f} rodillas ${k} vallas ${h} nulos ${fo} fallos ${fa} vmax ${mv.toFixed(1)}`);
}
