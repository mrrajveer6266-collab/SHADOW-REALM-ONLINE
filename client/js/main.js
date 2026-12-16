// SHADOW REALM client: boot, auth, character creation, 3D game loop, input, effects, HUD.
import { Net } from './net.js';
import * as audio from './audio.js';
import { makeModels } from './models.js';
import { makeWorld, zoneAt, height, ZNAME } from './world3d.js';
import { makeUI } from './ui.js';

const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;
const st = { me: null, inv: [], coins: 0, quests: {}, daily: [], data: null, env: { time: 0.4, weather: {} }, party: null, guild: null, friends: [], id: 0, px: 0, pz: 0, inst: null, trade: null, npc: null, partyPos: {}, profile: null,
  settings: Object.assign({ music: 0.5, sfx: 0.7, sens: 1, quality: isTouch ? 'low' : 'high', fps: false }, (() => { try { return JSON.parse(localStorage.getItem('sr_settings')) || {}; } catch { return {}; } })()) };
const net = new Net();
let THREE = null, M = null, W = null, renderer, scene, camera, pscene, pcam, ui, preview = null;
const ctxUI = { net, st, audio, applyQuality: () => applyQuality() };
const setLoad = (p, msg) => { $('loadBar').style.width = p + '%'; if (msg) $('loadMsg').textContent = msg; };
const show = (id) => { document.querySelectorAll('.scr').forEach(s => s.classList.toggle('on', s.id === id)); $('menuBg').style.display = (id === 'auth' || id === 'create') ? 'block' : 'none'; };

// ============ boot: load three.js (local vendor copy first, then CDN), then connect
async function loadThree() {
  for (const url of ['../vendor/three.module.js', 'https://unpkg.com/three@0.160.0/build/three.module.js', 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js']) {
    try { const mod = await Promise.race([import(url), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 15000))]); return mod.default && mod.default.WebGLRenderer ? mod.default : mod; } catch (e) { console.warn('three load failed', url); }
  }
  throw new Error('Could not load 3D engine. Check your internet connection.');
}
async function boot() {
  try {
    setLoad(10, 'Loading 3D engine...'); THREE = await loadThree();
    setLoad(45, 'Building the world...'); await new Promise(r => setTimeout(r, 30));
    initGfx(); setLoad(75, 'Connecting to server...'); await net.connect(); wireNet();
    setLoad(100, 'Ready'); await new Promise(r => setTimeout(r, 200));
    if (net.token) { net.send({ t: 'token', token: net.token }); } else show('auth');
    requestAnimationFrame(loop);
  } catch (e) { console.error(e); $('loadMsg').textContent = 'Error: ' + e.message + ' — tap to retry'; document.body.addEventListener('click', () => location.reload(), { once: true }); }
}

// ============ graphics
const QP = { low: { pr: 0.7, shadow: false }, medium: { pr: 0.9, shadow: false }, high: { pr: Math.min(devicePixelRatio || 1, 2), shadow: true } };
function applyQuality() { const q = QP[st.settings.quality] || QP.low; renderer.setPixelRatio(q.pr); renderer.setSize(innerWidth, innerHeight, false); renderer.shadowMap.enabled = q.shadow; if (W) { W.root.traverse && 0; } }
function initGfx() {
  const low = st.settings.quality === 'low';
  renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: !low, powerPreference: 'high-performance' }); renderer.shadowMap.enabled = false;
  scene = new THREE.Scene(); scene.fog = new THREE.Fog(0xb9d3ff, 40, 170); scene.background = new THREE.Color(0x8fb8ff);
  camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 700);
  M = makeModels(THREE); M.quality.outline = !low;
  W = makeWorld(THREE, M, { low, scene }); scene.add(W.root);
  // preview stage (menu / character creation)
  pscene = new THREE.Scene(); pscene.background = new THREE.Color(0x1a1038); pscene.fog = new THREE.Fog(0x1a1038, 8, 30);
  pscene.add(new THREE.HemisphereLight(0xffffff, 0x6a5aa0, 1.1)); const dl = new THREE.DirectionalLight(0xfff0d0, 1.5); dl.position.set(3, 6, 5); pscene.add(dl);
  const rim = new THREE.PointLight(0xb05cff, 2, 12); rim.position.set(-3, 3, -2); pscene.add(rim);
  const plat = M.part(new THREE.CylinderGeometry(1.6, 1.8, 0.3, 24), 0x2a2058, { pos: [0, -0.15, 0] }); pscene.add(plat);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.04, 6, 40), M.glow(0xb05cff)); ring.rotation.x = Math.PI / 2; pscene.add(ring);
  pcam = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 50); pcam.position.set(0, 1.7, 5.2); pcam.lookAt(0, 1.3, 0);
  W.portalsAdded = false; applyQuality();
  addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = pcam.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); pcam.updateProjectionMatrix(); });
  audio.setVol(st.settings.music, st.settings.sfx);
}

// ============ auth + character creation UI

const authErr = (m) => { $('aErr').textContent = m || ''; };

// Login-screen music toggle uses the existing game audio module.
let authMusicEnabled = st.settings.music > 0;
const authMusicButton = $('aMusic');

function updateAuthMusicButton() {
  if (!authMusicButton) return;
  authMusicButton.textContent = authMusicEnabled
    ? '♫ MUSIC: ON'
    : '♫ MUSIC: OFF';
  authMusicButton.setAttribute('aria-pressed', String(authMusicEnabled));
}

if (authMusicButton) {
  updateAuthMusicButton();
  authMusicButton.addEventListener('click', () => {
    audio.init();
    authMusicEnabled = !authMusicEnabled;
    audio.setVol(
      authMusicEnabled ? st.settings.music : 0,
      st.settings.sfx
    );
    updateAuthMusicButton();
  });
}

