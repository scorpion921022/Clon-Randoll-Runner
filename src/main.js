// Zancada Loca — juego de atletismo ragdoll (Three.js). Punto de entrada.
import { Arena, laneZ, RUNWAY_Z } from './render/arena.js';
import { SKINS, HAIRS } from './render/athleteMesh.js';
import { EVENTS, EVENT_BY_ID, OCTATHLON, buildCourse, fmtResult, points } from './game/events.js';
import { RaceRunner } from './game/race.js';
import { JumpRunner } from './game/jump.js';
import { AIController, DIFFICULTY } from './game/ai.js';
import { DT } from './physics/constants.js';
import { playerInput, consumePresses, KEYMAPS, keyLabel, captureNextKey, setKeymaps, DEFAULT_KEYMAPS } from './input.js';
import { initAudio, sfx, crowd, setMuted, isMuted } from './audio.js';
import * as REC from './records.js';
import { ReplayPlayer } from './replay.js';
import { Net } from './net.js';

const $ = (s) => document.querySelector(s);
const screenEl = $('#screen');
const arena = new Arena($('#game'));

const AI_NAMES = ['Rayo Gómez', 'Patas Largas', 'Flecha Ruiz', 'Turbo López', 'Galgo Díaz', 'Cohete Martín', 'Brisa Torres', 'Tornado Vega', 'Chispa Rubio', 'Relámpago Sanz', 'Gacela Moreno', 'Centella Gil'];
const COLORS = ['#e63946', '#3a86ff', '#ffbe0b', '#2a9d8f', '#8338ec', '#fb5607', '#06d6a0', '#ff006e'];
const SHORTS = ['#1d3557', '#111111', '#ffffff', '#0b3d2e', '#3c096c', '#222244'];

function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function makeLook(jersey, n, rng = Math.random) {
  return { jersey, shorts: SHORTS[Math.floor(rng() * SHORTS.length)], skin: SKINS[Math.floor(rng() * SKINS.length)], hair: HAIRS[Math.floor(rng() * HAIRS.length)], shoes: rng() < 0.5 ? '#ffffff' : '#ff3d3d', number: n };
}

// ---------------------------------------------------------------- ajustes
const SETTINGS_LS = 'zl_settings_v1';
const settings = Object.assign({
  players: [{ name: 'Jugador 1', color: COLORS[0] }, { name: 'Jugador 2', color: COLORS[1] }, { name: 'Jugador 3', color: COLORS[2] }, { name: 'Jugador 4', color: COLORS[3] }],
  nLocal: 2, difficulty: 'medio', aiSolo: 5, aiLocal: 4, attempts: 3, events: ['s100'], lanName: 'Jugador', lanColor: COLORS[4],
}, (() => { try { return JSON.parse(localStorage.getItem(SETTINGS_LS)) || {}; } catch { return {}; } })());
const saveSettings = () => localStorage.setItem(SETTINGS_LS, JSON.stringify(settings));

// ---------------------------------------------------------------- mensajes
function banner(text, kind = 'info', dur = 1.5) {
  const el = document.createElement('div');
  el.className = 'msg ' + kind; el.textContent = text;
  const b = $('#banner');
  if (kind === 'big' || kind === 'result') b.innerHTML = '';
  b.appendChild(el);
  setTimeout(() => el.remove(), dur * 1000);
}
function flash() { const f = $('#flash'); f.style.transition = 'none'; f.style.opacity = '0.9'; requestAnimationFrame(() => { f.style.transition = 'opacity .8s'; f.style.opacity = '0'; }); }
function setScreen(html) { screenEl.innerHTML = html; }

// ---------------------------------------------------------------- estado global
const app = {
  mode: 'menu',     // menu | intro | event | results | celebrate | replay | podium | wait
  match: null,
  runner: null,
  demo: null,
  player: null,     // ReplayPlayer
  paused: false,
  net: null,
  lanLobby: null,
  onKey: null,
};

// ================================================================= DEMO (fondo de menús)
function startDemo() {
  const comps = [0, 1, 2, 3].map(i => ({ name: AI_NAMES[i], look: makeLook(COLORS[i + 1], i + 1), isAI: true, type: 'ai', ai: new AIController(['experto', 'dificil', 'medio', 'dificil'][i]) }));
  const ev = EVENT_BY_ID[['s100', 'h110', 's60'][Math.floor(Math.random() * 3)]];
  const ctx = makeLocalCtx(comps, { quiet: true });
  const r = new RaceRunner(ev, comps, ctx);
  r.say = () => {};
  app.demo = { runner: r, ev, comps };
  setupArenaRace(r, comps, [0]);
}

// ================================================================= CONTEXTOS
function makeLocalCtx(comps, opts = {}) {
  const rng = mulberry(opts.seed ?? Math.floor(Math.random() * 1e9));
  return {
    rng,
    isLocal: (k) => comps[k].type !== 'remote',
    input: (k, a) => comps[k].type === 'ai' ? comps[k].ai.think(a) : comps[k].type === 'human' ? playerInput(comps[k].pad) : { left: false, right: false, lean: false },
    audible: (k) => !opts.quiet && (comps[k].type === 'human' || app.runner?.ev?.type === 'jump'),
    sound: (n) => { if (opts.quiet) return; if (n === 'crowdUp') crowd(0.45); else sfx[n]?.(); },
    athleteEvent: (k, e) => {
      if (opts.quiet) return;
      if (e === 'step' && comps[k].type === 'human') sfx.step();
      else if (e === 'hurdleHit') sfx.hurdle();
      else if (e === 'fall') { sfx.thud(); crowd(0.6); setTimeout(() => crowd(0.2), 1200); }
      else if (e === 'landSand' || e === 'landRagdoll') sfx.sand();
      else if (e === 'splash') sfx.splash();
      else if (e === 'foul') sfx.whistle();
      else if (e === 'jump') crowd(0.5);
    },
    finished: (k) => { if (!opts.quiet && comps[k].type === 'human') { crowd(0.8); setTimeout(() => crowd(0.2), 2000); } },
  };
}

// ================================================================= ARENA SETUP
function setupArenaRace(runner, comps, followKs) {
  arena.hidePodium();
  arena.effects.clear();
  arena.stadium.setCourse(runner.ev, runner.courses, runner.lanes);
  arena.setAthletes(comps.map((c, k) => ({ look: c.look, lane: runner.lanes[k] })));
  arena.setViews(followKs);
  arena.snapViews(followKs.map(() => 0));
}
function setupArenaJump(runner, comps) {
  arena.hidePodium();
  arena.effects.clear();
  arena.stadium.setCourse(runner.ev, [runner.course], [3]);
  arena.setAthletes(comps.map(c => ({ look: c.look, z: RUNWAY_Z })));
  arena.setViews([0]);
  arena.snapViews([0]);
}

// ================================================================= MENÚS
function titleScreen() {
  app.mode = 'menu';
  hideHud();
  if (!app.demo) startDemo();
  setScreen(`<div class="panel">
    <h1 class="title">ZANCADA <span>LOCA</span></h1>
    <div class="subtitle">Atletismo ragdoll · una tecla por pierna · ¡no te caigas!</div>
    <div class="menu">
      <button class="btn gold" data-go="solo">🏃 Solitario</button>
      <button class="btn" data-go="local">👥 Multijugador local (2-4)</button>
      <button class="btn" data-go="lan">🌐 Multijugador online (salas)</button>
      <button class="btn" data-go="records">🏆 Récords</button>
      <button class="btn" data-go="replays">🎬 Repeticiones de récords</button>
      <button class="btn" data-go="controls">⌨️ Controles</button>
      <button class="btn small" data-go="mute">${isMuted() ? '🔇 Sonido: NO' : '🔊 Sonido: SÍ'}</button>
    </div>
  </div><div class="hint">Corre con <kbd>←</kbd> <kbd>→</kbd> (una tecla por pierna, alternando con ritmo) · <kbd>↑</kbd> inclinarse / saltar</div>`);
  bindGo({
    solo: () => setupScreen('solo'), local: () => setupScreen('local'), lan: lanScreen,
    records: recordsScreen, replays: replaysScreen, controls: controlsScreen,
    mute: () => { setMuted(!isMuted()); titleScreen(); },
  });
}

