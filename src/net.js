// Cliente de red: conexión al servidor y salas (públicas o privadas con contraseña).
// En Render la conexión va por wss:// (cifrada con TLS); en red local por ws://.
export class Net {
  constructor() { this.handlers = {}; this.id = null; this.hostId = null; this.room = null; this.rooms = []; this.ws = null; }
  on(t, cb) { (this.handlers[t] ||= []).push(cb); }
  emit(t, m) { (this.handlers[t] || []).forEach(cb => cb(m)); }
  connect(name, look) {
    return new Promise((res, rej) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      let ws;
      try { ws = new WebSocket(`${proto}://${location.host}/ws`); } catch (e) { rej(e); return; }
      this.ws = ws;
      const to = setTimeout(() => rej(new Error('Sin respuesta del servidor')), 8000);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', name, look }));
      ws.onmessage = (e) => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === 'welcome') { clearTimeout(to); this.id = m.id; res(m); }
        if (m.t === 'rooms') this.rooms = m.rooms;
        if (m.t === 'joined') { this.room = m.room; this.hostId = m.hostId; }
        if (m.t === 'lobby') this.room = m.room;
        if (m.hostId !== undefined) this.hostId = m.hostId;
        this.emit(m.t, m);
        if (m.t === 'relay') this.emit('r:' + m.d.t, { ...m.d, from: m.from });
      };
      ws.onclose = () => { clearTimeout(to); this.emit('close', {}); };
      ws.onerror = () => { clearTimeout(to); rej(new Error('No se pudo conectar con el servidor')); };
      // mantener viva la conexión a través de proxies
      this.pinger = setInterval(() => this.send({ t: 'ping', ts: Date.now() }), 20000);
    });
  }
  get isHost() { return this.id !== null && this.id === this.hostId; }
  send(obj) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj)); }
  relay(d) { this.send({ t: 'relay', d }); }
  listRooms() { this.send({ t: 'list' }); }
  createRoom(name, password, listed) { this.send({ t: 'create', name, password, listed }); }
  joinRoom(code, password) { this.send({ t: 'join', code, password }); }
  leaveRoom() { this.room = null; this.hostId = null; this.send({ t: 'leave' }); }
  close() { clearInterval(this.pinger); if (this.ws) { this.ws.onclose = null; this.ws.close(); } this.ws = null; }
}