$('aLogin').onclick = () => { audio.init(); authErr(''); net.send({ t: 'login', name: $('aName').value, pw: $('aPw').value }); };
$('aReg').onclick = () => { audio.init(); authErr(''); net.send({ t: 'register', name: $('aName').value, pw: $('aPw').value }); };
['aName', 'aPw'].forEach(i => $(i).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('aLogin').click(); }));
const draft = { cls: 'blade', look: { gender: 0, hair: 0, face: 0, outfit: 0, skin: 1, hairColor: '#ff3b3b', outfitColor: '#c9283e' } };
const HAIRC = ['#ff3b3b', '#ff7ad9', '#ffd76b', '#4fd06a', '#6c8cff', '#b05cff', '#e8f0ff', '#22183a'], OUTC = ['#c9283e', '#e08a1a', '#1d6a3a', '#2a8a8a', '#3a56c8', '#8a2ab0', '#2a1a4a', '#e8e8f0'];
let spin = true;
function rebuildPreview() { if (preview) pscene.remove(preview); preview = M.buildHunter(draft.cls, draft.look, 1, 2); pscene.add(preview); }
function buildCreateUI() {
  const L = $('cLeft'), R = $('cRight'); L.replaceChildren(); R.replaceChildren();
  const h3 = (t) => { const e = document.createElement('h3'); e.textContent = t; return e; };
  const chip = (txt, sel, fn) => { const c = document.createElement('div'); c.className = 'chip' + (sel ? ' sel' : ''); c.textContent = txt; c.onclick = () => { audio.sfx('click'); fn(); buildCreateUI(); rebuildPreview(); }; return c; };
  const sw = (col, sel, fn) => { const c = document.createElement('div'); c.className = 'swatch' + (sel ? ' sel' : ''); c.style.background = col; c.onclick = () => { fn(); buildCreateUI(); rebuildPreview(); }; return c; };
  const row = (...k) => { const d = document.createElement('div'); d.className = 'chips'; d.append(...k); return d; };
  L.append(h3('Original Hunters'), row(...M.PRESETS.map(p => chip(p.name, false, () => { draft.cls = p.cls; draft.look = { ...p.look }; }))), h3('Class'),
    row(...Object.entries(st.data ? st.data.classes : { blade: { name: 'Blade Hunter' }, mage: { name: 'Arcane Mage' }, shadow: { name: 'Shadow Rogue' } }).map(([k, v]) => chip(v.name, draft.cls === k, () => { draft.cls = k; }))),
    Object.assign(document.createElement('div'), { style: 'font-size:11px;opacity:.75', textContent: { blade: 'Sword combat. Tanky, strong melee, Heaven Cleaver ultimate.', mage: 'Magic orbs from range. Frost Nova, Blink, Starfall ultimate.', shadow: 'Fast daggers & shadow arts. Umbral Step, Void Slash, Sovereign\'s Domain.' }[draft.cls] }));
  R.append(h3('Body'), row(chip('Male', draft.look.gender === 0, () => draft.look.gender = 0), chip('Female', draft.look.gender === 1, () => draft.look.gender = 1)),
    h3('Hairstyle'), row(...M.HAIR_NAMES.map((n, i) => chip(n, draft.look.hair === i, () => draft.look.hair = i))), h3('Hair colour'), row(...HAIRC.map(c => sw(c, draft.look.hairColor === c, () => draft.look.hairColor = c))),
    h3('Face'), row(...M.FACE_NAMES.map((n, i) => chip(n, draft.look.face === i, () => draft.look.face = i))), h3('Skin'), row(...M.SKIN.map((c, i) => sw(c, draft.look.skin === i, () => draft.look.skin = i))),
    h3('Outfit'), row(...M.OUTFIT_NAMES.map((n, i) => chip(n, draft.look.outfit === i, () => draft.look.outfit = i))), h3('Outfit colour'), row(...OUTC.map(c => sw(c, draft.look.outfitColor === c, () => draft.look.outfitColor = c))));
}
$('cSpin').onclick = () => { spin = !spin; };
$('cGo').onclick = () => { audio.init(); net.send({ t: 'create', cls: draft.cls, look: draft.look }); $('cGo').disabled = true; };