function bindGo(map) {
  screenEl.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { initAudio(); sfx.click(); map[b.dataset.go]?.(b); }));
}

function eventCards(selected, readonly = false) {
  return `<div class="events">${EVENTS.map(e => {
    const wr = REC.getWR(e.id);
    return `<div class="evcard ${selected.includes(e.id) ? 'on' : ''}" data-ev="${e.id}" ${readonly ? 'style="cursor:default"' : ''}>
      <div class="ic">${e.icon}</div><div class="nm">${e.name} ${e.extra ? '<span class="tag">EXTRA</span>' : ''}</div>
      <div class="wr">WR ${fmtResult(e, wr.value)} · ${esc(wr.name)}</div></div>`;
  }).join('')}</div>`;
}
function eventPresets() {
  return `<div class="row" style="margin:8px 0"><span class="note">Rápido:</span>
    <button class="btn small" data-pre="speed">Velocidad</button>
    <button class="btn small" data-pre="jumps">Saltos</button>
    <button class="btn small" data-pre="hurdles">Vallas</button>
    <button class="btn small gold" data-pre="octa">Octatlón (8 pruebas)</button>
    <button class="btn small" data-pre="all">Todas</button>
    <button class="btn small red" data-pre="none">Ninguna</button></div>`;
}
function bindEvents(sel, onChange) {
  screenEl.querySelectorAll('[data-ev]').forEach(c => c.addEventListener('click', () => {
    const id = c.dataset.ev;
    const i = sel.indexOf(id);
    if (i >= 0) sel.splice(i, 1); else sel.push(id);
    sel.sort((a, b) => EVENTS.findIndex(e => e.id === a) - EVENTS.findIndex(e => e.id === b));
    c.classList.toggle('on', i < 0); sfx.click(); onChange?.();
  }));
  screenEl.querySelectorAll('[data-pre]').forEach(b => b.addEventListener('click', () => {
    const p = { speed: ['s10', 's30', 's60', 's100'], jumps: ['long', 'triple'], hurdles: ['h60', 'h110', 'steeple'], octa: OCTATHLON, all: EVENTS.map(e => e.id), none: [] }[b.dataset.pre];
    sel.length = 0; sel.push(...p);
    screenEl.querySelectorAll('[data-ev]').forEach(c => c.classList.toggle('on', sel.includes(c.dataset.ev)));
    sfx.click(); onChange?.();
  }));
}

function setupScreen(mode) {
  const solo = mode === 'solo';
  const sel = settings.events.slice();
  const n = solo ? 1 : settings.nLocal;
  const playerRows = () => Array.from({ length: n }, (_, i) => {
    const p = settings.players[i]; const k = KEYMAPS[i];
    return `<div class="player"><span class="num">${i + 1}</span>
      <input type="text" maxlength="14" data-pn="${i}" value="${esc(p.name)}">
      <input type="color" data-pc="${i}" value="${p.color}">
      <span class="note">Piernas <kbd>${keyLabel(k.left)}</kbd> <kbd>${keyLabel(k.right)}</kbd> · inclinarse <kbd>${keyLabel(k.lean)}</kbd></span></div>`;
  }).join('');
  const aiKey = solo ? 'aiSolo' : 'aiLocal';
  const maxAI = 8 - n;
  settings[aiKey] = Math.min(settings[aiKey], maxAI);
  setScreen(`<div class="panel" style="width:900px">
    <h2>${solo ? 'Solitario' : 'Multijugador local'}</h2>
    ${solo ? '' : `<div class="row"><span>Jugadores:</span>${[2, 3, 4].map(k => `<button class="btn small ${k === n ? 'gold' : ''}" data-np="${k}">${k}</button>`).join('')}
      <span class="note">Todos en el mismo teclado (o con mandos).</span></div>`}
    <div class="players" style="margin-top:10px">${playerRows()}</div>
    <h3>Rivales controlados por la máquina</h3>
    <div class="row">
      <label>Número <select id="ai-n">${Array.from({ length: maxAI + 1 }, (_, i) => `<option ${i === settings[aiKey] ? 'selected' : ''}>${i}</option>`).join('')}</select></label>
      <label>Dificultad <select id="ai-d">${Object.entries(DIFFICULTY).map(([k, v]) => `<option value="${k}" ${k === settings.difficulty ? 'selected' : ''}>${v.name}</option>`).join('')}</select></label>
      <label>Intentos en saltos <select id="att">${[1, 2, 3].map(i => `<option ${i === settings.attempts ? 'selected' : ''}>${i}</option>`).join('')}</select></label>
    </div>
    <p class="note">Carreras: todos a la vez (máx. 8 calles). Saltos: por turnos.</p>
    <h3>Pruebas</h3>${eventPresets()}${eventCards(sel)}
    <div class="row end" style="margin-top:16px">
      <button class="btn red" data-go="back">Volver</button>
      <button class="btn gold" data-go="start" id="startbtn">¡A competir!</button>
    </div></div>`);
  const sync = () => {
    screenEl.querySelectorAll('[data-pn]').forEach(i => { settings.players[+i.dataset.pn].name = i.value.trim() || `Jugador ${+i.dataset.pn + 1}`; });
    screenEl.querySelectorAll('[data-pc]').forEach(i => { settings.players[+i.dataset.pc].color = i.value; });
    settings[aiKey] = +$('#ai-n').value; settings.difficulty = $('#ai-d').value; settings.attempts = +$('#att').value;
    settings.events = sel.slice(); saveSettings();
    $('#startbtn').disabled = sel.length === 0;
  };
  screenEl.querySelectorAll('input,select').forEach(i => i.addEventListener('change', sync));
  screenEl.querySelectorAll('[data-np]').forEach(b => b.addEventListener('click', () => { sync(); settings.nLocal = +b.dataset.np; saveSettings(); setupScreen(mode); }));
  bindEvents(sel, sync);
  sync();
  bindGo({
    back: titleScreen,
    start: () => {
      sync();
      if (!sel.length) return;
      const comps = [];
      for (let i = 0; i < n; i++) comps.push({ name: settings.players[i].name, look: makeLook(settings.players[i].color, i + 1), isAI: false, type: 'human', pad: i });
      const used = new Set(comps.map(c => c.look.jersey));
      const freeCols = COLORS.filter(c => !used.has(c));
      const names = AI_NAMES.slice().sort(() => Math.random() - 0.5);
      for (let i = 0; i < settings[aiKey]; i++) comps.push({ name: names[i], look: makeLook(freeCols[i % freeCols.length], n + i + 1), isAI: true, type: 'ai', level: settings.difficulty });
      startMatch({ mode, events: sel.slice(), comps, attempts: settings.attempts });
    },
  });
}

