// Definición de las modalidades y su geometría.
import { SURFACE } from '../physics/constants.js';

export const EVENTS = [
  { id: 's10', name: '10 metros', short: '10m', kind: 'sprint', dist: 10, type: 'race', icon: '🏃', defWR: 2.35 },
  { id: 's30', name: '30 metros', short: '30m', kind: 'sprint', dist: 30, type: 'race', icon: '🏃', defWR: 4.6 },
  { id: 's60', name: '60 metros', short: '60m', kind: 'sprint', dist: 60, type: 'race', icon: '🏃', defWR: 7.6 },
  { id: 's100', name: '100 metros', short: '100m', kind: 'sprint', dist: 100, type: 'race', icon: '🏃', defWR: 11.6 },
  { id: 'long', name: 'Salto largo', short: 'Largo', kind: 'long', type: 'jump', icon: '🦘', defWR: 6.6 },
  { id: 'triple', name: 'Triple salto', short: 'Triple', kind: 'triple', type: 'jump', icon: '🦘', defWR: 13.2 },
  { id: 'h60', name: '60m vallas', short: '60m V', kind: 'hurdles', dist: 60, type: 'race', icon: '🚧', defWR: 8.9 },
  { id: 'h110', name: '110m vallas', short: '110m V', kind: 'hurdles', dist: 110, type: 'race', icon: '🚧', defWR: 15.8 },
  { id: 'steeple', name: '100m obstáculos con ría', short: 'Ría', kind: 'steeple', dist: 100, type: 'race', icon: '💦', defWR: 14.5, extra: true },
];
export const EVENT_BY_ID = Object.fromEntries(EVENTS.map(e => [e.id, e]));
export const OCTATHLON = ['s10', 's30', 's60', 's100', 'long', 'triple', 'h60', 'h110'];

export const BOARD_X = 40;

export function buildCourse(id) {
  const ev = EVENT_BY_ID[id];
  const c = {
    id, kind: ev.kind, startX: 0, finishX: ev.dist ?? null,
    hurdles: null, boardX: null, sandStart: null, sandEnd: null, water: null,
  };
  if (ev.kind === 'hurdles') {
    c.hurdles = [];
    const first = ev.dist === 60 ? 13 : 13.72, n = ev.dist === 60 ? 5 : 10;
    for (let i = 0; i < n; i++) c.hurdles.push({ x: first + i * 9.14, h: 0.76, down: false, fixed: false });
  }
  if (ev.kind === 'steeple') {
    c.hurdles = [20, 40, 60, 80].map(x => ({ x, h: 0.7, down: false, fixed: true }));
    c.water = [60.35, 63.6];
  }
  if (ev.kind === 'long') { c.boardX = BOARD_X; c.sandStart = BOARD_X + 1; c.sandEnd = BOARD_X + 10.5; c.startX = 0; }
  if (ev.kind === 'triple') { c.boardX = BOARD_X; c.sandStart = BOARD_X + 9.5; c.sandEnd = BOARD_X + 19; c.startX = 0; }
  c.surfaceAt = (x) => {
    if (c.sandStart !== null && x >= c.sandStart && x <= c.sandEnd) return SURFACE.SAND;
    if (c.water && x >= c.water[0] && x <= c.water[1]) return SURFACE.WATER;
    return SURFACE.TRACK;
  };
  return c;
}

export function resetCourse(c) {
  if (c.hurdles) for (const h of c.hurdles) { h.down = false; h.downT = 0; }
}

/** Formato de marca. */
export function fmtResult(ev, v) {
  if (v == null || !isFinite(v)) return '—';
  return ev.type === 'race' ? v.toFixed(2) + ' s' : v.toFixed(2) + ' m';
}
/** ¿a es mejor que b? */
export function better(ev, a, b) {
  if (a == null || !isFinite(a)) return false;
  if (b == null || !isFinite(b)) return true;
  return ev.type === 'race' ? a < b : a > b;
}

/** Puntos de combinada (estilo decatlón simplificado, ~1000 = nivel récord). */
export function points(ev, v) {
  if (v == null || !isFinite(v) || v <= 0) return 0;
  const wr = ev.defWR;
  if (ev.type === 'race') return Math.max(0, Math.round(1000 * Math.pow(Math.max(0, 2.2 - v / wr) / 1.2, 1.6)));
  return Math.max(0, Math.round(1000 * Math.pow(Math.max(0, v / wr - 0.25) / 0.75, 1.5)));
}