// ============ network handlers
let inGame = false;
function wireNet() {
  net.on('disconnect', () => { if (inGame) { $('over').style.display = 'flex'; $('over').firstElementChild.textContent = 'Connection lost'; $('overSub').textContent = 'Reloading...'; setTimeout(() => location.reload(), 2500); } });
  net.on('autherr', (m) => { authErr(m.msg); if (m.expired) { localStorage.removeItem('sr_token'); net.token = null; } show('auth'); });
  net.on('authed', (m) => { net.token = m.token; try { localStorage.setItem('sr_token', m.token); } catch {} if (m.hasChar) { net.send({ t: 'enter' }); show('loading'); setLoad(100, 'Entering the realm...'); } else { show('create'); buildCreateUI(); rebuildPreview(); } });
  net.on('created', () => net.send({ t: 'enter' }));
  net.on('kicked', (m) => { alert(m.msg); location.reload(); });
  net.on('init', onInit);
  net.on('snap', onSnap);
  net.on('me', (m) => { Object.assign(st.me, m); ui && ui.refresh(); });
  net.on('summons', (m) => { st.me.summonTokens = m.tokens; st.me.summons = m.collection; st.me.activeSummon = m.active; if (m.catalog) st.data.summons = m.catalog; if (m.dimensions) st.data.dimensions = m.dimensions; ui && ui.refresh(); if (m.obtained) ui.toast(`Summoned: ${m.obtained.name} (${m.obtained.rarity})`); });
  net.on('inv', (m) => { st.inv = m.inv; st.coins = m.coins; ui.refresh(); });
  net.on('quest', (m) => { const was = st.quests[m.id]; st.quests[m.id] = { state: m.state, prog: m.prog }; if (m.state === 'done' && (!was || was.state !== 'done')) { ui.toast('Quest ready: ' + st.data.quests[m.id].name); audio.sfx('quest'); } ui.refresh(); });
  net.on('daily', (m) => { st.daily = m.daily; ui.refresh(); });
  net.on('chat', (m) => ui.addChat(m));
  net.on('env', (m) => { st.env = m; });
  net.on('friends', (m) => { st.friends = m.list; ui.refresh(); });
  net.on('guild', (m) => { st.guild = m.guild; ui.refresh(); });
  net.on('party', (m) => { st.party = m.party; ui.refresh(); });
  net.on('profile', (m) => { st.profile = m; ui.open('profile', true); });
  net.on('npc', (m) => ui.openNpc(m));
  net.on('invite', (m) => { const acc = { party: 'party_accept', guild: 'guild_accept', trade: 'trade_accept' }[m.kind]; ui.toast(`${m.from} invites you to ${m.kind}${m.guild ? ' <' + m.guild + '>' : ''}`, [{ label: 'Accept', fn: () => net.send({ t: acc }) }], 20000); audio.sfx('quest'); });
  net.on('trade', (m) => { if (m.end) { st.trade = null; ui.close(); if (m.why) ui.toast(m.why); return; } if (!st.trade) st.trade = { offer: [], coins: 0 }; st.trade.view = m; ui.open('trade', true); });
  net.on('loot', (m) => { const b = st.data.items[m.item]; ui.toast(`Loot: ${b.name} (${st.data.rarities[m.r]})`); audio.sfx('loot'); });
  net.on('reward', (m) => { floatAt(st.px, st.pz, `+${m.xp} XP`, '#b9a0ff', 3.4); floatAt(st.px, st.pz, `+${m.coins}c`, '#ffd76b', 2.8); });
  net.on('err', (m) => ui.toast(m.msg));
  net.on('died', () => { $('over').style.display = 'flex'; $('over').firstElementChild.textContent = 'You were defeated'; $('overSub').textContent = 'Respawning...'; audio.sfx('die'); me.dead = true; });
  net.on('respawn', (m) => { $('over').style.display = 'none'; st.px = m.x; st.pz = m.z; me.dead = false; });
  net.on('inst', (m) => { if (m.on) { st.inst = { type: m.type, name: m.name, radius: m.radius }; W.setArena(true, m.type); ui.toast('Entered ' + m.name); clearEntities(); } else { st.inst = null; W.setArena(false); clearEntities(); } st.px = m.x; st.pz = m.z; me.dead = false; $('over').style.display = 'none'; });
  net.on('fx', onFx);
}
function onInit(m) {
  st.id = m.id; st.me = m.me; st.inv = m.inv; st.coins = m.coins; st.quests = m.quests; st.daily = m.daily; st.data = m.data; st.env = m.env; st.px = 0; st.pz = 0;
  ui = makeUI(ctxUI); if (!W.portalsAdded) { W.portalsAdded = true; st.data.gates.forEach(g => W.addPortal(g.x, g.z, 0x6cf0ff)); st.data.npcs.forEach(n => { const g = M.buildNpc(n.name, n.color); g.position.set(n.x, height(n.x, n.z), n.z); g.rotation.y = Math.atan2(-n.x, -n.z); scene.add(g); npcs.push({ g, n, tag: mkTag(n.name, 'npc') }); }); }
  buildSkillBar(); rebuildMe(); inGame = true; show('hud-none'); $('hud').style.display = 'block'; $('controls').style.display = 'block'; $('bInt').style.display = 'none'; if (!isTouch) { $('stick').style.display = 'none'; ['bAtk', 'bDodge', 'bBlock'].forEach(i => $(i).style.display = 'none'); } audio.init(); audio.setVol(st.settings.music, st.settings.sfx);
  ui.toast('Welcome, ' + st.me.name + '! Visit Elder Rin for your first quest.');
}

