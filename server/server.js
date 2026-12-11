#!/usr/bin/env node
// Servidor de Zancada Loca: sirve los archivos del juego y gestiona salas de multijugador
// por WebSocket. Sin dependencias externas: funciona en red local sin internet o en Render.
// Uso:  node server/server.js [puerto]      (o variable de entorno PORT)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2] || process.env.PORT || 8080);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon' };
const ALLOWED = ['index.html', 'style.css', 'dist', 'favicon.svg'];

const MAX_PLAYERS = 8;
const MAX_ROOMS = 300;
const MAX_MSG = 512 * 1024;

const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch { res.writeHead(400); res.end(); return; }
  if (url === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok'); return; }
  if (url === '/') url = '/index.html';
  const rel = path.normalize(url).replace(/^([/\\])+/, '');
  if (!ALLOWED.some(a => rel === a || rel.startsWith(a + '/') || rel.startsWith(a + path.sep))) { res.writeHead(404); res.end('No encontrado'); return; }
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('No encontrado'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  });
});

// ------------------------------------------------------------------ estado
const clients = new Map(); // id -> cliente
const rooms = new Map();   // código -> sala
let nextId = 1;

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    let c = '';
    for (let i = 0; i < 5; i++) c += A[crypto.randomInt(A.length)];
    if (!rooms.has(c)) return c;
  }
}
function hashPass(pass, salt) { return crypto.scryptSync(pass, salt, 32); }
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);

function roomInfo(r) {
  return { code: r.code, name: r.name, locked: !!r.hash, players: r.members.size, max: MAX_PLAYERS, inGame: r.inGame, host: clients.get(r.hostId)?.name ?? '' };
}
function roomList() { return [...rooms.values()].filter(r => r.listed).map(roomInfo); }

let listTimer = null;
function pushRoomList() {
  if (listTimer) return;
  listTimer = setTimeout(() => {
    listTimer = null;
    const msg = JSON.stringify({ t: 'rooms', rooms: roomList() });
    for (const c of clients.values()) if (c.name && !c.room) sendRaw(c, msg);
  }, 150);
}

function lobby(r) {
  const players = [...r.members].map(id => clients.get(id)).filter(Boolean).map(c => ({ id: c.id, name: c.name, look: c.look }));
  broadcastRoom(r, { t: 'lobby', room: roomInfo(r), players, hostId: r.hostId, config: r.config, inGame: r.inGame });
}
function broadcastRoom(r, obj, except = null) {
  const s = JSON.stringify(obj);
  for (const id of r.members) { const c = clients.get(id); if (c && c !== except) sendRaw(c, s); }
}

function joinRoom(c, r) {
  leaveRoom(c);
  r.members.add(c.id);
  c.room = r.code;
  if (!r.hostId || !r.members.has(r.hostId)) r.hostId = c.id;
  send(c, { t: 'joined', room: roomInfo(r), id: c.id, hostId: r.hostId });
  lobby(r);
  pushRoomList();
}
function leaveRoom(c) {
  const r = c.room && rooms.get(c.room);
  c.room = null;
  if (!r) return;
  r.members.delete(c.id);
  if (r.members.size === 0) { rooms.delete(r.code); pushRoomList(); return; }
  if (r.hostId === c.id) r.hostId = r.members.values().next().value;
  broadcastRoom(r, { t: 'left', id: c.id, hostId: r.hostId });
  lobby(r);
  pushRoomList();
}

// ------------------------------------------------------------------ WebSocket mínimo (RFC 6455)
server.on('upgrade', (req, sock) => {
  if (req.headers.upgrade?.toLowerCase() !== 'websocket' || !req.headers['sec-websocket-key']) { sock.destroy(); return; }
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
  sock.setNoDelay(true);
  const c = { id: nextId++, sock, name: null, look: null, room: null, buf: Buffer.alloc(0), frag: [], alive: true, fails: [], msgs: 0, msgT: Date.now() };
  clients.set(c.id, c);
  sock.on('data', (d) => {
    c.buf = Buffer.concat([c.buf, d]);
    if (c.buf.length > MAX_MSG * 2) { sock.destroy(); return; }
    parseFrames(c);
  });
  sock.on('close', () => drop(c));
  sock.on('error', () => drop(c));
});

function parseFrames(c) {
  for (;;) {
    const b = c.buf;
    if (b.length < 2) return;
    const fin = (b[0] & 0x80) !== 0, op = b[0] & 0x0f, masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f, off = 2;
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
    if (len > MAX_MSG) { c.sock.destroy(); return; }
    const mlen = masked ? 4 : 0;
    if (b.length < off + mlen + len) return;
    let payload = b.subarray(off + mlen, off + mlen + len);
    if (masked) { const m = b.subarray(off, off + 4); payload = Buffer.from(payload); for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3]; }
    c.buf = b.subarray(off + mlen + len);
    if (op === 8) { c.sock.end(); return; }
    if (op === 9) { sendRaw(c, payload, 10); continue; }
    if (op === 10) { c.alive = true; continue; }
    if (op === 0 || op === 1) {
      c.frag.push(payload);
      if (fin) { const msg = Buffer.concat(c.frag).toString('utf8'); c.frag = []; c.alive = true; onMessage(c, msg); }
    }
  }
}
function sendRaw(c, data, op = 1) {
  const p = Buffer.isBuffer(data) ? data : Buffer.from(data);
  let h;
  if (p.length < 126) h = Buffer.from([0x80 | op, p.length]);
  else if (p.length < 65536) { h = Buffer.alloc(4); h[0] = 0x80 | op; h[1] = 126; h.writeUInt16BE(p.length, 2); }
  else { h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(p.length), 2); }
  try { c.sock.write(Buffer.concat([h, p])); } catch { /* cerrado */ }
}
const send = (c, obj) => sendRaw(c, JSON.stringify(obj));