function controlsScreen() {
  const maps = KEYMAPS.map(k => ({ ...k }));
  const render = () => {
    setScreen(`<div class="panel" style="width:720px"><h2>Controles</h2>
      <p>Cada tecla mueve <b>una pierna</b>: púlsala para levantar y adelantar esa pierna, suéltala para apoyarla y empujar.
      Alterna izquierda/derecha <b>con ritmo</b>: si machacas, pulsas las dos a la vez o repites pierna, tropezarás y acabarás corriendo de rodillas o por los suelos.
      Para levantarte de rodillas, alterna las piernas varias veces.</p>
      <p><b>Inclinarse</b>: lánzate en la meta, salta las vallas y bate en la tabla de los saltos (en el aire, las piernas pulsadas se estiran hacia delante para caer más lejos).</p>
      <table class="keys"><tr><th>Jugador</th><th>Pierna izq.</th><th>Pierna der.</th><th>Inclinarse</th></tr>
      ${maps.map((k, i) => `<tr><td><b>${i + 1}</b></td>${['left', 'right', 'lean'].map(f => `<td><button class="btn small" data-key="${i}:${f}">${keyLabel(k[f])}</button></td>`).join('')}</tr>`).join('')}
      </table>
      <p class="note">Mandos: el mando N controla al jugador N (gatillos/bumpers = piernas, A = inclinarse). Algunos teclados no registran muchas teclas a la vez; si pasa, reparte jugadores entre teclado y mandos.</p>
      <div class="row end"><button class="btn small" data-go="reset">Restablecer</button><button class="btn red" data-go="back">Volver</button></div></div>`);
    screenEl.querySelectorAll('[data-key]').forEach(b => b.addEventListener('click', () => {
      const [i, f] = b.dataset.key.split(':');
      b.textContent = 'Pulsa…';
      captureNextKey((code) => { if (code !== 'Escape') { maps[+i][f] = code; setKeymaps(maps); } render(); });
    }));
    bindGo({ back: titleScreen, reset: () => { setKeymaps(DEFAULT_KEYMAPS.map(k => ({ ...k }))); controlsScreen(); } });
  };
  render();
}

function recordsScreen() {
  const rows = EVENTS.map(e => {
    const r = REC.getRecords(e.id);
    const pbs = Object.entries(r.pbs).sort((a, b) => e.type === 'race' ? a[1] - b[1] : b[1] - a[1]).slice(0, 3);
    return `<tr><td>${e.icon} ${e.name}</td><td class="num">${fmtResult(e, r.wr.value)}</td><td>${esc(r.wr.name)}${r.wr.date ? ` <span class="note">${new Date(r.wr.date).toLocaleDateString()}</span>` : ' <span class="note">(récord base)</span>'}</td>
      <td class="note">${pbs.map(([n, v]) => `${esc(n)} ${fmtResult(e, v)}`).join(' · ') || '—'}</td></tr>`;
  }).join('');
  setScreen(`<div class="panel" style="width:900px"><h2>🏆 Récords</h2>
    <table><tr><th>Prueba</th><th>Récord mundial</th><th>Plusmarquista</th><th>Mejores marcas personales</th></tr>${rows}</table>
    <div class="row end" style="margin-top:14px"><button class="btn small red" data-go="reset">Borrar récords</button><button class="btn red" data-go="back">Volver</button></div></div>`);
  bindGo({ back: titleScreen, reset: () => { if (confirm('¿Borrar todos los récords y marcas personales?')) { REC.resetRecords(); recordsScreen(); } } });
}

async function replaysScreen() {
  setScreen('<div class="panel"><h2>🎬 Repeticiones</h2><p>Cargando…</p></div>');
  const list = await REC.listReplays();
  setScreen(`<div class="panel" style="width:820px"><h2>🎬 Repeticiones de récords mundiales</h2>
    <p class="note">Solo se guardan cuando se bate un récord mundial (en solitario o multijugador).</p>
    ${list.length ? `<table><tr><th>Prueba</th><th>Marca</th><th>Atleta</th><th>Fecha</th><th></th></tr>
    ${list.map(r => { const e = EVENT_BY_ID[r.eventId]; return `<tr><td>${e.icon} ${e.name}</td><td class="num">${fmtResult(e, r.value)}</td><td>${esc(r.name)}</td><td class="note">${new Date(r.date).toLocaleString()}</td>
      <td><button class="btn small gold" data-go="play" data-id="${r.id}">▶ Ver</button> <button class="btn small red" data-go="del" data-id="${r.id}">✖</button></td></tr>`; }).join('')}</table>` : '<p>Aún no hay repeticiones. ¡Bate un récord mundial!</p>'}
    <div class="row end" style="margin-top:14px"><button class="btn red" data-go="back">Volver</button></div></div>`);
  bindGo({
    back: titleScreen,
    play: async (b) => { const rep = await REC.getReplay(+b.dataset.id); if (rep) playReplay(rep, replaysScreen); },
    del: async (b) => { if (confirm('¿Borrar esta repetición?')) { await REC.deleteReplay(+b.dataset.id); replaysScreen(); } },
  });
}

// ================================================================= PARTIDA
function startMatch(cfg) {
  initAudio();
  app.demo = null;
  cfg.comps.forEach((c, k) => {
    c.k = k;
    if (c.type === 'ai') c.ai = null;
  });
  app.match = { ...cfg, idx: -1, table: cfg.comps.map(() => ({ total: 0, per: {} })) };
  nextEvent();
}

function nextEvent() {
  const m = app.match;
  m.idx++;
  if (m.idx >= m.events.length) { podium(); return; }
  const ev = EVENT_BY_ID[m.events[m.idx]];
  app.mode = 'intro';
  hideHud();
  const wr = REC.getWR(ev.id);
  const humans = m.comps.filter(c => c.type === 'human');
  setScreen(`<div class="panel" style="text-align:center;min-width:480px">
    <div class="note">Prueba ${m.idx + 1} de ${m.events.length}</div>
    <h1 class="title" style="font-size:64px">${ev.icon} ${ev.name}</h1>
    <p style="font-size:20px">Récord mundial: <b style="color:#ffd23f">${fmtResult(ev, wr.value)}</b> — ${esc(wr.name)}</p>
    ${humans.map(c => `<div>${esc(c.name)}: PB ${fmtResult(ev, REC.getPB(ev.id, c.name))} · <kbd>${keyLabel(KEYMAPS[c.pad].left)}</kbd><kbd>${keyLabel(KEYMAPS[c.pad].right)}</kbd> piernas · <kbd>${keyLabel(KEYMAPS[c.pad].lean)}</kbd> ${ev.type === 'jump' ? 'batir' : ev.kind === 'sprint' ? 'lanzarse en meta' : 'saltar'}</div>`).join('')}
    <p class="note">${eventTip(ev)}</p>
    <p id="intro-wait">${m.mode === 'lan' && !app.net.isHost ? 'Esperando al anfitrión…' : 'Pulsa <kbd>Enter</kbd> para empezar'}</p></div>`);
  prepareEvent(ev);
  const go = () => { if (app.mode !== 'intro') return; if (m.mode === 'lan') { if (!app.net.isHost) return; app.net.relay({ t: 'begin', idx: m.idx }); } beginEvent(); };
  app.onKey = (code) => { if (code === 'Enter' || code === 'Space') go(); };
  app.introTimer = setTimeout(go, m.mode === 'lan' ? 3500 : 6000);
}

function eventTip(ev) {
  if (ev.type === 'jump') return ev.kind === 'triple'
    ? 'Corre, bate con inclinarse antes de la tabla y vuelve a pulsar inclinarse justo al tocar el suelo en cada uno de los tres saltos.'
    : 'Corre y pulsa inclinarse justo antes de la tabla blanca. En el aire mantén las piernas para estirarlas… ¡pero no caigas de culo!';
  if (ev.kind === 'hurdles') return 'Pulsa inclinarse unos 2-3 m antes de cada valla para saltarla. Si la golpeas, perderás velocidad.';
  if (ev.kind === 'steeple') return 'Barreras fijas: si las tocas, te caes. Tras la tercera hay una ría: ¡salta lejos!';
  return 'No te muevas hasta el disparo. Alterna las piernas con ritmo y lánzate en la meta.';
}