// ============ entities
const players = new Map(), monsters = new Map(), projs = new Map(), npcs = []; const me = { g: null, dead: false, ry: 0, dodgeUntil: 0, block: false, swingT: 0, moving: false };
const tagLayer = $('tags');
function mkTag(name, kind) { const d = document.createElement('div'); d.className = 'tag ' + (kind || ''); d.innerHTML = '<span></span><i><s></s></i>'; d.firstChild.textContent = name; if (kind === 'npc') d.querySelector('i').style.display = 'none'; tagLayer.append(d); return d; }
function rebuildMe() { if (me.g) scene.remove(me.g); const e = st.me.equip.weapon, b = e ? st.data.items[e.base] : null; me.g = M.buildHunter(st.me.cls, st.me.look, b ? b.tier : 0, e ? (e.r ?? 0) : 0); scene.add(me.g); if (!me.tag) me.tag = mkTag('', 'me'); }
function clearEntities() { for (const e of players.values()) { scene.remove(e.g); e.tag.remove(); } for (const e of monsters.values()) { scene.remove(e.g); e.tag.remove(); } for (const e of projs.values()) scene.remove(e.g); players.clear(); monsters.clear(); projs.clear(); }
const pinfo = new Map(); let lastWeaponKey = '';
function onSnap(s) {
  const mm = s.me; st.srv = mm; st.hp = mm.hp; st.mp = mm.mp; st.st = mm.st; st.cd = mm.cd; st.buf = mm.buf; st.speed = mm.sp;
  const err = Math.hypot(mm.x - st.px, mm.z - st.pz); if (err > 4 || me.dead) { st.px = mm.x; st.pz = mm.z; } else if (err > 0.05) { const k = me.moving ? 0.06 : 0.25; st.px += (mm.x - st.px) * k; st.pz += (mm.z - st.pz) * k; }
  for (const i of s.pi) pinfo.set(i.id, i);
  const seen = new Set();
  for (const a of s.p) { const [id, x, z, r, hp, mhp, fl] = a; seen.add(id); let e = players.get(id); const inf = pinfo.get(id) || { n: '?', c: 'blade', look: {}, lv: 1, wt: 0, wr: 0 };
    if (!e || e.ver !== inf) { if (e) { scene.remove(e.g); } else e = { tag: mkTag('', 'p') }; e.g = M.buildHunter(inf.c, inf.look, inf.wt, inf.wr); e.ver = inf; e.g.position.set(x, 0, z); scene.add(e.g); e.tag.firstChild.textContent = `${inf.g ? '<' + inf.g + '> ' : ''}${inf.n} Lv${inf.lv} [${inf.rk}]`; players.set(id, e); }
    e.tx = x; e.tz = z; e.tr = r; e.hp = hp / mhp; e.fl = fl; e.seen = performance.now(); }
  for (const [id, e] of players) if (!seen.has(id)) { scene.remove(e.g); e.tag.remove(); players.delete(id); }
  const mseen = new Set();
  for (const a of s.m) { const [id, type, x, z, r, hp, mhp, rar, lv, state, boss, size] = a; mseen.add(id); let e = monsters.get(id);
    if (!e) { const def = boss ? st.data.bosses[type] : st.data.monsters[type]; e = { g: M.buildMonster(type, def.color, size, boss, rar), tag: mkTag(`${def.name} Lv${lv}`, 'm ' + (rar === 2 ? 'legend' : rar === 1 ? 'rare' : '')), boss, def, type }; if (rar) e.tag.firstChild.textContent = (rar === 2 ? '★LEGENDARY ' : '◆RARE ') + e.tag.firstChild.textContent; e.g.position.set(x, 0, z); scene.add(e.g); monsters.set(id, e); }
    e.tx = x; e.tz = z; e.tr = r; e.hp = hp / mhp; e.mhp = mhp; e.state = state; e.size = size; }
  for (const [id, e] of monsters) if (!mseen.has(id)) { scene.remove(e.g); e.tag.remove(); monsters.delete(id); }
  const jseen = new Set();
  for (const a of s.j) { const [id, x, z, k, mine] = a; jseen.add(id); let e = projs.get(id); if (!e) { const col = !mine ? (k === 'boss' ? 0xff3a5a : 0xff8a2a) : { fire_orb: 0xff7a2a, orb: 0x6cf0ff, slash_wave: 0xffffff, shadow_dart: 0xb05cff }[k] || 0xffffff; e = { g: new THREE.Mesh(new THREE.SphereGeometry(k === 'slash_wave' ? 0.9 : 0.4, 8, 8), M.glow(col)) }; if (k === 'slash_wave') e.g.scale.set(1.8, 0.2, 0.5); scene.add(e.g); projs.set(id, e); if (!mine) audio.sfx('magic'); } e.tx = x; e.tz = z; if (e.x === undefined) { e.x = x; e.z = z; } }
  for (const [id, e] of projs) if (!jseen.has(id)) { scene.remove(e.g); projs.delete(id); }
  const wk = JSON.stringify(st.me.equip.weapon || 0); if (wk !== lastWeaponKey) { lastWeaponKey = wk; rebuildMe(); }
  st.partyPos = {}; if (st.party) for (const [id, e] of players) if (st.party.members.some(m => m.uid === id)) st.partyPos[id] = { x: e.tx, z: e.tz };
}