function onMessage(c, raw) {
  // límite de mensajes por segundo (los estados de juego van a ~30/s por atleta)
  const now = Date.now();
  if (now - c.msgT > 1000) { c.msgT = now; c.msgs = 0; }
  if (++c.msgs > 240) return;
  let m; try { m = JSON.parse(raw); } catch { return; }
  if (!m || typeof m !== 'object') return;
  const r = c.room ? rooms.get(c.room) : null;
  const isHost = r && r.hostId === c.id;
  switch (m.t) {
    case 'hello':
      c.name = clean(m.name, 14) || 'Jugador';
      c.look = m.look && typeof m.look === 'object' ? m.look : null;
      send(c, { t: 'welcome', id: c.id });
      send(c, { t: 'rooms', rooms: roomList() });
      break;
    case 'list':
      send(c, { t: 'rooms', rooms: roomList() });
      break;
    case 'create': {
      if (!c.name) return;
      if (rooms.size >= MAX_ROOMS) { send(c, { t: 'roomError', msg: 'Hay demasiadas salas abiertas. Inténtalo más tarde.' }); return; }
      const pass = String(m.password ?? '');
      if (pass.length > 64) { send(c, { t: 'roomError', msg: 'Contraseña demasiado larga.' }); return; }
      const salt = crypto.randomBytes(16);
      const room = {
        code: newCode(), name: clean(m.name, 24) || `Sala de ${c.name}`,
        hash: pass ? hashPass(pass, salt) : null, salt,
        listed: m.listed !== false, hostId: c.id, config: null, inGame: false, members: new Set(),
      };
      rooms.set(room.code, room);
      joinRoom(c, room);
      console.log(`sala ${room.code} creada por ${c.name}${room.hash ? ' (privada)' : ''}`);
      break;
    }
    case 'join': {
      if (!c.name) return;
      const room = rooms.get(clean(m.code, 8).toUpperCase());
      if (!room) { send(c, { t: 'roomError', msg: 'Esa sala no existe.' }); return; }
      if (room.members.has(c.id)) return;
      if (room.inGame) { send(c, { t: 'roomError', msg: 'La partida de esa sala ya ha empezado.' }); return; }
      if (room.members.size >= MAX_PLAYERS) { send(c, { t: 'roomError', msg: 'Sala llena.' }); return; }
      if (room.hash) {
        c.fails = c.fails.filter(t => now - t < 60000);
        if (c.fails.length >= 5) { send(c, { t: 'roomError', msg: 'Demasiados intentos. Espera un minuto.' }); return; }
        const h = hashPass(String(m.password ?? '').slice(0, 64), room.salt);
        if (!crypto.timingSafeEqual(h, room.hash)) { c.fails.push(now); send(c, { t: 'roomError', msg: 'Contraseña incorrecta.', needPass: true, code: room.code }); return; }
      }
      joinRoom(c, room);
      break;
    }
    case 'leave':
      leaveRoom(c);
      send(c, { t: 'rooms', rooms: roomList() });
      break;
    case 'config': if (isHost) { r.config = m.config; lobby(r); } break;
    case 'start':
      if (isHost && !r.inGame) { r.inGame = true; broadcastRoom(r, { t: 'start', cfg: m.cfg, seed: crypto.randomInt(1e9) }); pushRoomList(); }
      break;
    case 'end': if (isHost) { r.inGame = false; lobby(r); pushRoomList(); } break;
    case 'relay': if (r) broadcastRoom(r, { t: 'relay', from: c.id, d: m.d }, c); break;
    case 'ping': send(c, { t: 'pong', ts: m.ts }); break;
  }
}

function drop(c) {
  if (!clients.has(c.id)) return;
  clients.delete(c.id);
  leaveRoom(c);
  try { c.sock.destroy(); } catch { /* nada */ }
}

// latido: cierra conexiones muertas y mantiene vivas las que pasan por proxies (Render)
setInterval(() => {
  for (const c of clients.values()) {
    if (!c.alive) { drop(c); continue; }
    c.alive = false;
    sendRaw(c, Buffer.alloc(0), 9);
  }
}, 25000);

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  ZANCADA LOCA — servidor listo\n');
  console.log(`  En este equipo:      http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) if (ni.family === 'IPv4' && !ni.internal) console.log(`  En la red local:     http://${ni.address}:${PORT}`);
  }
  console.log('\n  Abrid esa dirección en cada equipo y entrad en "Multijugador online".\n');
});