/** Crea el corredor de la prueba (sin empezar). */
function prepareEvent(ev) {
  const m = app.match;
  m.comps.forEach(c => { if (c.type === 'ai') c.ai = new AIController(c.level || settings.difficulty); });
  const ctx = m.mode === 'lan' ? makeLanCtx(m) : makeLocalCtx(m.comps, { seed: m.seed ? m.seed + m.idx : undefined });
  let r;
  if (ev.type === 'race') {
    r = new RaceRunner(ev, m.comps, ctx);
    const follow = m.comps.map((c, k) => k).filter(k => m.comps[k].type === 'human');
    setupArenaRace(r, m.comps, follow.length ? follow : [0]);
  } else {
    ctx.attemptDone = (k, n, value, reason, runner) => onAttemptDone(k, n, value, reason, runner);
    ctx.turnStart = () => {};
    r = new JumpRunner(ev, m.comps, ctx, m.attempts);
    setupArenaJump(r, m.comps);
  }
  app.runner = r;
  app.bestJumpRep = {};
}

function beginEvent() {
  clearTimeout(app.introTimer);
  app.mode = 'event';
  bindEventKeys();
  setScreen('');
  showHud();
  crowd(0.15);
}

function bindEventKeys() {
  app.onKey = (code) => {
    if (code === 'Escape' && app.match.mode !== 'lan') pauseMenu();
    if (code === 'Enter' && app.runner instanceof JumpRunner) skipAIAttempt();
  };
}

function skipAIAttempt() {
  const r = app.runner;
  if (!r || r.done || r.state !== 'active') return;
  const c = app.match.comps[r.k];
  if (c.type !== 'ai') return;
  for (let i = 0; i < 4000 && r.state === 'active'; i++) r.update(DT);
}

function pauseMenu() {
  app.paused = true;
  setScreen(`<div class="panel"><h2>Pausa</h2><div class="menu">
    <button class="btn gold" data-go="cont">Continuar</button>
    <button class="btn red" data-go="quit">Abandonar al menú</button></div></div>`);
  bindGo({ cont: () => { app.paused = false; setScreen(''); }, quit: () => { app.paused = false; app.match = null; app.runner = null; titleScreen(); } });
}

// ---------------------------------------------------------------- final de prueba
function onAttemptDone(k, n, value, reason, runner) {
  const m = app.match;
  const c = m.comps[k];
  const ev = runner.ev;
  // repetición del mejor intento del atleta
  const rep = runner.recorder.build({ focus: 0, name: c.name, value });
  if (value != null && (!app.bestJumpRep[k] || value > app.bestJumpRep[k].value)) app.bestJumpRep[k] = rep;
  if (m.mode === 'lan' && runner.ctx.isLocal(k)) app.net.relay({ t: 'jres', idx: m.idx, k, n, value, reason });
  arena.stadium.showFlag(value != null);
  if (value != null) arena.stadium.showMark(runner.course.boardX + value);
  if (value != null) crowd(0.6); else sfx.whistle();
  setTimeout(() => arena.stadium.hideFlag(), 3200);
  if (c.isAI) return;
  if (m.mode === 'lan' && !app.net.isHost) return; // el anfitrión decide los récords
  const res = REC.submitResult(ev.id, c.name, value, m.mode);
  if (res.pb && value != null) banner(`¡Mejor marca personal de ${c.name}!`, 'info', 2);
  if (res.wr) {
    const info = { evId: ev.id, name: c.name, value, prev: res.prevWR, mode: m.mode };
    const full = { ...rep, eventId: ev.id, name: c.name, value, date: new Date().toISOString(), mode: m.mode };
    REC.saveReplay(full);
    if (m.mode === 'lan') app.net.relay({ t: 'wr', info, rep: packRep(full) });
    app.paused = true;
    celebrate(info, runner.recorder.build({ focus: 0 }, Math.max(0, runner.t - 3.4), runner.t + 0.1), () => { app.paused = false; });
  }
}

function endEvent() {
  const m = app.match, r = app.runner, ev = r.ev;
  const st = r.standings();
  const multi = m.events.length > 1;
  const flags = {};
  st.forEach(s => {
    const c = m.comps[s.k];
    const pts = multi ? points(ev, s.value) : 0;
    m.table[s.k].per[ev.id] = { value: s.value, place: s.place, pts };
    m.table[s.k].total += pts;
  });
  let wrInfo = null, wrRep = null;
  if (ev.type === 'race' && (m.mode !== 'lan' || app.net.isHost)) {
    // récords de carrera (los saltos ya se registran intento a intento)
    st.forEach(s => {
      const c = m.comps[s.k];
      if (c.isAI || s.value == null) return;
      const res = REC.submitResult(ev.id, c.name, s.value, m.mode);
      flags[s.k] = res;
      if (res.wr && (!wrInfo || s.value < wrInfo.value)) {
        wrInfo = { evId: ev.id, name: c.name, value: s.value, prev: res.prevWR, mode: m.mode, k: s.k };
      }
    });
    if (wrInfo) {
      const full = r.recorder.build({ focus: wrInfo.k, name: wrInfo.name, value: wrInfo.value, date: new Date().toISOString(), mode: m.mode });
      REC.saveReplay(full);
      wrRep = r.recorder.build({ focus: wrInfo.k }, Math.max(0, wrInfo.value - 2.6), wrInfo.value + 0.9);
      if (m.mode === 'lan') app.net.relay({ t: 'wr', info: wrInfo, rep: packRep(full), clipFrom: Math.max(0, wrInfo.value - 2.6) });
    }
  }
  if (!wrInfo && app.pendingWR && app.pendingWR.info.evId === ev.id) {
    const w = app.pendingWR; app.pendingWR = null;
    wrInfo = w.info; flags[w.info.k] = { wr: true };
    wrRep = r.recorder.build({ focus: w.info.k }, w.clipFrom ?? 0, (w.info.value ?? 0) + 0.9);
  }
  m.lastFlags = flags;
  const show = () => resultsScreen(st, flags);
  if (wrInfo) celebrate(wrInfo, wrRep, show);
  else show();
}

function resultsScreen(st, flags) {
  const m = app.match, r = app.runner, ev = r.ev;
  app.mode = 'results';
  hideHud();
  const multi = m.events.length > 1;
  const isJump = ev.type === 'jump';
  const rows = st.map(s => {
    const c = m.comps[s.k];
    const f = flags[s.k] || {};
    const att = isJump ? r.results[s.k].attempts.map(v => v == null ? '<span style="color:#ff8a8a">X</span>' : v.toFixed(2)).join(' · ') : '';
    return `<tr><td class="place ${s.place ? 'p' + s.place : ''}">${s.place ?? '—'}</td>
      <td><span style="display:inline-block;width:12px;height:12px;background:${c.look.jersey};border-radius:3px"></span> ${esc(c.name)} ${c.isAI ? '<span class="note">(IA)</span>' : ''}
      ${f.wr ? '<span class="badge wr">WR</span>' : f.pb ? '<span class="badge pb">PB</span>' : ''}</td>
      <td class="num">${s.value == null ? (isJump ? 'Nulo' : 'No terminó') : fmtResult(ev, s.value)}</td>
      ${isJump ? `<td class="note">${att}</td>` : ''}
      ${multi ? `<td class="num">${m.table[s.k].per[ev.id].pts}</td><td class="num">${m.table[s.k].total}</td>` : ''}</tr>`;
  }).join('');
  const lanWait = m.mode === 'lan' && !app.net.isHost;
  const last = m.idx >= m.events.length - 1;
  setScreen(`<div class="panel" style="width:820px">
    <h2>${ev.icon} ${ev.name} — Resultados</h2>
    <table><tr><th>#</th><th>Atleta</th><th>Marca</th>${isJump ? '<th>Intentos</th>' : ''}${multi ? '<th>Puntos</th><th>Total</th>' : ''}</tr>${rows}</table>
    <div class="row end" style="margin-top:14px">
      <button class="btn" data-go="replay">🎬 Ver repetición</button>
      ${lanWait ? '<span class="note">Esperando al anfitrión…</span>' : `<button class="btn gold" data-go="next">${last ? '🏆 Podio' : 'Siguiente prueba ▶'}</button>`}
    </div></div>`);
  const next = () => { if (m.mode === 'lan') { if (!app.net.isHost) return; app.net.relay({ t: 'next', idx: m.idx }); } nextEvent(); };
  app.onKey = (code) => { if (code === 'Enter') next(); };
  bindGo({
    next,
    replay: () => {
      let rep;
      if (isJump) {
        const best = st.find(s => app.bestJumpRep[s.k]);
        rep = best ? app.bestJumpRep[best.k] : r.recorder.build({ focus: 0 });
      } else {
        const human = m.comps.findIndex(c => c.type === 'human');
        rep = r.recorder.build({ focus: human >= 0 ? human : st[0].k });
      }
      playReplay(rep, () => resultsScreen(st, flags));
    },
  });
}

