// WebSocket client with auto-reconnect (token based).
export class Net {
  constructor() { this.h = {}; this.token = localStorage.getItem('sr_token'); this.ws = null; this.open = false; this.queue = []; this.wasIn = false; }
  url() { const base = window.SERVER_URL || location.origin; return base.replace(/^http/, 'ws'); }
  on(t, fn) { (this.h[t] ||= []).push(fn); }
  emit(t, m) { (this.h[t] || []).forEach(f => f(m)); }
  connect() {
    return new Promise((res, rej) => {
      this.ws = new WebSocket(this.url());
      this.ws.onopen = () => { this.open = true; this.queue.splice(0).forEach(m => this.ws.send(m)); res(); };
      this.ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } this.emit(m.t, m); this.emit('*', m); };
      this.ws.onclose = () => { const was = this.open; this.open = false; this.emit('disconnect', { was }); if (!was) rej(new Error('connect failed')); };
      this.ws.onerror = () => {};
    });
  }
  send(o) { const s = JSON.stringify(o); if (this.open) this.ws.send(s); else this.queue.push(s); }
}