// ============ effects
const fxs = []; const ptsN = 500; let pts, ppos, pcol, pvel, plife, pi = 0;
function initParticles() { const g = new THREE.BufferGeometry(); ppos = new Float32Array(ptsN * 3); pcol = new Float32Array(ptsN * 3); pvel = new Float32Array(ptsN * 3); plife = new Float32Array(ptsN); g.setAttribute('position', new THREE.BufferAttribute(ppos, 3)); g.setAttribute('color', new THREE.BufferAttribute(pcol, 3)); pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.35, vertexColors: true, transparent: true, depthWrite: false })); pts.frustumCulled = false; scene.add(pts); for (let i = 0; i < ptsN; i++) ppos[i * 3 + 1] = -999; }
function burst(x, y, z, hex, n = 14, sp = 6) { if (!pts) initParticles(); const c = new THREE.Color(hex); n = st.settings.quality === 'low' ? Math.ceil(n / 2) : n; for (let k = 0; k < n; k++) { const i = pi++ % ptsN; ppos[i * 3] = x; ppos[i * 3 + 1] = y; ppos[i * 3 + 2] = z; const a = Math.random() * 6.283, b = Math.random() * 3.1 - 0.4; pvel[i * 3] = Math.cos(a) * sp * Math.random(); pvel[i * 3 + 1] = Math.sin(b) * sp * Math.random() + 2; pvel[i * 3 + 2] = Math.sin(a) * sp * Math.random(); pcol[i * 3] = c.r; pcol[i * 3 + 1] = c.g; pcol[i * 3 + 2] = c.b; plife[i] = 0.6 + Math.random() * 0.5; } }
function ring(x, z, r, hex, life = 0.6, grow = true, op = 0.7) { const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 32), new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.set(x, height(x, z) + 0.12, z); scene.add(m); fxs.push({ t: 0, life, upd(k) { const s = grow ? r * k : r; m.scale.set(Math.max(0.01, s), Math.max(0.01, s), 1); m.material.opacity = op * (1 - (grow ? k : k * k)); }, end() { scene.remove(m); } }); }
function slash(x, z, ry, hex, scale = 1) { const m = new THREE.Mesh(new THREE.TorusGeometry(1.6 * scale, 0.1 * scale, 6, 20, 2.4), new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.9 })); m.position.set(x + Math.sin(ry) * 1.6, height(x, z) + 1.4, z + Math.cos(ry) * 1.6); m.rotation.set(Math.PI / 2, 0, -ry + 1.2); scene.add(m); fxs.push({ t: 0, life: 0.25, upd(k) { m.scale.setScalar(1 + k * 0.5); m.material.opacity = 0.9 * (1 - k); }, end() { scene.remove(m); } }); }
function floatAt(x, z, text, color, y = 2.6) { const p = project(x, height(x, z) + y, z); if (!p.vis) return; const d = document.createElement('div'); d.className = 'dmg'; d.textContent = text; d.style.color = color; d.style.left = p.x + 'px'; d.style.top = p.y + 'px'; tagLayer.append(d); setTimeout(() => d.remove(), 900); }
const v3 = () => new THREE.Vector3(); let _v;
function project(x, y, z) { _v = _v || v3(); _v.set(x, y, z).project(camera); return { x: (_v.x * 0.5 + 0.5) * innerWidth, y: (-_v.y * 0.5 + 0.5) * innerHeight, vis: _v.z < 1 && _v.z > -1 }; }
let shake = 0;
const entOf = (id) => id === st.id ? { g: me.g, x: st.px, z: st.pz } : players.get(id) && { g: players.get(id).g, x: players.get(id).g.position.x, z: players.get(id).g.position.z };
function onFx(f) {
  switch (f.k) {
    case 'atk': { const e = f.id === st.id ? { g: me.g } : players.get(f.id); if (e && e.g) { e.g.userData.swing = 1; e.g.userData.swingKind = f.c % 3; } const col = f.cls === 'mage' ? 0x6cf0ff : f.cls === 'shadow' ? 0xb05cff : 0xffffff; if (f.cls !== 'mage') slash(f.x, f.z, f.ry, col); audio.sfx(f.cls === 'mage' ? 'magic' : 'slash'); break; }
    case 'skill': { const k = st.data.skills[f.s]; const e = f.id === st.id ? { g: me.g } : players.get(f.id); if (e && e.g) { e.g.userData.swing = 1; e.g.userData.swingKind = 0; }
      const col = { blade: 0xffe9a0, mage: 0x6cf0ff, shadow: 0xb05cff }[k.cls]; if (k.type === 'aoe') ring(f.x, f.z, k.radius, col, 0.7), burst(f.x, 1, f.z, col, 30, 9); else if (k.type === 'cone') { slash(f.x, f.z, f.ry, col, 2.5); burst(f.x + Math.sin(f.ry) * 4, 1.2, f.z + Math.cos(f.ry) * 4, col, 24, 8); } else if (k.type === 'dash') { burst(f.x, 1, f.z, col, 20, 5); ring(f.x, f.z, 3, col, 0.4); } else if (k.type === 'buff') ring(f.x, f.z, 3, 0x7dffb0, 0.9, true, 0.9);
      if (k.ult) { shake = 0.8; ring(f.x, f.z, k.radius || 10, col, 1.3, true, 1); burst(f.x, 1, f.z, col, 80, 14); audio.sfx('ult'); floatAt(f.x, f.z, k.name.replace(' (Ultimate)', '').toUpperCase() + '!', '#fff', 4); } else audio.sfx('skill'); break; }
    case 'dmg': { floatAt(f.x, f.z, f.c ? f.v + '!' : f.v, f.c ? '#ff9a2a' : '#ffe14d', 2.6 + (f.c ? 0.3 : 0)); const e = monsters.get(f.on); if (e) { e.flash = 0.15; burst(e.g.position.x, 1.3, e.g.position.z, f.c ? 0xff9a2a : 0xffffaa, f.c ? 12 : 6, 5); } audio.sfx(f.c ? 'crit' : 'hit'); shake = Math.max(shake, f.c ? 0.25 : 0.08); break; }
    case 'pdmg': { floatAt(f.x, f.z, (f.b ? 'BLOCK ' : '') + '-' + f.v, f.on === st.id ? '#ff4d6d' : '#ffb0b0'); if (f.on === st.id) { shake = Math.max(shake, 0.3); audio.sfx(f.b ? 'block' : 'hurt'); $('hud').style.boxShadow = 'inset 0 0 80px #f00a'; setTimeout(() => $('hud').style.boxShadow = '', 150); } burst(f.x, 1.3, f.z, 0xff4d6d, 8, 4); break; }
    case 'txt': floatAt(f.x, f.z, f.s, '#7df', 3); if (f.on === st.id) audio.sfx('dodge'); break;
    case 'die': { burst(f.x, 1, f.z, f.boss ? 0xff3a5a : 0xcccccc, f.boss ? 70 : 18, f.boss ? 12 : 6); if (f.boss) { shake = 1; audio.sfx('boss'); } break; }
    case 'pdie': burst(f.x, 1, f.z, 0xff4d6d, 20, 6); break;
    case 'tele': ring(f.x, f.z, f.r, 0xff3a3a, f.d / 1000, false, 0.5); fxs.push({ t: 0, life: f.d / 1000, upd() {}, end() {} }); { const k = { x: f.x, z: f.z, r: f.r, life: f.d / 1000 }; ring(f.x, f.z, f.r * 1, 0xff6a6a, f.d / 1000, true, 0.45); } break;
    case 'mswing': { const e = monsters.get(f.on); if (e) e.lunge = 0.3; break; }
    case 'mwind': { const e = monsters.get(f.on); if (e) { e.flash = 0.6; } break; }
    case 'lvl': { const e = entOf(f.id); ring(f.x, f.z, 6, 0xffe14d, 1, true, 1); burst(f.x, 1, f.z, 0xffe14d, 50, 8); floatAt(f.x, f.z, 'LEVEL UP!', '#7dffb0', 3.6); if (f.id === st.id) audio.sfx('lvl'); break; }
    case 'buff': { ring(entOf(f.id)?.x ?? st.px, entOf(f.id)?.z ?? st.pz, 2.5, 0x7dffb0, 0.8); break; }
    case 'dodge': { burst(f.x, 0.8, f.z, 0x99ccff, 10, 3); if (f.id === st.id) { me.dodgeUntil = performance.now() + 250; me.dashVx = Math.sin(f.ry) * 28; me.dashVz = Math.cos(f.ry) * 28; audio.sfx('dodge'); } else { const e = players.get(f.id); if (e) e.rollT = 0.3; } break; }
  }
}