// ---------------------------------------------------------------- celebración WR
function celebrate(info, rep, then) {
  const ev = EVENT_BY_ID[info.evId];
  const prevMode = app.mode;
  app.mode = 'celebrate';
  hideHud();
  setScreen('');
  $('#wr-value').textContent = fmtResult(ev, info.value);
  $('#wr-name').textContent = `${info.name} · ${ev.name}`;
  $('#wr-prev').textContent = `Anterior: ${fmtResult(ev, info.prev?.value)} (${info.prev?.name ?? '—'})`;
  $('#wr').classList.remove('hidden');
  $('#banner').innerHTML = '';
  flash(); sfx.record();
  arena.stadium.excite = 1;
  arena.stadium.setBoardText('RÉCORD', 'MUNDIAL');
  let player = null;
  if (rep) {
    setupReplayArena(rep);
    player = new ReplayPlayer(rep);
    player.speed = 0.35;
  }
  const fx = player ? (player.update(0), player.focusX()) : 0;
  arena.effects.celebrate(fx, 8);
  arena.effects.confettiBurst(fx + 2, 6, -3, 500);
  app.celebration = { player, t: 0, then, prevMode };
  const end = () => {
    if (!app.celebration) return;
    $('#wr').classList.add('hidden');
    arena.stadium.setBoardText('ZANCADA', 'LOCA');
    const cb = app.celebration.then;
    app.celebration = null;
    // restaurar la escena de la prueba
    if (app.runner && app.match) {
      if (app.runner instanceof JumpRunner) setupArenaJump(app.runner, app.match.comps);
      else {
        const follow = app.match.comps.map((c, k) => k).filter(k => app.match.comps[k].type === 'human');
        setupArenaRace(app.runner, app.match.comps, follow.length ? follow : [0]);
      }
      app.mode = app.runner.done ? 'results' : 'event';
      if (app.mode === 'event') { showHud(); bindEventKeys(); }
    }
    cb?.();
  };
  app.celebration.end = end;
  app.onKey = (code) => { if ((code === 'Enter' || code === 'Space') && app.celebration?.t > 1.5) end(); };
  setTimeout(() => { if (app.celebration) arena.effects.confettiBurst(fx + 5, 6, -3, 400); }, 1500);
}

// ---------------------------------------------------------------- repeticiones
function setupReplayArena(rep) {
  const ev = EVENT_BY_ID[rep.eventId];
  arena.hidePodium();
  rep._courses = rep.entries.map(() => buildCourse(rep.eventId));
  if (ev.type === 'race') {
    arena.stadium.setCourse(ev, rep._courses, rep.entries.map(e => e.lane));
    arena.setAthletes(rep.entries.map(e => ({ look: e.look, lane: e.lane })));
  } else {
    arena.stadium.setCourse(ev, [rep._courses[0]], [3]);
    arena.setAthletes(rep.entries.map(e => ({ look: e.look, z: RUNWAY_Z })));
  }
  arena.setViews([rep.focus ?? 0]);
}

function playReplay(rep, onExit) {
  app.mode = 'replay';
  hideHud();
  setScreen('<div class="rlabel">● REPETICIÓN</div>');
  setupReplayArena(rep);
  const p = new ReplayPlayer(rep);
  app.player = p;
  p.update(0);
  arena.snapViews([p.focusX()]);
  const bar = $('#replaybar');
  bar.classList.remove('hidden');
  const speeds = [0.25, 0.5, 1, 2];
  const upd = () => { $('#rb-play').textContent = p.playing ? '⏸' : '▶'; $('#rb-speed').textContent = 'x' + p.speed; };
  bar.onclick = (e) => {
    const a = e.target.dataset?.a; if (!a) return;
    sfx.click();
    if (a === 'restart') { p.t = 0; p.playing = true; }
    if (a === 'back') p.t = Math.max(0, p.t - 2);
    if (a === 'fwd') p.t = Math.min(p.duration, p.t + 2);
    if (a === 'play') { if (p.t >= p.duration) p.t = 0; p.playing = !p.playing; }
    if (a === 'speed') p.speed = speeds[(speeds.indexOf(p.speed) + 1) % speeds.length];
    if (a === 'exit') exit();
    upd();
  };
  $('#rb-seek').oninput = (e) => { p.t = (+e.target.value / 1000) * p.duration; };
  const exit = () => {
    bar.classList.add('hidden');
    app.player = null;
    if (app.runner && app.match) {
      if (app.runner instanceof JumpRunner) setupArenaJump(app.runner, app.match.comps);
      else setupArenaRace(app.runner, app.match.comps, [0]);
    } else { app.demo = null; startDemo(); }
    onExit?.();
  };
  app.onKey = (code) => {
    if (code === 'Escape') exit();
    if (code === 'Space') { p.playing = !p.playing; upd(); }
    if (code === 'ArrowLeft') p.t = Math.max(0, p.t - 1);
    if (code === 'ArrowRight') p.t = Math.min(p.duration, p.t + 1);
  };
  upd();
}

// ---------------------------------------------------------------- podio
function podium() {
  const m = app.match;
  app.mode = 'podium';
  hideHud();
  const multi = m.events.length > 1;
  let order;
  if (multi) order = m.comps.map((c, k) => k).sort((a, b) => m.table[b].total - m.table[a].total);
  else {
    const id = m.events[0];
    order = m.comps.map((c, k) => k).sort((a, b) => (m.table[a].per[id].place ?? 99) - (m.table[b].per[id].place ?? 99));
  }
  arena.showPodium(order.map(k => ({ look: m.comps[k].look })));
  sfx.podium(); setTimeout(() => sfx.cheer(), 400);
  const ev0 = EVENT_BY_ID[m.events[0]];
  const rows = order.map((k, i) => {
    const c = m.comps[k];
    const val = multi ? `${m.table[k].total} pts` : fmtResult(ev0, m.table[k].per[ev0.id].value);
    return `<tr><td class="place ${i < 3 ? 'p' + (i + 1) : ''}">${['🥇', '🥈', '🥉'][i] ?? i + 1}</td><td>${esc(c.name)} ${c.isAI ? '<span class="note">(IA)</span>' : ''}</td><td class="num">${val}</td></tr>`;
  }).join('');
  const lan = m.mode === 'lan';
  setScreen(`<div class="panel" style="position:absolute;right:16px;top:16px;width:380px;max-height:80vh">
    <h2>🏆 Clasificación final</h2><table>${rows}</table>
    <div class="row end" style="margin-top:12px">
      ${lan ? (app.net.isHost ? '<button class="btn gold" data-go="lobby">Volver a la sala</button>' : '<button class="btn red" data-go="leaveroom">Salir de la sala</button><span class="note">o espera al anfitrión…</span>') : '<button class="btn" data-go="again">Revancha</button><button class="btn gold" data-go="menu">Menú</button>'}
    </div></div>`);
  bindGo({
    menu: () => { arena.hidePodium(); app.match = null; app.runner = null; titleScreen(); },
    again: () => { arena.hidePodium(); startMatch({ mode: m.mode, events: m.events, comps: m.comps, attempts: m.attempts }); },
    leaveroom: () => { arena.hidePodium(); app.match = null; app.runner = null; app.net.leaveRoom(); app.lanLobby = null; roomsScreen(); },
    lobby: () => { app.net.send({ t: 'end' }); app.net.relay({ t: 'lobby' }); arena.hidePodium(); app.match = null; app.runner = null; lanLobbyScreen(); },
  });
  app.onKey = null;
}

