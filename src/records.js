// Récords (localStorage) y repeticiones de récords mundiales (IndexedDB).
import { EVENTS, EVENT_BY_ID, better } from './game/events.js';

const LS = 'zl_records_v1';

function load() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(LS)); } catch { /* nada */ }
  if (!d || typeof d !== 'object') d = {};
  for (const ev of EVENTS) {
    if (!d[ev.id]) d[ev.id] = { wr: { value: ev.defWR, name: 'Leyenda', date: null, mode: 'base' }, pbs: {}, history: [] };
  }
  return d;
}
let DB = load();
function save() { localStorage.setItem(LS, JSON.stringify(DB)); }

export function getRecords(id) { return DB[id]; }
export function getWR(id) { return DB[id].wr; }
export function getPB(id, name) { return DB[id].pbs[name.toLowerCase()] ?? null; }
export function allRecords() { return DB; }

/**
 * Registra una marca de un jugador humano.
 * @returns {{pb:boolean, wr:boolean, prevWR:object}}
 */
export function submitResult(id, name, value, mode) {
  const ev = EVENT_BY_ID[id];
  const r = DB[id];
  const key = name.toLowerCase();
  const out = { pb: false, wr: false, prevWR: { ...r.wr } };
  if (value == null || !isFinite(value)) return out;
  if (better(ev, value, r.pbs[key])) { r.pbs[key] = value; out.pb = true; }
  if (better(ev, value, r.wr.value)) {
    r.wr = { value, name, date: new Date().toISOString(), mode };
    r.history.unshift({ ...r.wr });
    r.history = r.history.slice(0, 20);
    out.wr = true;
  }
  save();
  return out;
}
/** Aplicar un récord recibido por red (LAN) para mantener las tablas sincronizadas. */
export function applyRemoteWR(id, wr) {
  const ev = EVENT_BY_ID[id];
  if (better(ev, wr.value, DB[id].wr.value)) { DB[id].wr = wr; DB[id].history.unshift({ ...wr }); save(); }
}
export function resetRecords() { localStorage.removeItem(LS); DB = load(); }

// ------------------------------------------------------------ repeticiones
let dbp = null;
function idb() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    if (!window.indexedDB) { rej(new Error('IndexedDB no disponible')); return; }
    const rq = indexedDB.open('zancada_loca', 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore('replays', { keyPath: 'id', autoIncrement: true });
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
  return dbp;
}
function tx(mode, fn) {
  return idb().then(db => new Promise((res, rej) => {
    const t = db.transaction('replays', mode);
    const st = t.objectStore('replays');
    const r = fn(st);
    t.oncomplete = () => res(r && r.result !== undefined ? r.result : undefined);
    t.onerror = () => rej(t.error);
  }));
}
export function saveReplay(rep) { return tx('readwrite', st => st.add(rep)).catch(e => console.warn('No se pudo guardar la repetición', e)); }
export function listReplays() {
  return tx('readonly', st => st.getAll()).then(all => (all || []).map(r => ({ id: r.id, eventId: r.eventId, name: r.name, value: r.value, date: r.date, mode: r.mode })).reverse()).catch(() => []);
}
export function getReplay(id) { return tx('readonly', st => st.get(id)); }
export function deleteReplay(id) { return tx('readwrite', st => st.delete(id)); }
