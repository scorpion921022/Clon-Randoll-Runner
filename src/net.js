// Cliente de red (LAN / servidor propio). Usa ws:// o wss:// según la página.
export class Net {
  constructor() { this.handlers = {}; this.id = null; this.hostId = null; this.ws = null; }
  on(t, cb) { (this.handlers[t] ||= []).push(cb); }
  emit(t, m) { (this.handlers[t] || []).forEach(cb => cb(m)); }
  connect(name, look) {
    return new Promise((res, rej) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      let ws;
      try { ws = new WebSocket(`${proto}://${location.host}/ws`); } catch (e) { rej(e); return; }
      this.ws = ws;
      const to = setTimeout(() => rej(new Error('Sin respuesta del servidor')), 5000);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', name, look }));
      ws.onmessage = (e) => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === 'welcome') { clearTimeout(to); this.id = m.id; this.hostId = m.hostId; res(m); }
        if (m.t === 'error') { clearTimeout(to); rej(new Error(m.msg)); }
        if (m.hostId !== undefined) this.hostId = m.hostId;
        this.emit(m.t, m);
        if (m.t === 'relay') this.emit('r:' + m.d.t, { ...m.d, from: m.from });
      };
      ws.onclose = () => { clearTimeout(to); this.emit('close', {}); };
      ws.onerror = () => { clearTimeout(to); rej(new Error('No se pudo conectar')); };
    });
  }
  get isHost() { return this.id !== null && this.id === this.hostId; }
  send(obj) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj)); }
  relay(d) { this.send({ t: 'relay', d }); }
  close() { if (this.ws) this.ws.close(); this.ws = null; }
}
