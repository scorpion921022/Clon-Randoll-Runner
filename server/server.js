#!/usr/bin/env node
// Servidor LAN de Zancada Loca: sirve los archivos del juego y hace de relé WebSocket.
// Sin dependencias externas: funciona sin internet. Uso:  node server/server.js [puerto]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2] || process.env.PORT || 8080);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const ALLOWED = ['index.html', 'style.css', 'dist', 'favicon.svg', 'manifest.webmanifest', 'sw.js'];

const server = http.createServer((req, res) => {
  let url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/') url = '/index.html';
  const rel = path.normalize(url).replace(/^([/\\])+/, '');
  if (!ALLOWED.some(a => rel === a || rel.startsWith(a + path.sep) || rel.startsWith(a + '/'))) { res.writeHead(404); res.end('No encontrado'); return; }
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('No encontrado'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ------------------------------------------------------------------ WebSocket mínimo (RFC 6455)
const clients = new Map(); // id -> {sock, name, look}
let nextId = 1;
let hostId = null;
let config = null;
let inGame = false;

server.on('upgrade', (req, sock) => {
  if (req.headers.upgrade?.toLowerCase() !== 'websocket') { sock.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
  sock.setNoDelay(true);
  const id = nextId++;
  const c = { id, sock, name: null, look: null, buf: Buffer.alloc(0), frag: [] };
  clients.set(id, c);
  sock.on('data', (d) => { c.buf = Buffer.concat([c.buf, d]); parseFrames(c); });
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
    if (len > 4 * 1024 * 1024) { c.sock.destroy(); return; }
    const mlen = masked ? 4 : 0;
    if (b.length < off + mlen + len) return;
    let payload = b.subarray(off + mlen, off + mlen + len);
    if (masked) { const m = b.subarray(off, off + 4); payload = Buffer.from(payload); for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3]; }
    c.buf = b.subarray(off + mlen + len);
    if (op === 8) { c.sock.end(); return; }
    if (op === 9) { sendRaw(c, payload, 10); continue; }
    if (op === 0 || op === 1) {
      c.frag.push(payload);
      if (fin) { const msg = Buffer.concat(c.frag).toString('utf8'); c.frag = []; onMessage(c, msg); }
    }
  }
}
function sendRaw(c, data, op = 1) {
  const p = Buffer.isBuffer(data) ? data : Buffer.from(data);
  let h;
  if (p.length < 126) { h = Buffer.from([0x80 | op, p.length]); }
  else if (p.length < 65536) { h = Buffer.alloc(4); h[0] = 0x80 | op; h[1] = 126; h.writeUInt16BE(p.length, 2); }
  else { h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(p.length), 2); }
  try { c.sock.write(Buffer.concat([h, p])); } catch { /* cerrado */ }
}
const send = (c, obj) => sendRaw(c, JSON.stringify(obj));
function broadcast(obj, except = null) { const s = JSON.stringify(obj); for (const c of clients.values()) if (c.name && c !== except) sendRaw(c, s); }

function lobby() {
  const players = [...clients.values()].filter(c => c.name).map(c => ({ id: c.id, name: c.name, look: c.look }));
  broadcast({ t: 'lobby', players, hostId, config, inGame });
}

function onMessage(c, raw) {
  let m; try { m = JSON.parse(raw); } catch { return; }
  switch (m.t) {
    case 'hello': {
      if (inGame) { send(c, { t: 'error', msg: 'La partida ya ha empezado. Espera a que termine.' }); return; }
      if ([...clients.values()].filter(x => x.name).length >= 8) { send(c, { t: 'error', msg: 'Sala llena (máx. 8).' }); return; }
      c.name = String(m.name || 'Jugador').slice(0, 14);
      c.look = m.look || null;
      if (!hostId || !clients.get(hostId)?.name) hostId = c.id;
      send(c, { t: 'welcome', id: c.id, hostId });
      lobby();
      console.log(`+ ${c.name} (#${c.id}) se ha unido${c.id === hostId ? ' como anfitrión' : ''}`);
      break;
    }
    case 'config': if (c.id === hostId) { config = m.config; lobby(); } break;
    case 'start':
      if (c.id === hostId) { inGame = true; broadcast({ t: 'start', cfg: m.cfg, seed: Math.floor(Math.random() * 1e9) }); }
      break;
    case 'end': if (c.id === hostId) { inGame = false; lobby(); } break;
    case 'relay': broadcast({ t: 'relay', from: c.id, d: m.d }, c); break;
    case 'ping': send(c, { t: 'pong', ts: m.ts }); break;
  }
}

function drop(c) {
  if (!clients.has(c.id)) return;
  clients.delete(c.id);
  if (c.name) console.log(`- ${c.name} (#${c.id}) se ha ido`);
  if (c.id === hostId) {
    const next = [...clients.values()].find(x => x.name);
    hostId = next ? next.id : null;
    if (!next) { inGame = false; config = null; }
  }
  if (![...clients.values()].some(x => x.name)) { inGame = false; config = null; hostId = null; }
  broadcast({ t: 'left', id: c.id, hostId });
  lobby();
}

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  ZANCADA LOCA — servidor LAN listo (sin internet)\n');
  console.log(`  En este equipo:      http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) if (ni.family === 'IPv4' && !ni.internal) console.log(`  En la red local:     http://${ni.address}:${PORT}`);
  }
  console.log('\n  Abrid esa dirección en el navegador de cada equipo y entrad en "Multijugador LAN".\n');
});
