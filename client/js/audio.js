// Original synthesized audio (WebAudio) - no external assets. Procedural music + SFX.
let ctx = null, master, musicG, sfxG, noiseBuf, timer = null, mood = 'day', step = 0;
export const vol = { music: 0.5, sfx: 0.7 };
export function init() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ctx = new AC(); master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
  musicG = ctx.createGain(); sfxG = ctx.createGain(); musicG.connect(master); sfxG.connect(master); setVol();
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  startMusic();
}
export function setVol(m = vol.music, s = vol.sfx) { vol.music = m; vol.sfx = s; if (ctx) { musicG.gain.value = m * 0.35; sfxG.gain.value = s; } }
function tone(f, t, dur, type = 'sine', g = 0.2, dest = sfxG, slide = 0) {
  const o = ctx.createOscillator(), a = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f + slide), t + dur);
  a.gain.setValueAtTime(0.0001, t); a.gain.exponentialRampToValueAtTime(g, t + 0.01); a.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(a); a.connect(dest); o.start(t); o.stop(t + dur + 0.05);
}
function noise(t, dur, g = 0.2, fq = 2000, q = 1) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = fq; f.Q.value = q; const a = ctx.createGain();
  a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f); f.connect(a); a.connect(sfxG); s.start(t); s.stop(t + dur);
}
export function sfx(k) {
  if (!ctx || ctx.state !== 'running') return; const t = ctx.currentTime;
  switch (k) {
    case 'slash': noise(t, 0.15, 0.25, 3000, 0.8); tone(500, t, 0.12, 'sawtooth', 0.05, sfxG, -300); break;
    case 'magic': tone(600, t, 0.3, 'sine', 0.2, sfxG, 700); tone(900, t + 0.05, 0.25, 'triangle', 0.1, sfxG, 500); break;
    case 'hit': noise(t, 0.1, 0.3, 900, 1.2); tone(150, t, 0.1, 'square', 0.12, sfxG, -80); break;
    case 'crit': noise(t, 0.18, 0.4, 1500, 1); tone(300, t, 0.2, 'square', 0.18, sfxG, 400); break;
    case 'hurt': tone(200, t, 0.25, 'sawtooth', 0.2, sfxG, -120); break;
    case 'dodge': noise(t, 0.2, 0.15, 6000, 0.5); break;
    case 'block': tone(900, t, 0.08, 'square', 0.2); noise(t, 0.08, 0.2, 4000, 2); break;
    case 'skill': tone(300, t, 0.5, 'sawtooth', 0.15, sfxG, 900); noise(t, 0.4, 0.2, 1200, 0.7); break;
    case 'ult': tone(80, t, 1.2, 'sawtooth', 0.3, sfxG, 400); noise(t, 1, 0.3, 500, 0.5); tone(660, t + 0.3, 0.8, 'triangle', 0.15); break;
    case 'lvl': [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.1, 0.4, 'triangle', 0.2)); break;
    case 'loot': tone(880, t, 0.1, 'triangle', 0.15); tone(1320, t + 0.08, 0.15, 'triangle', 0.15); break;
    case 'click': tone(700, t, 0.04, 'square', 0.08); break;
    case 'die': tone(220, t, 0.8, 'sawtooth', 0.25, sfxG, -180); break;
    case 'boss': tone(55, t, 1.5, 'sawtooth', 0.35, sfxG, 30); noise(t, 1.2, 0.2, 300, 0.6); break;
    case 'quest': [392, 523, 659].forEach((f, i) => tone(f, t + i * 0.12, 0.3, 'triangle', 0.18)); break;
  }
}
const SCALES = { day: [0, 2, 4, 7, 9], night: [0, 3, 5, 7, 10], battle: [0, 1, 4, 5, 7], village: [0, 2, 4, 7, 9] };
export function setMood(m) { mood = m; }
function startMusic() {
  const base = { day: 261.6, night: 220, battle: 196, village: 293.7 };
  timer = setInterval(() => {
    if (ctx.state !== 'running') return; const t = ctx.currentTime, sc = SCALES[mood], root = base[mood];
    const f = (n) => root * Math.pow(2, (sc[n % sc.length] + 12 * Math.floor(n / sc.length)) / 12);
    const fast = mood === 'battle';
    if (step % 8 === 0) { tone(f(0) / 2, t, 3.2, 'sine', 0.35, musicG); tone(f(2) / 2, t, 3.2, 'triangle', 0.18, musicG); }
    if (fast || step % 2 === 0) { const n = Math.floor(Math.random() * 7); tone(f(n), t, fast ? 0.2 : 0.7, fast ? 'square' : 'triangle', fast ? 0.07 : 0.14, musicG); }
    if (fast && step % 2 === 0) { noise(t, 0.05, 0.05, 6000, 1); }
    step++;
  }, 420);
}