// ============ input
const keys = {}; let joy = { x: 0, y: 0 }, camYaw = Math.PI * 0.0, camPitch = 0.55, camDist = 12, lastSend = 0, lastIn = '', facing = 0;
function aimAssist() { let best = null, bd = 16; const px = st.px, pz = st.pz; for (const e of monsters.values()) { const d = Math.hypot(e.g.position.x - px, e.g.position.z - pz); if (d < bd) { bd = d; best = e; } } if (st.inst && st.inst.type === 'pvp') for (const e of players.values()) { const d = Math.hypot(e.g.position.x - px, e.g.position.z - pz); if (d < bd) { bd = d; best = e; } } if (best) facing = Math.atan2(best.g.position.x - px, best.g.position.z - pz); sendIn(true); }
function sendIn(force) { const now = performance.now(); const dir = moveDir(); const key = `${dir.x.toFixed(2)},${dir.z.toFixed(2)},${facing.toFixed(2)}`; if (force || (key !== lastIn && now - lastSend > 55) || now - lastSend > 400) { lastSend = now; lastIn = key; net.send({ t: 'in', dx: dir.x, dz: dir.z, ry: facing, seq: ++st.seq || (st.seq = 1) }); } }
function moveDir() { let ix = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + joy.x, iz = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0) + joy.y; const l = Math.hypot(ix, iz); if (l < 0.12) return { x: 0, z: 0 }; if (l > 1) { ix /= l; iz /= l; } const s = Math.sin(camYaw), c = Math.cos(camYaw); return { x: ix * c + iz * s, z: -ix * s + iz * c }; }
const doAtk = () => { if (!inGame || me.dead || ui.cur) return; aimAssist(); net.send({ t: 'atk' }); };
const doSkill = (i) => { if (!inGame || me.dead || ui.cur) return; aimAssist(); net.send({ t: 'skill', i }); };
const doDodge = () => { if (!inGame || me.dead || ui.cur) return; sendIn(true); net.send({ t: 'dodge' }); };
const setBlock = (on) => { if (me.block !== on) { me.block = on; net.send({ t: 'block', on }); } };
function interact() { if (!inGame || me.dead) return; const t = nearInteract(); if (!t) return; if (t.n) net.send({ t: 'npc', id: t.n.id }); else ui.gateMenu(t.gate); }
function nearInteract() { if (st.inst) return null; for (const n of st.data.npcs) if (Math.hypot(n.x - st.px, n.z - st.pz) < 8) return { n }; for (const g of st.data.gates) if (Math.hypot(g.x - st.px, g.z - st.pz) < 7) return { gate: g }; return null; }
addEventListener('keydown', (e) => {
  if (!inGame || e.target.tagName === 'INPUT') return; audio.init(); keys[e.code] = true;
  if (e.code === 'Space') { e.preventDefault(); doAtk(); } else if (/^Digit[1-5]$/.test(e.code)) doSkill(+e.code[5] - 1); else if (e.code === 'ShiftLeft') doDodge(); else if (e.code === 'KeyQ') setBlock(true); else if (e.code === 'KeyE') interact();
  else if (e.code === 'Enter') { e.preventDefault(); ui.focusChat(); } else if (e.code === 'Escape') ui.close(); else { const p = { KeyI: 'inv', KeyK: 'skills', KeyL: 'quests', KeyM: 'map', KeyO: 'social', KeyP: 'profile' }[e.code]; if (p) ui.open(p); }
});
addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === 'KeyQ') setBlock(false); });
// camera drag + click-to-attack on desktop
let drag = null; const cv = $('gl');
cv.addEventListener('pointerdown', (e) => { audio.init(); drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId, btn: e.button }; if (e.button === 2) setBlock(true); });
addEventListener('pointermove', (e) => { if (!drag || e.pointerId !== drag.id) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy); camYaw -= dx * 0.006 * st.settings.sens; camPitch = Math.max(0.15, Math.min(1.2, camPitch + dy * 0.004 * st.settings.sens)); });
addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.id) { if (drag.btn === 2) setBlock(false); else if (drag.moved < 6 && !isTouch) doAtk(); drag = null; } });
cv.addEventListener('contextmenu', (e) => e.preventDefault()); cv.addEventListener('wheel', (e) => { camDist = Math.max(6, Math.min(22, camDist + e.deltaY * 0.01)); });
// touch controls
(function () { const stick = $('stick'), kn = $('knob'); let act = null; const upd = (t) => { const r = stick.getBoundingClientRect(); let dx = t.clientX - r.left - 60, dy = t.clientY - r.top - 60; const l = Math.hypot(dx, dy); if (l > 50) { dx = dx / l * 50; dy = dy / l * 50; } kn.style.transform = `translate(${dx}px,${dy}px)`; joy = { x: dx / 50, y: dy / 50 }; };
  stick.addEventListener('pointerdown', (e) => { act = e.pointerId; stick.setPointerCapture(e.pointerId); upd(e); e.stopPropagation(); }); stick.addEventListener('pointermove', (e) => { if (e.pointerId === act) upd(e); }); const end = (e) => { if (e.pointerId === act) { act = null; joy = { x: 0, y: 0 }; kn.style.transform = ''; } }; stick.addEventListener('pointerup', end); stick.addEventListener('pointercancel', end);
  const btn = (id, down, up) => { const b = $(id); b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); audio.init(); down(); }); if (up) { b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up); } };
  btn('bAtk', doAtk); btn('bDodge', doDodge); btn('bBlock', () => setBlock(true), () => setBlock(false)); btn('bInt', interact); })();