// ================================================================= HUD
function showHud() { $('#hud').classList.remove('hidden'); }
function hideHud() { $('#hud').classList.add('hidden'); $('#viewlabels').innerHTML = ''; }

function updateHud() {
  const r = app.runner, m = app.match;
  if (!r || !m) return;
  const ev = r.ev;
  $('#hud-event').textContent = ev.name;
  const wr = REC.getWR(ev.id);
  $('#hud-wr').textContent = `${fmtResult(ev, wr.value)} ${wr.name}`;
  let focusK;
  if (r instanceof JumpRunner) {
    if (r.done) return;
    focusK = r.k;
    const a = r.athlete;
    const local = r.ctx.isLocal(r.k);
    const vx = local ? a.vx : 0;
    $('#hud-time').textContent = `${m.comps[r.k].name.slice(0, 10)}`;
    $('#hud-speed').textContent = local ? `${(vx * 3.6).toFixed(1)} km/h` : '';
    const c = m.comps[focusK];
    $('#hud-pb').textContent = c.isAI ? '—' : fmtResult(ev, REC.getPB(ev.id, c.name));
    const hint = c.type === 'human' ? `<kbd>${keyLabel(KEYMAPS[c.pad].left)}</kbd><kbd>${keyLabel(KEYMAPS[c.pad].right)}</kbd> piernas · <kbd>${keyLabel(KEYMAPS[c.pad].lean)}</kbd> batir` : c.type === 'ai' ? 'Turno de la máquina · <kbd>Enter</kbd> para saltar' : 'Turno de otro jugador';
    $('#keyhint').innerHTML = `Intento ${r.cur.n}/${r.attempts} · ${hint}`;
    $('#viewlabels').innerHTML = '';
  } else {
    const views = arena.views;
    focusK = views[0].follow;
    const t = r.state === 'run' ? r.raceT : 0;
    const res0 = r.results[focusK];
    $('#hud-time').textContent = (res0.done && res0.value != null ? res0.value : t).toFixed(2);
    const a = r.athletes[focusK];
    $('#hud-speed').textContent = `${(Math.max(0, a.vx) * 3.6).toFixed(1)} km/h`;
    const c = m.comps[focusK];
    $('#hud-pb').textContent = c.isAI ? '—' : fmtResult(ev, REC.getPB(ev.id, c.name));
    const n = views.length;
    const h = window.innerHeight / n;
    $('#viewlabels').innerHTML = n > 1 ? views.map((v, i) => {
      const cc = m.comps[v.follow], rr = r.results[v.follow];
      const tt = rr.done ? (rr.value != null ? rr.value.toFixed(2) : 'DNF') : t.toFixed(2);
      return `<div class="vl" style="top:${i * h + (i === 0 ? 56 : 8)}px"><span class="sw" style="background:${cc.look.jersey}"></span>${esc(cc.name)} <span class="t">${tt}</span> <span class="note">${(Math.max(0, r.athletes[v.follow].vx) * 3.6).toFixed(0)} km/h</span></div>`;
    }).join('') : '';
    const humans = m.comps.filter(cc => cc.type === 'human');
    $('#keyhint').innerHTML = humans.slice(0, 4).map(cc => `${esc(cc.name)}: <kbd>${keyLabel(KEYMAPS[cc.pad].left)}</kbd><kbd>${keyLabel(KEYMAPS[cc.pad].right)}</kbd>+<kbd>${keyLabel(KEYMAPS[cc.pad].lean)}</kbd>`).join(' &nbsp; ');
  }
}

// ================================================================= ONLINE (salas)
function lanScreen() {
  if (location.protocol === 'file:') {
    setScreen(`<div class="panel" style="width:660px"><h2>🌐 Multijugador online</h2>
      <p>Para jugar en red hace falta el servidor del juego:</p>
      <ul><li><b>Por internet</b>: despliega el repositorio en Render (ver README) y abrid todos esa URL.</li>
      <li><b>En red local sin internet</b>: en un equipo ejecuta <kbd>npm start</kbd> y abrid en cada equipo la dirección que muestra la consola, por ejemplo <b>http://192.168.1.20:8080</b>.</li></ul>
      <p class="note">Has abierto el juego como archivo local, así que no hay servidor.</p>
      <div class="row end"><button class="btn red" data-go="back">Volver</button></div></div>`);
    bindGo({ back: titleScreen });
    return;
  }
  if (app.net) { roomsScreen(); return; }
  setScreen(`<div class="panel" style="width:520px"><h2>🌐 Multijugador online</h2>
    <p class="note">Elige tu nombre y color. Después podrás unirte a una sala pública o crear la tuya (pública o privada con contraseña).</p>
    <div class="row"><label>Nombre <input type="text" id="lan-name" maxlength="14" value="${esc(settings.lanName)}"></label>
    <label>Color <input type="color" id="lan-color" value="${settings.lanColor}"></label></div>
    <p class="note">Controles: <kbd>${keyLabel(KEYMAPS[0].left)}</kbd> <kbd>${keyLabel(KEYMAPS[0].right)}</kbd> piernas · <kbd>${keyLabel(KEYMAPS[0].lean)}</kbd> inclinarse</p>
    <p id="lan-err" class="err"></p>
    <div class="row end"><button class="btn red" data-go="back">Volver</button><button class="btn gold" data-go="join">Conectar</button></div></div>`);
  bindGo({
    back: titleScreen,
    join: async () => {
      settings.lanName = $('#lan-name').value.trim() || 'Jugador';
      settings.lanColor = $('#lan-color').value; saveSettings();
      $('#lan-err').textContent = 'Conectando…';
      const net = new Net();
      try {
        await net.connect(settings.lanName, makeLook(settings.lanColor, 1));
      } catch (e) { $('#lan-err').textContent = e.message; return; }
      app.net = net;
      wireNet(net);
      roomsScreen();
    },
  });
}

