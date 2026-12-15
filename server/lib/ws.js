// Minimal RFC6455 WebSocket server (no dependencies). Text frames only.
const crypto = require('crypto');
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD = 64 * 1024;

function attach(httpServer, onConnection) {
  httpServer.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key || (req.headers.upgrade || '').toLowerCase() !== 'websocket') { socket.destroy(); return; }
    const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    socket.setNoDelay(true);
    const ip = (req.headers['x-forwarded-for'] || socket.remoteAddress || '').split(',')[0].trim();
    const conn = makeConn(socket, ip);
    onConnection(conn);
  });
}

function frame(op, payload) {
  const len = payload.length;
  let head;
  if (len < 126) head = Buffer.from([0x80 | op, len]);
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  return Buffer.concat([head, payload]);
}

function makeConn(socket, ip) {
  const handlers = { message: [], close: [] };
  let buf = Buffer.alloc(0), closed = false, fragOp = 0, frags = [];
  const conn = {
    ip, alive: true,
    on(ev, fn) { handlers[ev].push(fn); },
    send(str) { if (!closed && socket.writable) socket.write(frame(1, Buffer.from(str))); },
    close() { if (!closed) { try { socket.write(frame(8, Buffer.alloc(0))); } catch {} socket.end(); } },
    get bufferedAmount() { return socket.writableLength; },
  };
  function fin() { if (closed) return; closed = true; conn.alive = false; handlers.close.forEach(f => f()); }
  socket.on('close', fin); socket.on('error', () => { socket.destroy(); fin(); });
  socket.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      const b0 = buf[0], b1 = buf[1], op = b0 & 15, isFin = !!(b0 & 0x80), masked = !!(b1 & 0x80);
      let len = b1 & 127, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (len > MAX_PAYLOAD || !masked) { socket.destroy(); return; }
      if (buf.length < off + 4 + len) return;
      const mask = buf.subarray(off, off + 4);
      const data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(off + 4 + len);
      if (op === 8) { conn.close(); return; }
      if (op === 9) { socket.write(frame(10, data)); continue; }
      if (op === 10) continue;
      if (op === 1 || op === 2) { fragOp = op; frags = [data]; } else if (op === 0) frags.push(data);
      if (isFin && fragOp) {
        const msg = Buffer.concat(frags).toString('utf8'); fragOp = 0; frags = [];
        handlers.message.forEach(f => f(msg));
      }
    }
  });
  return conn;
}
module.exports = { attach };