function buildSkillBar() {
  const box = $('skBtns'); box.replaceChildren(); const list = Object.values(st.data.skills).filter(s => s.cls === st.me.cls);
  list.forEach((s, i) => { const th = i * 20 * Math.PI / 180, R = 120, b = document.createElement('div'); b.className = 'ab sk'; b.dataset.id = s.id; b.style.right = (62 + R * Math.sin(th) - 25) + 'px'; b.style.bottom = (72 + R * Math.cos(th) - 25) + 'px'; b.innerHTML = `<span>${i + 1}<br>${s.name.replace(' (Ultimate)', '★').split(' ')[0]}</span><div class="cd"></div>`; b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); audio.init(); doSkill(i); }); if (!isTouch) { b.style.right = (20 + i * 58) + 'px'; b.style.bottom = '14px'; } box.append(b); });
  if (!isTouch) { $('bInt').style.cssText = 'left:50%;bottom:90px;display:none;width:64px;height:64px;transform:translateX(-50%)'; }
}

// ============ HUD
let hudT = 0, miniT = 0, fpsC = 0, fpsT = 0, fpsV = 60, lowCount = 0;
function updateHud(dt) {
  const me_ = st.me; $('pName').textContent = `${me_.name}  Lv ${me_.lv}  [${me_.rank}]`;
  $('bHp').firstElementChild.style.width = (100 * st.hp / me_.maxhp) + '%'; $('bMp').firstElementChild.style.width = (100 * st.mp / me_.maxmp) + '%'; $('bSt').firstElementChild.style.width = st.st + '%'; $('bXp').firstElementChild.style.width = (100 * me_.xp / me_.xpn) + '%';
  const z = st.inst ? st.inst.name : ZNAME[zoneAt(st.px, st.pz)]; $('zoneTxt').textContent = z; const t = st.env.time, hh = Math.floor(t * 24), mm = Math.floor((t * 24 - hh) * 60); const wz = st.env.weather[zoneAt(st.px, st.pz)] || 'clear';
  $('timeTxt').textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${t > 0.25 && t < 0.75 ? '☀' : '🌙'} ${st.inst ? '' : wz}  · 🪙${st.coins}`;
  const pf = $('partyF'); pf.replaceChildren(); if (st.party) for (const m of st.party.members) if (m.uid !== st.id) { const d = document.createElement('div'); d.textContent = `${m.name} Lv${m.lv}`; const i = document.createElement('i'); i.style.width = (100 * m.hp / m.mhp) + '%'; d.append(i); pf.append(d); }
  let boss = null; for (const e of monsters.values()) if (e.boss && (!boss || e.g.position.distanceTo(me.g.position) < boss.g.position.distanceTo(me.g.position))) boss = e;
  $('bossBar').style.display = boss ? 'block' : 'none'; if (boss) { $('bossName').textContent = boss.def.name; $('bossHp').style.width = (100 * boss.hp) + '%'; }
  const aq = Object.entries(st.quests).find(([id, q]) => q.state === 'active' || q.state === 'done'); $('tracker').textContent = aq ? `${st.data.quests[aq[0]].name}: ${aq[1].prog}/${st.data.quests[aq[0]].n}${aq[1].state === 'done' ? ' ✔ turn in' : ''}` : '';
  document.querySelectorAll('#skBtns .ab').forEach(b => { const id = b.dataset.id, sk = st.data.skills[id], cd = (st.cd && st.cd[id]) || 0; b.firstElementChild.nextElementSibling.style.transform = `scaleY(${Math.min(1, cd / (sk.cd * 1000))})`; b.style.opacity = st.me.skills[id] ? 1 : 0.35; });
  const dd = (st.cd && st.cd.dodge) || 0; $('bDodge').querySelector('.cd').style.transform = `scaleY(${Math.min(1, dd / 700)})`;
  const ni = nearInteract(); $('bInt').style.display = ni && (isTouch || true) ? 'flex' : 'none'; $('bInt').firstElementChild.textContent = ni ? (ni.n ? 'TALK' : 'GATE') : '';
}
function updateTags() { const all = [[me, 'me']]; let n = 0;
  const place = (tag, x, y, z, label, hp, maxd) => { const d = Math.hypot(x - st.px, z - st.pz); const p = project(x, y, z); if (!p.vis || d > maxd) { tag.style.display = 'none'; return; } tag.style.display = 'block'; tag.style.left = p.x + 'px'; tag.style.top = p.y + 'px'; if (hp !== undefined) tag.querySelector('s').style.width = (100 * hp) + '%'; if (label !== undefined) tag.firstChild.textContent = label; };
  place(me.tag, st.px, height(st.px, st.pz) + 3.1, st.pz, `${st.me.name}`, st.hp / st.me.maxhp, 999); me.tag.firstChild.style.color = '#9dffb0';
  for (const e of players.values()) place(e.tag, e.g.position.x, e.g.position.y + 3.1, e.g.position.z, undefined, e.hp, 70);
  for (const e of monsters.values()) place(e.tag, e.g.position.x, e.g.position.y + (e.size || 1) * 2.4 + 0.5, e.g.position.z, undefined, e.hp, e.boss ? 120 : 45);
  for (const n of npcs) place(n.tag, n.g.position.x, n.g.position.y + 4.2, n.g.position.z, undefined, undefined, 50); }

// ============ main loop
let last = performance.now(), tAcc = 0;
function loop(now) {
  requestAnimationFrame(loop); const dt = Math.min(0.1, (now - last) / 1000); last = now; tAcc += dt; fpsC++; fpsT += dt; if (fpsT > 1) { fpsV = fpsC / fpsT; fpsC = 0; fpsT = 0; $('fps').textContent = st.settings.fps ? Math.round(fpsV) + ' fps' : ''; if (inGame && fpsV < 24 && st.settings.quality !== 'low') { if (++lowCount > 3) { st.settings.quality = st.settings.quality === 'high' ? 'medium' : 'low'; applyQuality(); lowCount = 0; if (ui) ui.toast('Performance mode: ' + st.settings.quality); } } else lowCount = 0; }
  if (!inGame) { if (preview) { if (spin) preview.rotation.y += dt * 0.8; M.animateHunter(preview, { t: tAcc, dt, moving: false }); } renderer.render(pscene, pcam); return; }
  // --- own movement prediction
  if (!me.dead && !st.inst?.frozen) { const dir = moveDir(); let sp = (st.speed || 7) * (me.block ? 0.4 : 1) * ((st.buf || []).includes('haste') ? 1.4 : 1); me.moving = Math.hypot(dir.x, dir.z) > 0.05 && !ui.cur;
    if (ui.cur) { dir.x = dir.z = 0; sendIn(); } if (now < me.dodgeUntil) { st.px += me.dashVx * dt; st.pz += me.dashVz * dt; } else if (me.moving) { st.px += dir.x * sp * dt; st.pz += dir.z * sp * dt; facing = Math.atan2(dir.x, dir.z); }
    const R = st.inst ? st.inst.radius : 220, r = Math.hypot(st.px, st.pz); if (r > R) { st.px *= R / r; st.pz *= R / r; } if (!ui.cur) sendIn(); }
  const gy = st.inst ? 0 : height(st.px, st.pz); me.g.position.set(st.px, gy, st.pz); me.g.rotation.y += Math.atan2(Math.sin(facing - me.g.rotation.y), Math.cos(facing - me.g.rotation.y)) * Math.min(1, dt * 14);
  M.animateHunter(me.g, { t: tAcc, dt, moving: me.moving, block: me.block, dodge: now < me.dodgeUntil, dead: me.dead });
  // --- others
  const lerpK = Math.min(1, dt * 12);
  for (const e of players.values()) { const g = e.g; g.position.x += (e.tx - g.position.x) * lerpK; g.position.z += (e.tz - g.position.z) * lerpK; g.position.y = st.inst ? 0 : height(g.position.x, g.position.z); g.rotation.y += Math.atan2(Math.sin(e.tr - g.rotation.y), Math.cos(e.tr - g.rotation.y)) * Math.min(1, dt * 10); const mv = Math.hypot(e.tx - g.position.x, e.tz - g.position.z) > 0.15; e.rollT = Math.max(0, (e.rollT || 0) - dt); M.animateHunter(g, { t: tAcc, dt, moving: mv, block: e.fl & 1, dodge: e.rollT > 0, dead: e.fl & 4 }); }
  for (const e of monsters.values()) { const g = e.g, ox = g.position.x, oz = g.position.z; g.position.x += (e.tx - ox) * lerpK; g.position.z += (e.tz - oz) * lerpK; g.position.y = st.inst ? 0 : height(g.position.x, g.position.z); g.rotation.y += Math.atan2(Math.sin(e.tr - g.rotation.y), Math.cos(e.tr - g.rotation.y)) * Math.min(1, dt * 8); e.flash = Math.max(0, (e.flash || 0) - dt); e.lunge = Math.max(0, (e.lunge || 0) - dt); const mv = Math.hypot(e.tx - ox, e.tz - oz) > 0.02; M.animateMonster(g, { t: tAcc, dt, moving: mv, state: e.lunge > 0 ? 1 : e.state }); const s = 1 + (e.flash || 0) * 0.4; if (e.state !== 2) g.scale.setScalar(s); }
  for (const e of projs.values()) { e.x += (e.tx - e.x) * Math.min(1, dt * 20); e.z += (e.tz - e.z) * Math.min(1, dt * 20); e.g.position.set(e.x, (st.inst ? 0 : height(e.x, e.z)) + 1.3, e.z); if (e.g.scale.x > 1.2) e.g.rotation.y = Math.atan2(e.tx - e.x, e.tz - e.z); }
  for (const n of npcs) { n.g.userData.mark.rotation.y += dt * 2; n.g.userData.mark.position.y = 3.4 + Math.sin(tAcc * 2) * 0.15; M.animateHunter(n.g, { t: tAcc, dt, moving: false }); }
  // --- particles & fx
  if (pts) { for (let i = 0; i < ptsN; i++) { if (plife[i] > 0) { plife[i] -= dt; pvel[i * 3 + 1] -= 12 * dt; ppos[i * 3] += pvel[i * 3] * dt; ppos[i * 3 + 1] += pvel[i * 3 + 1] * dt; ppos[i * 3 + 2] += pvel[i * 3 + 2] * dt; if (plife[i] <= 0) ppos[i * 3 + 1] = -999; } } pts.geometry.attributes.position.needsUpdate = true; pts.geometry.attributes.color.needsUpdate = true; }
  for (let i = fxs.length - 1; i >= 0; i--) { const f = fxs[i]; f.t += dt; const k = Math.min(1, f.t / f.life); f.upd(k); if (f.t >= f.life) { f.end(); fxs.splice(i, 1); } }
  // --- camera
  shake = Math.max(0, shake - dt * 2.5); const cy = camYaw, cp = camPitch, tx = st.px, tz = st.pz, ty = gy + 1.8;
  const cx = tx + Math.sin(cy) * Math.cos(cp) * camDist, cz = tz + Math.cos(cy) * Math.cos(cp) * camDist, cyy = ty + Math.sin(cp) * camDist; camera.position.set(cx + (Math.random() - .5) * shake, cyy + (Math.random() - .5) * shake, cz + (Math.random() - .5) * shake); camera.lookAt(tx, ty, tz);
  const env = W.updateEnv(st.env, zoneAt(st.px, st.pz), camera.position, dt, !!st.inst, now); W.animate(tAcc);
  hudT += dt; if (hudT > 0.1) { hudT = 0; updateHud(dt); audio.setMood(monsters.size && [...monsters.values()].some(e => e.state || e.boss) && ([...monsters.values()].some(e => Math.hypot(e.g.position.x - st.px, e.g.position.z - st.pz) < 14)) ? 'battle' : st.inst ? 'night' : zoneAt(st.px, st.pz) === 'village' ? 'village' : env.night > 0.6 ? 'night' : 'day'); }
  miniT += dt; if (miniT > 0.25) { miniT = 0; ui.drawMap($('mini'), true); if (ui.cur === 'map') { const c = $('mapC'); if (c) ui.drawMap(c); } }
  updateTags(); renderer.render(scene, camera);
}
boot();