function roomsScreen(err = '', askPassFor = null) {
  app.mode = 'rooms';
  hideHud();
  if (!app.demo) startDemo();
  const net = app.net;
  const list = net.rooms || [];
  setScreen(`<div class="panel" style="width:860px"><h2>🌐 Salas</h2>
    <div class="row" style="justify-content:space-between"><span class="note">Conectado como <b>${esc(settings.lanName)}</b> · ${list.length} sala(s) pública(s)</span>
      <button class="btn small" data-go="refresh">↻ Actualizar</button></div>
    ${list.length ? `<table style="margin-top:8px"><tr><th></th><th>Sala</th><th>Anfitrión</th><th>Jugadores</th><th>Estado</th><th></th></tr>
      ${list.map(r => `<tr><td>${r.locked ? '🔒' : '🌍'}</td><td><b>${esc(r.name)}</b> <span class="note">${r.code}</span></td><td>${esc(r.host)}</td><td>${r.players}/${r.max}</td>
        <td>${r.inGame ? '<span class="note">En partida</span>' : r.players >= r.max ? '<span class="note">Llena</span>' : '<span style="color:#7dff9b">Esperando</span>'}</td>
        <td><button class="btn small gold" data-go="join" data-code="${r.code}" data-locked="${r.locked ? 1 : 0}" ${r.inGame || r.players >= r.max ? 'disabled' : ''}>Entrar</button></td></tr>`).join('')}</table>`
      : '<p>No hay salas públicas ahora mismo. ¡Crea la tuya!</p>'}
    <div id="passbox" class="${askPassFor ? '' : 'hidden'}" style="margin-top:10px;background:rgba(255,210,63,.12);padding:10px;border-radius:10px">
      🔒 Sala privada <b id="pass-code">${esc(askPassFor || '')}</b>: <input type="password" id="join-pass" maxlength="64" placeholder="Contraseña" autocomplete="off">
      <button class="btn small gold" data-go="joinpass">Entrar</button></div>
    <p id="room-err" class="err">${esc(err)}</p>
    <div class="row" style="gap:20px;align-items:flex-start;margin-top:6px">
      <div style="flex:1;min-width:300px"><h3>Crear sala</h3>
        <div class="row"><input type="text" id="new-name" maxlength="24" placeholder="Nombre de la sala" value="${esc(settings.roomName || 'Sala de ' + settings.lanName)}"></div>
        <div class="row" style="margin-top:6px"><input type="password" id="new-pass" maxlength="64" placeholder="Contraseña (vacío = pública)" autocomplete="new-password"></div>
        <label class="row note" style="margin-top:6px"><input type="checkbox" id="new-hidden"> Ocultar de la lista (entrar solo con el código)</label>
        <div class="row" style="margin-top:8px"><button class="btn gold" data-go="create">Crear sala</button></div></div>
      <div style="flex:1;min-width:240px"><h3>Entrar con código</h3>
        <div class="row"><input type="text" id="code" maxlength="8" placeholder="Código (p. ej. K7QX2)" style="text-transform:uppercase;width:150px">
        <button class="btn" data-go="joincode">Entrar</button></div>
        <p class="note">Para partidas privadas entre amigos: crea una sala con contraseña y pásales el código y la contraseña.</p></div>
    </div>
    <div class="row end"><button class="btn red" data-go="back">Desconectar</button></div></div>`);
  if (askPassFor) setTimeout(() => $('#join-pass')?.focus(), 50);
  const pending = { code: askPassFor };
  bindGo({
    refresh: () => net.listRooms(),
    back: () => { net.close(); app.net = null; app.lanLobby = null; titleScreen(); },
    create: () => {
      settings.roomName = $('#new-name').value.trim(); saveSettings();
      net.createRoom(settings.roomName || `Sala de ${settings.lanName}`, $('#new-pass').value, !$('#new-hidden').checked);
    },
    join: (b) => { if (b.dataset.locked === '1') roomsScreen('', b.dataset.code); else net.joinRoom(b.dataset.code, ''); },
    joinpass: () => net.joinRoom(pending.code, $('#join-pass').value),
    joincode: () => { const c = $('#code').value.trim().toUpperCase(); if (c) { pending.code = c; net.joinRoom(c, ''); } },
  });
  $('#join-pass')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') net.joinRoom(pending.code, $('#join-pass').value); });
}

function lanLobbyScreen() {
  app.mode = 'lobby';
  hideHud();
  if (!app.demo) startDemo();
  const L = app.lanLobby || { players: [], config: null };
  const net = app.net;
  const host = net.isHost;
  const cfg = L.config || { events: settings.events.slice(), ai: 2, difficulty: settings.difficulty, attempts: settings.attempts };
  if (host && !L.config) net.send({ t: 'config', config: cfg });
  const sel = cfg.events.slice();
  const R = L.room || net.room || {};
  setScreen(`<div class="panel" style="width:900px"><h2>${R.locked ? '🔒' : '🌍'} ${esc(R.name || 'Sala')} <span class="note" style="font-size:16px">código <b style="color:#fff;letter-spacing:2px">${esc(R.code || '')}</b> · ${L.players.length}/8 jugadores</span></h2>
    ${R.locked ? '<p class="note">Sala privada: para invitar a tus amigos, pásales el código y la contraseña.</p>' : ''}
    <div class="players">${L.players.map(p => `<div class="player"><span style="display:inline-block;width:16px;height:16px;border-radius:4px;background:${p.look?.jersey}"></span> <b>${esc(p.name)}</b> ${p.id === net.hostId ? '<span class="badge wr">ANFITRIÓN</span>' : ''} ${p.id === net.id ? '<span class="note">(tú)</span>' : ''}</div>`).join('')}</div>
    <h3>Configuración ${host ? '' : '<span class="note">(la elige el anfitrión)</span>'}</h3>
    <div class="row">
      <label>Rivales IA <select id="l-ai" ${host ? '' : 'disabled'}>${Array.from({ length: Math.max(1, 9 - L.players.length) }, (_, i) => `<option ${i === cfg.ai ? 'selected' : ''}>${i}</option>`).join('')}</select></label>
      <label>Dificultad <select id="l-d" ${host ? '' : 'disabled'}>${Object.entries(DIFFICULTY).map(([k, v]) => `<option value="${k}" ${k === cfg.difficulty ? 'selected' : ''}>${v.name}</option>`).join('')}</select></label>
      <label>Intentos <select id="l-att" ${host ? '' : 'disabled'}>${[1, 2, 3].map(i => `<option ${i === cfg.attempts ? 'selected' : ''}>${i}</option>`).join('')}</select></label>
    </div>
    ${host ? eventPresets() : ''}${eventCards(sel, !host)}
    <div class="row end" style="margin-top:14px"><button class="btn red" data-go="leave">Salir</button>
    ${host ? '<button class="btn gold" data-go="start">¡Empezar!</button>' : '<span class="note">Esperando a que el anfitrión empiece…</span>'}</div></div>`);
  const push = () => {
    if (!host) return;
    const c = { events: sel.slice(), ai: +$('#l-ai').value, difficulty: $('#l-d').value, attempts: +$('#l-att').value };
    net.send({ t: 'config', config: c });
  };
  if (host) { bindEvents(sel, push); screenEl.querySelectorAll('select').forEach(s => s.addEventListener('change', push)); }
  bindGo({
    leave: () => { net.leaveRoom(); app.lanLobby = null; roomsScreen(); },
    start: () => {
      push();
      const c = { events: sel.slice(), ai: +$('#l-ai').value, difficulty: $('#l-d').value, attempts: +$('#l-att').value };
      if (!c.events.length) return;
      const names = AI_NAMES.slice().sort(() => Math.random() - 0.5);
      const used = new Set(L.players.map(p => p.look?.jersey));
      const free = COLORS.filter(x => !used.has(x));
      const ais = Array.from({ length: Math.min(c.ai, 8 - L.players.length) }, (_, i) => ({ name: names[i], look: makeLook(free[i % free.length], L.players.length + i + 1) }));
      net.send({ t: 'start', cfg: { ...c, players: L.players, ais, hostId: net.id } });
    },
  });
}

function wireNet(net) {
  net.on('lobby', (m) => { app.lanLobby = m; if (app.mode === 'lobby') lanLobbyScreen(); });
  net.on('rooms', () => { if (app.mode === 'rooms' && !$('#passbox:not(.hidden)') && document.activeElement?.tagName !== 'INPUT') roomsScreen(); });
  net.on('joined', () => { app.lanLobby = null; app.mode = 'lobby'; lanLobbyScreen(); });
  net.on('roomError', (m) => { if (app.mode === 'rooms') roomsScreen(m.msg, m.needPass ? m.code : null); });
  net.on('close', () => { if (app.net === net) { app.net = null; app.match = null; app.runner = null; banner('Conexión perdida con el servidor', 'warn', 3); titleScreen(); } });
  net.on('left', (m) => {
    if (!app.match) return;
    app.match.comps.forEach(cc => { if (cc.owner === m.id) cc.gone = true; });
    const c = app.match.comps.find(cc => cc.owner === m.id && !cc.isAI);
    if (c) banner(`${c.name} se ha desconectado`, 'warn', 2.5);
  });
  net.on('start', (m) => {
    const cfg = m.cfg;
    const comps = cfg.players.map((p, i) => ({ name: p.name, look: { ...(p.look || makeLook(COLORS[i], i + 1)), number: i + 1 }, isAI: false, owner: p.id, type: p.id === net.id ? 'human' : 'remote', pad: 0 }));
    cfg.ais.forEach(a => comps.push({ name: a.name, look: a.look, isAI: true, owner: cfg.hostId, type: net.id === cfg.hostId ? 'ai' : 'remote', level: cfg.difficulty }));
    initAudio();
    app.demo = null;
    comps.forEach((c, k) => { c.k = k; });
    app.match = { mode: 'lan', events: cfg.events, comps, attempts: cfg.attempts, idx: -1, seed: m.seed, table: comps.map(() => ({ total: 0, per: {} })) };
    nextEvent();
  });
  net.on('r:begin', (m) => { if (app.match && app.mode === 'intro' && m.idx === app.match.idx) beginEvent(); });
  net.on('r:st', (m) => { const r = app.runner; if (r && app.match && m.idx === app.match.idx && r instanceof RaceRunner) r.applyRemote(m.k, m); });
  net.on('r:jst', (m) => { const r = app.runner; if (r && app.match && m.idx === app.match.idx && r instanceof JumpRunner && m.k === r.k) r.applyRemote(m); });
  net.on('r:jres', (m) => { const r = app.runner; if (r && app.match && m.idx === app.match.idx && r instanceof JumpRunner) r.applyRemote({ k: m.k, n: m.n, res: { value: m.value, reason: m.reason } }); });
  net.on('r:results', (m) => {
    const r = app.runner;
    if (!r || !app.match || m.idx !== app.match.idx || !(r instanceof RaceRunner)) return;
    m.values.forEach((v, k) => { r.results[k] = { value: v.value, dnf: v.dnf, done: true }; });
    r.done = true;
  });
  net.on('r:next', (m) => { if (app.match && m.idx === app.match.idx && (app.mode === 'results' || app.mode === 'wait')) nextEvent(); });
  net.on('r:wr', (m) => {
    REC.applyRemoteWR(m.info.evId, { value: m.info.value, name: m.info.name, date: new Date().toISOString(), mode: 'lan' });
    const rep = unpackRep(m.rep);
    REC.saveReplay(rep);
    const ev = EVENT_BY_ID[m.info.evId];
    if (ev.type === 'race') app.pendingWR = { info: m.info, rep, clipFrom: m.clipFrom };
    else {
      app.paused = true;
      const n = rep.frames[0].length / 28, t1 = n / rep.fps;
      const clip = { ...rep, frames: rep.frames.map(f => f.slice(Math.max(0, Math.floor((t1 - 3.4) * rep.fps)) * 28)), duration: Math.min(3.4, t1) };
      celebrate(m.info, clip, () => { app.paused = false; });
    }
  });
  net.on('r:lobby', () => { arena.hidePodium(); app.match = null; app.runner = null; lanLobbyScreen(); });
}

function makeLanCtx(m) {
  const net = app.net;
  const base = makeLocalCtx(m.comps, { seed: m.seed + m.idx * 7919 });
  const lastSend = {};
  return {
    ...base,
    isLocal: (k) => m.comps[k].type !== 'remote',
    onLocalState: (k, a, res) => {
      const now = performance.now();
      if (lastSend[k] && now - lastSend[k] < 33 && !(res && res.done && !res.sent)) return;
      lastSend[k] = now;
      const j = []; for (const p of a.joints) j.push(Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000);
      const r = app.runner;
      if (r instanceof RaceRunner) {
        let hd = 0; (a.course.hurdles || []).forEach((h, i) => { if (h.down) hd |= 1 << i; });
        const msg = { t: 'st', idx: m.idx, k, j, hd };
        if (res && res.done) { msg.res = res.value; msg.dnf = res.dnf; res.sent = true; }
        net.relay(msg);
      } else {
        net.relay({ t: 'jst', idx: m.idx, k, n: r.cur.n, j });
      }
    },
  };
}
// las repeticiones viajan con arrays normales
function packRep(rep) { return { ...rep, frames: rep.frames.map(f => Array.from(f, v => Math.round(v * 1000) / 1000)), _courses: undefined }; }
function unpackRep(rep) { return { ...rep, frames: rep.frames.map(f => new Float32Array(f.map(v => v === null ? NaN : v))) }; }

// ================================================================= BUCLE
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  for (const code of consumePresses()) { initAudio(); app.onKey?.(code); }
  try { tick(dt); } catch (e) { console.error(e); }
}

function tick(dt) {
  if (app.mode === 'podium') { arena.renderPodium(dt); return; }
  if (app.mode === 'celebrate' && app.celebration) {
    const c = app.celebration;
    c.t += dt;
    if (c.player) {
      c.player.update(dt);
      if (c.player.t >= c.player.duration) { c.player.t = 0; c.player.playing = true; }
      c.player.applyHurdles(c.player.rep._courses);
      arena.render(dt, c.player.out.map((j, i) => ({ joints: j, visible: c.player.visible[i] })), [c.player.focusX()], { zoom: 1.25 });
    } else arena.render(dt, [], [0]);
    if (c.t > 9) c.end();
    return;
  }
  if (app.mode === 'replay' && app.player) {
    const p = app.player;
    p.update(dt);
    p.applyHurdles(p.rep._courses);
    $('#rb-seek').value = String(Math.round(p.t / Math.max(0.01, p.duration) * 1000));
    if (!p.playing) $('#rb-play').textContent = '▶';
    const ev = EVENT_BY_ID[p.rep.eventId];
    arena.render(dt, p.out.map((j, i) => ({ joints: j, visible: p.visible[i] })), [p.focusX()], ev.type === 'race' ? { z: [laneZ(p.rep.entries[p.rep.focus ?? 0].lane)] } : { z: [RUNWAY_Z] });
    return;
  }
  if (app.match && app.runner && (app.mode === 'event' || app.mode === 'results' || app.mode === 'intro' || app.mode === 'wait')) {
    const r = app.runner;
    if (app.mode === 'event' && !app.paused) {
      r.update(dt);
      for (const msg of r.msgs.splice(0)) banner(msg.text, msg.kind, msg.dur);
      if (r.done) {
        if (app.match.mode === 'lan' && r instanceof RaceRunner) {
          if (app.net.isHost) {
            app.net.relay({ t: 'results', idx: app.match.idx, values: r.results.map(x => ({ value: x.value, dnf: x.dnf })) });
            endEvent();
          } else if (r._hostResults || r.results.every(x => x.done)) {
            // espera breve por los resultados oficiales del anfitrión
            r._waitT = (r._waitT || 0) + dt;
            if (r._waitT > 0.8) endEvent();
          }
        } else endEvent();
      }
    }
    if (r instanceof JumpRunner) {
      const rk = r.done ? -1 : r.k;
      const poses = app.match.comps.map((c, k) => ({ joints: k === rk ? r.pose() : r.athlete.joints, visible: k === rk }));
      arena.render(dt, poses, [r.done ? 0 : r.focusX()], { z: [RUNWAY_Z], zoom: r.athlete.mode === 'ragdoll' ? 1.25 : 1 });
    } else {
      const ps = r.poses();
      const follows = arena.views.map(v => v.follow);
      arena.render(dt, ps.map(j => ({ joints: j })), follows.map(k => r.focusX(k)), { z: follows.map(k => laneZ(r.lanes[k])) });
    }
    if (app.mode === 'event') updateHud();
    return;
  }
  // menús: carrera de demostración de fondo
  if (app.demo) {
    const r = app.demo.runner;
    r.update(dt);
    if (r.done || r.raceT > 30) { startDemo(); return; }
    const lead = r.athletes.reduce((b, a, k) => (a.x > r.athletes[b].x ? k : b), 0);
    arena.views[0].follow = lead;
    arena.render(dt, r.poses().map(j => ({ joints: j })), [r.focusX(lead)], { z: [laneZ(3)] });
  } else {
    arena.render(dt, [], [0]);
  }
}

titleScreen();
requestAnimationFrame(frame);
window.__zl = { app, arena, AIController }; // depuración
