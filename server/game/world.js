// Core game simulation: server-authoritative movement, combat, monsters, loot, progression.
const D = require('./data');
const { q } = require('../lib/db');

const TICK_MS = 50, DT = 0.05;
const G = {
  players: new Map(),      // uid -> P (entered world)
  instances: new Map(),    // id -> inst
  eid: 1, tick: 0, send: null,   // send(P,msg) set by index
  social: null,
};
const rnd = Math.random;
const rr = (a, b) => a + rnd() * (b - a);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// ------------------------------------------------------------ instances
function newInst(type, opts = {}) {
  const inst = { id: type === 'world' ? 'world' : type + '_' + (G.eid++), type, monsters: new Map(), projs: new Map(), events: [],
    players: new Set(), radius: type === 'world' ? D.WORLD : (opts.radius || 45), created: Date.now(), ...opts };
  G.instances.set(inst.id, inst);
  return inst;
}
const WORLD_INST = newInst('world');
G.world = WORLD_INST;

function emit(inst, msg, near) {                     // broadcast to instance members (optionally only near a point)
  const s = JSON.stringify(msg);
  for (const uid of inst.players) {
    const p = G.players.get(uid); if (!p) continue;
    if (near && Math.hypot(p.x - near.x, p.z - near.z) > 110) continue;
    p.conn.send(s);
  }
}
const sendTo = (p, msg) => { if (p.conn && p.conn.alive) p.conn.send(JSON.stringify(msg)); };
const sys = (p, text) => sendTo(p, { t: 'chat', ch: 'sys', msg: text });

// ------------------------------------------------------------ player model
const emptySave = (cls, look) => {
  const c = D.CLASSES[cls];
  const firstSkill = Object.values(D.SKILLS).find(s => s.cls === cls && !s.prereq).id;
  const s = {
    cls, look, lv: 1, xp: 0, coins: 100, stats: { ...c.baseStats }, statPts: 0, skillPts: 0,
    skills: { [firstSkill]: 1 }, inv: [], equip: {}, quests: {}, daily: { day: '', list: [] },
    summonTokens: 1, summons: [], activeSummon: null,
    kills: 0, pvpWins: 0, rating: 1000, x: 0, z: 0, nextUid: 1,
  };
  const w = `w_${c.weapon}_0`;
  s.equip.weapon = { uid: s.nextUid++, base: w, plus: 0, r: D.RARITIES.indexOf(D.ITEM_BASES[w].rarity) };
  s.inv.push({ uid: s.nextUid++, base: 'hp_potion', n: 5 }, { uid: s.nextUid++, base: 'mp_potion', n: 3 });
  return s;
};
const itemRarMult = (it) => { const b = D.ITEM_BASES[it.base]; return D.RAR_MULT[it.r ?? D.RARITIES.indexOf(b.rarity)] / D.RAR_MULT[D.RARITIES.indexOf(b.rarity)]; };
const upMult = (it) => 1 + (it.plus || 0) * 0.12;
function itemStat(it, k) { const b = D.ITEM_BASES[it.base]; return Math.round((b[k] || 0) * itemRarMult(it) * upMult(it)); }

function recalc(p) {
  const s = p.save, c = D.CLASSES[s.cls];
  let atk = 0, def = 0, hp = 0;
  for (const it of Object.values(s.equip)) { if (!it) continue; atk += itemStat(it, 'atk'); def += itemStat(it, 'def'); hp += itemStat(it, 'hp'); }
  const st = s.stats, primary = s.cls === 'mage' ? st.int * 3 : s.cls === 'shadow' ? st.agi * 2.4 + st.str : st.str * 3;
  p.atk = Math.round(atk + primary + s.lv * 2);
  p.def = Math.round(def + st.vit * 1.5);
  p.maxhp = Math.round(100 + st.vit * 15 + s.lv * 20 + hp);
  p.maxmp = Math.round(50 + st.int * 6 + s.lv * 3);
  p.maxst = 100;
  p.speed = Math.min(10, 7 + st.agi * 0.03);
  p.crit = Math.min(0.6, 0.05 + st.agi * 0.004);
  p.hp = Math.min(p.hp ?? p.maxhp, p.maxhp); p.mp = Math.min(p.mp ?? p.maxmp, p.maxmp);
  p.atkRange = c.atkRange; p.atkCd = c.atkCd;
}
const wTier = (p) => { const w = p.save.equip.weapon; return w ? D.ITEM_BASES[w.base].tier : 0; };
const wRar = (p) => { const w = p.save.equip.weapon; return w ? (w.r ?? 0) : 0; };

function addP(conn, uid, name, save) {
  const p = {
    conn, uid, name, save, x: save.x || 0, z: save.z || 0, ry: 0, dx: 0, dz: 0, seq: 0, hp: null, mp: null, st: 100,
    block: false, dodgeUntil: 0, dashUntil: 0, dashVx: 0, dashVz: 0, lastAtk: 0, combo: 0, cds: {}, buffs: {}, slowUntil: 0,
    dead: false, deadAt: 0, inst: WORLD_INST, party: null, guildId: null, known: new Set(), lastChat: 0, lastPotion: 0,
    trade: null, saveDirty: false, lastSave: Date.now(), dmgDone: 0, deaths: 0,
  };
  recalc(p); p.hp = p.maxhp; p.mp = p.maxmp;
  if (Math.hypot(p.x, p.z) > D.WORLD) { p.x = 0; p.z = 0; }
  G.players.set(uid, p); WORLD_INST.players.add(uid);
  refreshDaily(p);
  return p;
}
function savePlayer(p) {
  p.save.x = p.inst === WORLD_INST ? p.x : 0; p.save.z = p.inst === WORLD_INST ? p.z : 0;
  q.putSave.run(p.uid, JSON.stringify(p.save), Date.now()); p.lastSave = Date.now();
}
function removeP(p) {
  if (G.social) G.social.onLeave(p);
  leaveInstance(p, true);
  savePlayer(p);
  G.players.delete(p.uid); WORLD_INST.players.delete(p.uid);
  for (const o of G.players.values()) o.known.delete(p.uid);
}

// ------------------------------------------------------------ inventory helpers
const INV_MAX = 48;
function addItem(p, base, n = 1, extra = {}) {
  const b = D.ITEM_BASES[base]; if (!b) return false;
  const s = p.save;
  if (b.stack) {
    const ex = s.inv.find(i => i.base === base && b.stack);
    if (ex) { ex.n += n; return true; }
    if (s.inv.length >= INV_MAX) return false;
    s.inv.push({ uid: s.nextUid++, base, n }); return true;
  }
  if (s.inv.length >= INV_MAX) return false;
  s.inv.push({ uid: s.nextUid++, base, plus: 0, r: extra.r ?? D.RARITIES.indexOf(b.rarity) });
  return true;
}
function removeItem(p, uid, n = 1) {
  const s = p.save, i = s.inv.findIndex(x => x.uid === uid); if (i < 0) return false;
  const it = s.inv[i];
  if (it.n) { if (it.n < n) return false; it.n -= n; if (it.n <= 0) s.inv.splice(i, 1); } else s.inv.splice(i, 1);
  return true;
}
const countBase = (p, base) => (p.save.inv.find(i => i.base === base) || { n: 0 }).n;
const takeBase = (p, base, n) => { const it = p.save.inv.find(i => i.base === base); return it && it.n >= n ? removeItem(p, it.uid, n) : false; };
const sellPrice = (it) => { const b = D.ITEM_BASES[it.base]; if (b.price) return Math.max(1, Math.floor(b.price / 4)); return Math.round((8 + b.reqLv * 3) * D.SELL_MULT[D.RARITIES[it.r ?? 0]] * (1 + (it.plus || 0) * 0.5)); };

function rollGear(p, lv, rarBoost = 0) {
  const tier = clamp(D.gearTierFor(lv) - (rnd() < 0.3 ? 1 : 0), 0, 6);
  const slot = pick(['weapon', 'weapon', 'head', 'body', 'hands', 'feet']);
  let id;
  if (slot === 'weapon') id = `w_${rnd() < 0.75 ? D.CLASSES[p.save.cls].weapon : pick(['sword', 'staff', 'dagger'])}_${tier}`;
  else id = `a_${slot}_${tier}`;
  let r = 0; const x = rnd() - rarBoost * 0.05;
  if (x < 0.005) r = 4; else if (x < 0.05) r = 3; else if (x < 0.22) r = 2; else if (x < 0.55) r = 1;
  return { id, r: clamp(r + (rarBoost >= 3 ? 1 : 0), 0, 4) };
}
function grantGear(p, g) {
  if (addItem(p, g.id, 1, { r: g.r })) { sendTo(p, { t: 'loot', item: g.id, r: g.r }); return true; }
  sys(p, 'Inventory full! Item lost: ' + D.ITEM_BASES[g.id].name); return false;
}

// ------------------------------------------------------------ progression
const today = () => new Date().toISOString().slice(0, 10);
function refreshDaily(p) {
  const d = p.save.daily; if (d.day === today()) return;
  const pool = [...D.DAILY_POOL].sort(() => rnd() - 0.5).slice(0, 3);
  d.day = today(); d.list = pool.map(x => ({ id: x.id, prog: 0, claimed: false }));
}
function dailyProgress(p, kind, n = 1, target) {
  refreshDaily(p);
  for (const e of p.save.daily.list) { const def = D.DAILY_POOL.find(x => x.id === e.id); if (def.kind === kind && !e.claimed) e.prog = Math.min(def.n, e.prog + n); }
  if (kind === 'kill') { for (const e of p.save.daily.list) { const def = D.DAILY_POOL.find(x => x.id === e.id); if (def.kind === 'kill' && !e.claimed) e.prog = Math.min(def.n, e.prog); } }
}
function questProgress(p, kind, target, n = 1) {
  for (const [id, st] of Object.entries(p.save.quests)) {
    const def = D.QUESTS[id]; if (!def || st.state !== 'active' || def.kind !== kind) continue;
    if (def.target !== 'any' && def.target !== target) continue;
    st.prog = Math.min(def.n, st.prog + n); if (st.prog >= def.n) st.state = 'done';
    sendTo(p, { t: 'quest', id, ...st });
  }
}
function giveXp(p, xp) {
  const s = p.save; if (s.lv >= D.MAXLV) return;
  s.xp += Math.round(xp);
  let up = false;
  while (s.lv < D.MAXLV && s.xp >= D.xpNeed(s.lv)) { s.xp -= D.xpNeed(s.lv); s.lv++; s.statPts += 3; s.skillPts += 1; up = true; }
  if (s.lv >= D.MAXLV) s.xp = 0;
  if (up) {
    recalc(p); p.hp = p.maxhp; p.mp = p.maxmp; p.saveDirty = true;
    emit(p.inst, { t: 'fx', k: 'lvl', x: p.x, z: p.z, id: p.uid });
    sendTo(p, { t: 'chat', ch: 'sys', msg: `Level up! You are now level ${s.lv} (Rank ${D.rankOf(s.lv)}).` });
    for (const o of G.players.values()) o.known.delete(p.uid);
  }
}
function giveCoins(p, n) { p.save.coins += n; dailyProgress(p, 'coins', n); }

// ------------------------------------------------------------ damage
function damageMonster(p, m, raw, opts = {}) {
  if (m.dead) return;
  const crit = rnd() < p.crit;
  let dmg = Math.max(1, Math.round(raw * rr(0.9, 1.1) * (crit ? 1.7 : 1)));
  m.hp -= dmg; p.dmgDone += dmg;
  m.dmgBy = m.dmgBy || new Map(); m.dmgBy.set(p.uid, (m.dmgBy.get(p.uid) || 0) + dmg);
  if (!m.target || rnd() < 0.15) m.target = p.uid;
  emit(p.inst, { t: 'fx', k: 'dmg', x: m.x, z: m.z, v: dmg, c: crit ? 1 : 0, on: m.id }, m);
  if (opts.slow) m.slowUntil = Date.now() + 2500;
  if (m.hp <= 0) killMonster(p.inst, m, p);
}
function killMonster(inst, m, killer) {
  m.dead = true; inst.monsters.delete(m.id);
  const def = m.boss ? D.BOSSES[m.type] : D.MONSTERS[m.type];
  const rarMult = [1, 3, 10][m.rar || 0];
  const diff = inst.diffMult || 1;
  emit(inst, { t: 'fx', k: 'die', x: m.x, z: m.z, on: m.id, boss: m.boss ? 1 : 0 }, m);
  // credit: killer + party members nearby (or all contributors for raids/bosses)
  let credit = new Set([killer.uid]);
  if (killer.party) for (const uid of killer.party.members) { const o = G.players.get(uid); if (o && o.inst === inst && !o.dead && dist(o, m) < 70) credit.add(uid); }
  if (m.dmgBy && (m.boss || inst.type === 'raid')) for (const [uid, d] of m.dmgBy) if (d >= m.maxhp * 0.01) credit.add(uid);
  for (const uid of credit) {
    const p = G.players.get(uid); if (!p || p.inst !== inst) continue;
    const lvDiff = p.save.lv - def.lv; let xp = def.xp * rarMult * diff;
    if (lvDiff > 8) xp *= Math.max(0.1, 1 - (lvDiff - 8) * 0.1);
    giveXp(p, xp);
    const coins = Math.round((def.lv * 2 + rr(1, 6)) * rarMult * diff * (m.boss ? 12 : 1));
    giveCoins(p, coins); p.save.kills++; p.saveDirty = true;
    sendTo(p, { t: 'reward', xp: Math.round(xp), coins });
    // loot (personal)
    let gearChance = m.boss ? 1 : [0.07, 0.45, 1][m.rar || 0];
    if (rnd() < gearChance) grantGear(p, rollGear(p, def.lv, m.boss ? 3 : (m.rar || 0) * 2));
    if (m.boss && rnd() < 0.35 * Math.min(2, diff)) { const w = D.CLASSES[p.save.cls].weapon; if (rnd() < 0.25 && p.save.lv >= 40) grantGear(p, { id: 'w_legend_' + w, r: 4 }); }
    if (rnd() < 0.2 * rarMult) { addItem(p, rnd() < 0.15 ? 'upgrade_stone' : (rnd() < 0.5 ? 'hp_potion' : 'mp_potion'), 1); }
    if (rnd() < 0.5) addItem(p, 'monster_core', 1);
    if (m.boss) { questProgress(p, 'boss', m.type); dailyProgress(p, 'boss', 1); } else { questProgress(p, 'kill', m.type); dailyProgress(p, 'kill', 1); }
    sendTo(p, { t: 'inv', inv: p.save.inv, coins: p.save.coins });
    sendTo(p, { t: 'me', ...meInfo(p) });
  }
  if (inst.onKill) inst.onKill(m);
  if (inst === WORLD_INST && !m.boss) setTimeout(() => spawnWorldMonster(m.zone), 9000);
}
function damagePlayer(p, raw, src, opts = {}) {
  if (p.dead || p.inst.frozen) return 0;
  const now = Date.now();
  if (now < p.dodgeUntil) { emit(p.inst, { t: 'fx', k: 'txt', x: p.x, z: p.z, s: 'DODGE', on: p.uid }, p); return 0; }
  let dmg = raw * 150 / (150 + p.def + p.save.lv * 4);
  dmg *= rr(0.92, 1.08);
  if (p.buffs.guard > now) dmg *= 0.5;
  let blocked = false;
  if (p.block && p.st > 0 && !opts.unblockable) {
    blocked = true; dmg *= 0.25; p.st = Math.max(0, p.st - Math.min(40, raw * 0.04 + 8));
    if (p.st <= 0) { p.block = false; sendTo(p, { t: 'fx', k: 'txt', s: 'GUARD BREAK', x: p.x, z: p.z }); }
  }
  dmg = Math.max(1, Math.round(dmg)); p.hp -= dmg;
  emit(p.inst, { t: 'fx', k: 'pdmg', x: p.x, z: p.z, v: dmg, b: blocked ? 1 : 0, on: p.uid }, p);
  if (p.hp <= 0) playerDie(p, src);
  return dmg;
}
function playerDie(p, src) {
  p.hp = 0; p.dead = true; p.deadAt = Date.now(); p.block = false; p.deaths++; p.dx = p.dz = 0;
  emit(p.inst, { t: 'fx', k: 'pdie', x: p.x, z: p.z, on: p.uid }, p);
  sendTo(p, { t: 'died', by: src || '' });
  if (p.inst.onPlayerDeath) p.inst.onPlayerDeath(p, src);
}
function respawn(p) {
  p.dead = false; p.hp = p.maxhp; p.mp = p.maxmp; p.st = 100;
  if (p.inst === WORLD_INST) { p.x = rr(-3, 3); p.z = rr(-3, 3); }
  else { p.x = 0; p.z = 18; }
  sendTo(p, { t: 'respawn', x: p.x, z: p.z });
}

// ------------------------------------------------------------ monsters
function mkMonster(inst, type, x, z, opts = {}) {
  const boss = !!opts.boss, def = boss ? D.BOSSES[type] : D.MONSTERS[type];
  const rar = opts.rar || 0, hpMul = [1, 3, 8][rar] * (opts.hpMul || 1), dmgMul = [1, 1.5, 2.5][rar] * (opts.dmgMul || 1);
  const m = { id: 'm' + (G.eid++), type, boss, rar, zone: def.zone, x, z, sx: x, sz: z, ry: rr(0, 6.28), hp: Math.round(def.hp * hpMul), maxhp: Math.round(def.hp * hpMul),
    dmg: Math.round(def.dmg * dmgMul), speed: def.speed, lv: def.lv, ai: boss ? 'boss' : def.ai, size: def.size * (rar ? 1.25 : 1), target: null,
    atkAt: 0, state: 0, slowUntil: 0, plan: null, nextSpecial: Date.now() + rr(3000, 7000), dead: false, patIdx: 0, summoned: !!opts.summoned };
  inst.monsters.set(m.id, m); return m;
}
const zoneMons = (zid) => Object.values(D.MONSTERS).filter(m => m.zone === zid);
function spawnWorldMonster(zid) {
  const list = zoneMons(zid); if (!list.length) return;
  // weight toward the weaker/earlier monsters of the zone
  const def = list[Math.min(list.length - 1, Math.floor(Math.pow(rnd(), 1.4) * list.length))];
  const pt = D.randomPointInZone(zid, rnd);
  const r = rnd(); const rar = r < 0.006 ? 2 : r < 0.05 ? 1 : 0;
  mkMonster(WORLD_INST, def.id, pt.x, pt.z, { rar });
}
function initWorld() {
  for (const z of ['forest', 'frost', 'ember', 'swamp', 'citadel']) for (let i = 0; i < 18; i++) spawnWorldMonster(z);
}

function nearestTarget(inst, m, range) {
  let best = null, bd = range;
  for (const uid of inst.players) {
    const p = G.players.get(uid); if (!p || p.dead) continue;
    if (inst === WORLD_INST && Math.hypot(p.x, p.z) < 32) continue;   // village is a safe zone
    const d = dist(p, m); if (d < bd) { bd = d; best = p; }
  }
  return best;
}
function aoeHitPlayers(inst, x, z, r, raw, name) {
  for (const uid of inst.players) { const p = G.players.get(uid); if (!p || p.dead) continue; if (Math.hypot(p.x - x, p.z - z) <= r + 0.5) damagePlayer(p, raw, name); }
}
function later(inst, ms, fn) { inst.events.push({ at: Date.now() + ms, fn }); }
function shoot(inst, m, tx, tz, dmg, speed = 16, kind = 'm') {
  const dx = tx - m.x, dz = tz - m.z, d = Math.hypot(dx, dz) || 1;
  const pr = { id: 'j' + (G.eid++), x: m.x, z: m.z, vx: dx / d * speed, vz: dz / d * speed, dmg, life: 2.2, from: 'm', r: 1.1, k: kind };
  inst.projs.set(pr.id, pr); return pr;
}
function monsterAI(inst, m, now) {
  const slow = now < m.slowUntil ? 0.5 : 1;
  if (m.plan) { // winding up a special
    if (now >= m.plan.at) { const pl = m.plan; m.plan = null; m.state = 0; pl.fn(); }
    else if (m.plan.charge && now >= m.plan.chargeAt) {
      m.x += m.plan.vx * DT; m.z += m.plan.vz * DT;
      for (const uid of inst.players) { const p = G.players.get(uid); if (p && !p.dead && dist(p, m) < 1.8 + m.size && !m.plan.hit.has(uid)) { m.plan.hit.add(uid); damagePlayer(p, m.dmg * 1.6, 'monster'); } }
    }
    return;
  }
  const aggro = m.boss ? 60 : 18;
  let tgt = m.target ? G.players.get(m.target) : null;
  if (tgt && (tgt.dead || tgt.inst !== inst || dist(tgt, m) > aggro * 1.6 || (inst === WORLD_INST && Math.hypot(tgt.x, tgt.z) < 32))) tgt = null;
  if (!tgt) tgt = nearestTarget(inst, m, aggro);
  m.target = tgt ? tgt.uid : null;
  const leash = Math.hypot(m.x - m.sx, m.z - m.sz);
  if (!tgt || (!m.boss && leash > 55 && inst === WORLD_INST)) {
    if (leash > 2) { const dx = m.sx - m.x, dz = m.sz - m.z, d = Math.hypot(dx, dz); m.x += dx / d * m.speed * 1.2 * DT; m.z += dz / d * m.speed * 1.2 * DT; m.ry = Math.atan2(dx, dz); m.hp = Math.min(m.maxhp, m.hp + m.maxhp * 0.02 * DT); }
    else if (rnd() < 0.01) m.ry = rr(0, 6.28);
    m.target = leash > 55 ? null : m.target; return;
  }
  const dx = tgt.x - m.x, dz = tgt.z - m.z, d = Math.hypot(dx, dz) || 1; m.ry = Math.atan2(dx, dz);
  const reach = 1.6 + m.size * 0.9;
  const step = (sp) => { m.x += dx / d * sp * slow * DT; m.z += dz / d * sp * slow * DT; };
  const meleeHit = () => { if (now - m.atkAt > 1100) { m.atkAt = now; m.state = 1; emit(inst, { t: 'fx', k: 'mswing', on: m.id }, m); later(inst, 250, () => { if (!m.dead && !tgt.dead && dist(tgt, m) < reach + 1.2) damagePlayer(tgt, m.dmg, D.MONSTERS[m.type]?.name || 'monster'); m.state = 0; }); } };
  const telegraphCircle = (x, z, r, delay, raw) => { emit(inst, { t: 'fx', k: 'tele', x, z, r, d: delay }, { x, z }); later(inst, delay, () => { if (!m.dead || m.boss) aoeHitPlayers(inst, x, z, r, raw, 'monster'); }); };
  const startPlan = (windMs, fn, extra = {}) => { m.state = 2; m.plan = { at: now + windMs, fn, hit: new Set(), ...extra }; };
  switch (m.ai) {
    case 'melee': case 'swarm': if (d > reach) step(m.speed); else meleeHit(); break;
    case 'tank':
      if (d > reach) step(m.speed); else meleeHit();
      if (now > m.nextSpecial && d < 14) { m.nextSpecial = now + 7000; const x = m.x, z = m.z; emit(inst, { t: 'fx', k: 'tele', x, z, r: 6, d: 1000 }, m); startPlan(1000, () => aoeHitPlayers(inst, x, z, 6 + m.size * 0.3, m.dmg * 1.4, 'monster')); }
      break;
    case 'charger':
      if (d > reach) step(m.speed); else meleeHit();
      if (now > m.nextSpecial && d > 5 && d < 18) { m.nextSpecial = now + 6000; const vx = dx / d * 15, vz = dz / d * 15; emit(inst, { t: 'fx', k: 'mwind', on: m.id }, m); startPlan(1700, () => {}, { charge: true, chargeAt: now + 800, vx, vz }); }
      break;
    case 'ranged':
      if (d > 11) step(m.speed); else if (d < 6) { m.x -= dx / d * m.speed * 0.8 * DT; m.z -= dz / d * m.speed * 0.8 * DT; }
      if (now - m.atkAt > 1800 && d < 20) { m.atkAt = now; emit(inst, { t: 'fx', k: 'mswing', on: m.id }, m); shoot(inst, m, tgt.x, tgt.z, m.dmg, 15); }
      break;
    case 'caster':
      if (d > 14) step(m.speed); else if (d < 7) { m.x -= dx / d * m.speed * 0.7 * DT; m.z -= dz / d * m.speed * 0.7 * DT; }
      if (now - m.atkAt > 3000 && d < 20) { m.atkAt = now; telegraphCircle(tgt.x, tgt.z, 3.6, 1200, m.dmg * 1.5); }
      break;
    case 'boss': {
      if (d > reach + 1) step(m.speed); else meleeHit();
      if (now > m.nextSpecial) {
        const def = D.BOSSES[m.type]; const pat = def.patterns[m.patIdx++ % def.patterns.length];
        const enraged = m.hp < m.maxhp * 0.4; m.nextSpecial = now + (enraged ? 3200 : 5000);
        if (pat === 'slam') { const x = m.x, z = m.z, r = 7 + m.size; emit(inst, { t: 'fx', k: 'tele', x, z, r, d: 1300 }, m); startPlan(1300, () => aoeHitPlayers(inst, x, z, r, m.dmg * 1.5, def.name)); }
        else if (pat === 'fan') { const n = enraged ? 11 : 7; startPlan(900, () => { for (let i = 0; i < n; i++) { const a = m.ry + (i - (n - 1) / 2) * 0.28; shoot(inst, m, m.x + Math.sin(a) * 10, m.z + Math.cos(a) * 10, m.dmg * 0.8, 14, 'boss'); } }); emit(inst, { t: 'fx', k: 'mwind', on: m.id }, m); }
        else if (pat === 'charge') { const vx = dx / d * 20, vz = dz / d * 20; emit(inst, { t: 'fx', k: 'mwind', on: m.id }, m); startPlan(1800, () => {}, { charge: true, chargeAt: now + 900, vx, vz }); }
        else if (pat === 'summon') { startPlan(800, () => {
          const zl = zoneMons(inst.zone || D.zoneAt(m.x, m.z).id);
          const pool = zl.length ? zl : zoneMons('forest');
          const armySize = Math.max(1, Math.min(10, def.armySize || (enraged ? 8 : 5)));
          const currentArmy = [...inst.monsters.values()].filter(x => x.summoned && !x.dead).length;
          const available = Math.max(0, Math.min(armySize, armySize + 2 - currentArmy));
          for (let i = 0; i < available; i++) {
            const md = pick(pool);
            const a = (i / Math.max(1, available)) * Math.PI * 2 + rr(-0.2, 0.2);
            const r = rr(5, 10);
            mkMonster(inst, md.id, m.x + Math.cos(a) * r, m.z + Math.sin(a) * r, { summoned: true, hpMul: (inst.diffMult || 1) * 0.55, dmgMul: (inst.diffMult || 1) * 0.55 });
          }
        }); emit(inst, { t: 'fx', k: 'mwind', on: m.id }, m); }
      }
      break;
    }
  }
  const lim = inst.radius; const r = Math.hypot(m.x, m.z); if (r > lim) { m.x *= lim / r; m.z *= lim / r; }
}

function updateProjs(inst) {
  for (const pr of inst.projs.values()) {
    pr.x += pr.vx * DT; pr.z += pr.vz * DT; pr.life -= DT;
    if (pr.life <= 0) { inst.projs.delete(pr.id); continue; }
    if (pr.from === 'm') {
      for (const uid of inst.players) { const p = G.players.get(uid); if (p && !p.dead && Math.hypot(p.x - pr.x, p.z - pr.z) < pr.r + 0.6) { damagePlayer(p, pr.dmg, 'projectile'); inst.projs.delete(pr.id); break; } }
    } else {
      const owner = G.players.get(pr.owner); if (!owner) { inst.projs.delete(pr.id); continue; }
      let hit = false;
      for (const m of inst.monsters.values()) if (Math.hypot(m.x - pr.x, m.z - pr.z) < pr.r + m.size) {
        damageMonster(owner, m, pr.dmg, { slow: pr.slow }); hit = true; if (!pr.pierce) break;
      }
      if (!hit && inst.pvp) for (const uid of inst.players) { const p = G.players.get(uid); if (p && !p.dead && uid !== pr.owner && Math.hypot(p.x - pr.x, p.z - pr.z) < pr.r + 0.6) { pvpDamage(owner, p, pr.dmg); hit = true; break; } }
      if (hit && !pr.pierce) inst.projs.delete(pr.id);
    }
  }
}
function pvpDamage(a, b, raw) { if (!a.inst.pvp || a.inst.frozen) return; a.dmgDone += raw; damagePlayer(b, raw * 0.5, a.name); }

// ------------------------------------------------------------ player actions
const inCone = (p, t, range, arc) => { const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz); if (d > range + (t.size || 0.5)) return false; if (d < 0.8) return true; const a = Math.atan2(dx, dz); let da = Math.abs(((a - p.ry + Math.PI * 3) % (Math.PI * 2)) - Math.PI); return da < arc / 2 || (Math.PI - da) < arc / 2 ? true : false; };
function angDiff(a, b) { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return Math.abs(d); }
function conePlayers(p, targets, range, arc) { return targets.filter(t => { const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz); return d <= range + (t.size || 0.6) && (d < 0.9 || angDiff(Math.atan2(dx, dz), p.ry) < arc / 2); }); }
const pvpTargets = (p) => p.inst.pvp ? [...p.inst.players].filter(u => u !== p.uid).map(u => G.players.get(u)).filter(o => o && !o.dead) : [];

function doAttack(p) {
  const now = Date.now();
  if (p.dead || now - p.lastAtk < p.atkCd * 1000 * (p.buffs.haste > now ? 0.7 : 1)) return;
  if (p.inst.frozen || p.block || now < p.dashUntil) return;
  p.lastAtk = now; p.combo = (now - (p.lastComboAt || 0) < 1500 ? p.combo + 1 : 1); if (p.combo > 3) p.combo = 1; p.lastComboAt = now;
  const mult = p.combo === 3 ? 1.5 : 1;
  emit(p.inst, { t: 'fx', k: 'atk', id: p.uid, c: p.combo, cls: p.save.cls, x: p.x, z: p.z, ry: p.ry }, p);
  if (p.save.cls === 'mage') {
    const pr = { id: 'j' + (G.eid++), x: p.x, z: p.z, vx: Math.sin(p.ry) * 22, vz: Math.cos(p.ry) * 22, dmg: p.atk * mult, life: 0.9, from: 'p', owner: p.uid, r: 0.8, k: 'orb' };
    p.inst.projs.set(pr.id, pr); return;
  }
  const ms = [...p.inst.monsters.values()];
  for (const m of conePlayers(p, ms, p.atkRange, 2.2)) damageMonster(p, m, p.atk * mult);
  for (const o of conePlayers(p, pvpTargets(p), p.atkRange, 2.2)) pvpDamage(p, o, p.atk * mult);
}
function doSkill(p, idx) {
  const now = Date.now();
  if (p.dead || p.inst.frozen) return;
  const list = Object.values(D.SKILLS).filter(s => s.cls === p.save.cls);
  const sk = list[idx]; if (!sk) return;
  const rank = p.save.skills[sk.id]; if (!rank) return sendTo(p, { t: 'err', msg: 'Skill not learned' });
  if ((p.cds[sk.id] || 0) > now) return;
  if (p.mp < sk.mp) return sendTo(p, { t: 'err', msg: 'Not enough mana' });
  p.mp -= sk.mp; p.cds[sk.id] = now + sk.cd * 1000 * (p.buffs.haste > now ? 0.8 : 1);
  const raw = p.atk * (sk.dmg || 0) * (1 + 0.2 * (rank - 1));
  const ms = [...p.inst.monsters.values()], pv = pvpTargets(p);
  emit(p.inst, { t: 'fx', k: 'skill', id: p.uid, s: sk.id, x: p.x, z: p.z, ry: p.ry }, p);
  const hit = (m) => damageMonster(p, m, raw, { slow: sk.slow });
  switch (sk.type) {
    case 'proj': { const pr = { id: 'j' + (G.eid++), x: p.x, z: p.z, vx: Math.sin(p.ry) * 24, vz: Math.cos(p.ry) * 24, dmg: raw, life: sk.range / 24, from: 'p', owner: p.uid, r: 1.2, k: sk.id, pierce: sk.cls === 'blade' }; p.inst.projs.set(pr.id, pr); break; }
    case 'aoe': for (const m of ms) if (dist(p, m) <= sk.radius + m.size) hit(m); for (const o of pv) if (dist(p, o) <= sk.radius) pvpDamage(p, o, raw); break;
    case 'cone': for (const m of conePlayers(p, ms, sk.range, 1.9)) hit(m); for (const o of conePlayers(p, pv, sk.range, 1.9)) pvpDamage(p, o, raw); break;
    case 'dash': {
      const nx = clamp(p.x + Math.sin(p.ry) * sk.range, -p.inst.radius, p.inst.radius), nz = clamp(p.z + Math.cos(p.ry) * sk.range, -p.inst.radius, p.inst.radius);
      const x0 = p.x, z0 = p.z; p.x = nx; p.z = nz;
      if (raw > 0) { for (const m of ms) { const t = ((m.x - x0) * (nx - x0) + (m.z - z0) * (nz - z0)) / (sk.range * sk.range); const px = x0 + (nx - x0) * clamp(t, 0, 1), pz = z0 + (nz - z0) * clamp(t, 0, 1); if (Math.hypot(m.x - px, m.z - pz) < 2.5 + m.size) hit(m); } }
      p.dodgeUntil = Math.max(p.dodgeUntil, now + 250); break; }
    case 'buff': p.buffs[sk.buff] = now + sk.dur * 1000; emit(p.inst, { t: 'fx', k: 'buff', id: p.uid, b: sk.buff }, p); break;
  }
}
function doDodge(p) {
  const now = Date.now();
  if (p.dead || p.inst.frozen || now < p.dashUntil || p.st < 25 || (p.cds.dodge || 0) > now) return;
  p.st -= 25; p.cds.dodge = now + 700; p.dodgeUntil = now + 380; p.dashUntil = now + 220; p.block = false;
  let dx = p.dx, dz = p.dz; const l = Math.hypot(dx, dz);
  if (l < 0.1) { dx = -Math.sin(p.ry); dz = -Math.cos(p.ry); } else { dx /= l; dz /= l; }
  p.dashVx = dx * 28; p.dashVz = dz * 28; p.ry = Math.atan2(dx, dz);
  emit(p.inst, { t: 'fx', k: 'dodge', id: p.uid, x: p.x, z: p.z, ry: p.ry }, p);
}

function updatePlayer(p, now) {
  if (p.dead) { if (p.inst === WORLD_INST && now - p.deadAt > 3500) respawn(p); else if (p.inst.autoRevive && now - p.deadAt > 5000) respawn(p); return; }
  p.mp = Math.min(p.maxmp, p.mp + (2 + p.save.stats.int * 0.08) * DT * 3);
  p.hp = Math.min(p.maxhp, p.hp + p.maxhp * 0.002 * DT * (p.inst === WORLD_INST && Math.hypot(p.x, p.z) < 32 ? 8 : 1));
  if (p.block) p.st = Math.max(0, p.st - 4 * DT); else p.st = Math.min(p.maxst, p.st + 14 * DT);
  if (p.st <= 0) p.block = false;
  if (p.inst.frozen) return;
  let vx = 0, vz = 0;
  if (now < p.dashUntil) { vx = p.dashVx; vz = p.dashVz; }
  else {
    let l = Math.hypot(p.dx, p.dz); if (l > 1) { p.dx /= l; p.dz /= l; l = 1; }
    let sp = p.speed * (p.block ? 0.4 : 1) * (p.buffs.haste > now ? 1.4 : 1) * (p.slowUntil > now ? 0.5 : 1);
    vx = p.dx * sp; vz = p.dz * sp;
  }
  p.x += vx * DT; p.z += vz * DT;
  const R = p.inst.radius, r = Math.hypot(p.x, p.z);
  if (r > R) { p.x *= R / r; p.z *= R / r; }
}

// ------------------------------------------------------------ instances: dungeons / arena / raid
function leaveInstance(p, silent) {
  const inst = p.inst; if (!inst || inst === WORLD_INST) return;
  inst.players.delete(p.uid);
  if (inst.onLeave) inst.onLeave(p);
  p.inst = WORLD_INST; WORLD_INST.players.add(p.uid);
  const gate = inst.fromGate || { x: 0, z: 0 };
  p.x = inst.type === 'raid' || inst.type === 'pvp' ? rr(-3, 3) : gate.x + rr(-3, 3); p.z = inst.type === 'raid' || inst.type === 'pvp' ? rr(-3, 3) + 8 : gate.z + 4;
  if (inst.type === 'raid') { p.x = -18; p.z = 20; }
  p.dead = false; p.hp = Math.max(p.hp, p.maxhp * 0.5); p.buffs = {}; p.known.clear();
  if (!silent) sendTo(p, { t: 'inst', on: false, x: p.x, z: p.z });
  if (inst.players.size === 0 && inst.type !== 'raid') { G.instances.delete(inst.id); }
}
function joinInstance(p, inst, x = 0, z = 22) {
  if (p.inst !== WORLD_INST) leaveInstance(p, true);
  WORLD_INST.players.delete(p.uid); inst.players.add(p.uid); p.inst = inst; p.x = x + rr(-2, 2); p.z = z; p.dead = false; p.hp = p.maxhp; p.mp = p.maxmp; p.st = 100; p.known.clear();
  sendTo(p, { t: 'inst', on: true, type: inst.type, name: inst.name, x: p.x, z: p.z, radius: inst.radius });
}
function createDungeon(members, gate, diff) {
  const g = D.GATES.find(x => x.id === gate), mult = D.DIFFS[diff], n = members.length;
  const boss = D.BOSSES[g.boss];
  const zoneOfGate = D.zoneAt(g.x, g.z).id;
  const inst = newInst('dungeon', { name: `${g.name} [${diff}]`, radius: 42, diffMult: mult, zone: zoneOfGate, fromGate: g, autoRevive: true, wave: 0, maxDeaths: 3, deadline: Date.now() + 15 * 60000, done: false, cleared: false });
  const spawnWave = (w) => {
    const zl = zoneMons(zoneOfGate);
    for (let i = 0; i < 5 + w * 2; i++) { const md = pick(zl); const a = rr(0, 6.28), r = rr(12, 30); mkMonster(inst, md.id, Math.cos(a) * r, Math.sin(a) * r - 5, { hpMul: mult * (1 + 0.4 * (n - 1)), dmgMul: mult * 0.8 }); }
    emit(inst, { t: 'chat', ch: 'sys', msg: `Wave ${w + 1}/3 incoming!` });
  };
  const spawnBoss = () => {
    const m = mkMonster(inst, g.boss, 0, -20, { boss: true, hpMul: mult * (1 + 0.6 * (n - 1)), dmgMul: mult * 0.7 }); m.sx = 0; m.sz = -20;
    emit(inst, { t: 'chat', ch: 'sys', msg: `BOSS: ${boss.name} appears!` }); inst.bossId = m.id;
  };
  spawnWave(0); inst.wave = 1;
  inst.onKill = (m) => {
    if (m.boss) { finishDungeon(inst); return; }
    if (m.summoned) return;
    const alive = [...inst.monsters.values()].filter(x => !x.boss && !x.summoned).length;
    if (alive === 0 && !inst.bossId) { if (inst.wave < 3) { spawnWave(inst.wave++); } else spawnBoss(); }
  };
  inst.onPlayerDeath = (p) => { if (p.deaths >= inst.maxDeaths + 1) { setTimeout(() => { if (p.inst === inst) { leaveInstance(p); } }, 3000); sendTo(p, { t: 'chat', ch: 'sys', msg: 'Out of revives. Leaving gate...' }); p.autoNoRevive = true; } };
  inst.tickFn = (now) => {
    if (!inst.done && now > inst.deadline) { inst.done = true; emit(inst, { t: 'chat', ch: 'sys', msg: 'Time ran out. The gate collapses!' }); for (const uid of [...inst.players]) { const p = G.players.get(uid); if (p) leaveInstance(p); } }
  };
  for (const p of members) { p.deaths = 0; joinInstance(p, inst, 0, 30); }
  return inst;
}
function finishDungeon(inst) {
  inst.done = true; inst.cleared = true;
  const mult = inst.diffMult, g = inst.fromGate;
  for (const uid of inst.players) {
    const p = G.players.get(uid); if (!p) continue;
    const bonusXp = Math.round(D.BOSSES[g.boss].xp * 0.5 * mult), bonusCoins = Math.round(g.baseLv * 40 * mult);
    giveXp(p, bonusXp); giveCoins(p, bonusCoins);
    for (let i = 0; i < 1 + Math.floor(mult); i++) grantGear(p, rollGear(p, g.baseLv + 5, Math.round(mult)));
    addItem(p, 'upgrade_stone', Math.max(1, Math.round(mult)));
    dailyProgress(p, 'dungeon', 1);
    sendTo(p, { t: 'chat', ch: 'sys', msg: `DUNGEON CLEARED! +${bonusXp} XP, +${bonusCoins} coins and loot chest. Leaving in 20s.` });
    sendTo(p, { t: 'inv', inv: p.save.inv, coins: p.save.coins }); sendTo(p, { t: 'me', ...meInfo(p) });
  }
  setTimeout(() => { for (const uid of [...inst.players]) { const p = G.players.get(uid); if (p) leaveInstance(p); } }, 20000);
}
function enterGate(p, gateId, diff, withParty) {
  const g = D.GATES.find(x => x.id === gateId); if (!g || !D.DIFFS[diff]) return sys(p, 'Invalid gate');
  if (p.inst !== WORLD_INST) return sys(p, 'Already in an instance');
  if (Math.hypot(p.x - g.x, p.z - g.z) > 8) return sys(p, 'Too far from the gate');
  if (p.save.lv < g.baseLv - 6) return sys(p, `Requires level ${g.baseLv - 6}`);
  let members = [p];
  if (withParty && p.party) {
    if (p.party.leader !== p.uid) return sys(p, 'Only the party leader can open a gate for the party');
    members = [...p.party.members].map(u => G.players.get(u)).filter(o => o && o.inst === WORLD_INST && !o.dead && Math.hypot(o.x - g.x, o.z - g.z) < 30);
    if (!members.includes(p)) members.push(p);
    if (members.length > 4) members = members.slice(0, 4);
  }
  const inst = createDungeon(members, gateId, diff);
  for (const m of members) sys(m, `Entered ${inst.name} (${members.length} hunter${members.length > 1 ? 's' : ''})`);
}
// PvP arena
const arenaQueue = [];
function arenaJoin(p) { if (p.inst !== WORLD_INST || arenaQueue.includes(p.uid)) return; arenaQueue.push(p.uid); sys(p, 'Queued for the arena...'); }
function arenaLeave(p) { const i = arenaQueue.indexOf(p.uid); if (i >= 0) arenaQueue.splice(i, 1); }
function arenaTick() {
  while (arenaQueue.length >= 2) {
    const a = G.players.get(arenaQueue.shift()), b = G.players.get(arenaQueue.shift());
    if (!a || !b || a.inst !== WORLD_INST || b.inst !== WORLD_INST) { if (a && a.inst === WORLD_INST) arenaQueue.unshift(a.uid); if (b && b.inst === WORLD_INST) arenaQueue.unshift(b.uid); continue; }
    const inst = newInst('pvp', { name: 'Arena', radius: 22, pvp: true, frozen: true, fromGate: { x: -18, z: -6 }, done: false, endAt: Date.now() + 5000 + 120000 });
    joinInstance(a, inst, -10, 0); joinInstance(b, inst, 10, 0); a.ry = Math.PI / 2; b.ry = -Math.PI / 2;
    emit(inst, { t: 'chat', ch: 'sys', msg: `ARENA: ${a.name} vs ${b.name} - fight begins in 5s!` });
    setTimeout(() => { inst.frozen = false; emit(inst, { t: 'chat', ch: 'sys', msg: 'FIGHT!' }); }, 5000);
    inst.onPlayerDeath = (p) => {
      if (inst.done) return; inst.done = true;
      const w = [...inst.players].map(u => G.players.get(u)).find(o => o && o.uid !== p.uid && !o.dead);
      if (w) { w.save.pvpWins++; w.save.rating += 25; p.save.rating = Math.max(0, p.save.rating - 15); giveCoins(w, 300); giveXp(w, 200 + w.save.lv * 20); dailyProgress(w, 'pvp', 1); emit(inst, { t: 'chat', ch: 'sys', msg: `${w.name} wins the duel! (+25 rating)` }); sendTo(w, { t: 'me', ...meInfo(w) }); }
      endArena(inst);
    };
    inst.onLeave = (p) => { if (!inst.done) { inst.done = true; const o = [...inst.players].map(u => G.players.get(u)).find(Boolean); if (o) { o.save.pvpWins++; o.save.rating += 25; giveCoins(o, 300); dailyProgress(o, 'pvp', 1); emit(inst, { t: 'chat', ch: 'sys', msg: `${o.name} wins - opponent left.` }); endArena(inst); } } };
    inst.tickFn = (now) => { if (!inst.done && now > inst.endAt) { inst.done = true; emit(inst, { t: 'chat', ch: 'sys', msg: 'Time up - draw.' }); endArena(inst); } };
  }
}
function endArena(inst) { inst.frozen = true; setTimeout(() => { for (const uid of [...inst.players]) { const p = G.players.get(uid); if (p) { leaveInstance(p); p.hp = p.maxhp; } } G.instances.delete(inst.id); }, 4000); }
// Raid
let RAID = null;
function raidInst() {
  if (RAID) return RAID;
  RAID = newInst('raid', { name: 'World Raid: Kharon', radius: 60, diffMult: 1.5, zone: 'citadel', autoRevive: true, fromGate: { x: -18, z: 20 }, respawnAt: 0 });
  const spawn = () => { const m = mkMonster(RAID, 'raidtitan', 0, -30, { boss: true, hpMul: 0.6 }); m.sx = 0; m.sz = -30; RAID.bossId = m.id; RAID.respawnAt = 0; };
  RAID.spawnBoss = spawn; spawn();
  RAID.onKill = (m) => {
    if (m.boss) { emit(RAID, { t: 'chat', ch: 'sys', msg: 'RAID BOSS DEFEATED! Rewards granted. A new boss will spawn in 2 minutes.' }); RAID.bossId = null; RAID.respawnAt = Date.now() + 120000;
      for (const uid of RAID.players) { const p = G.players.get(uid); if (!p) continue; for (let i = 0; i < 3; i++) grantGear(p, rollGear(p, 90, 4)); addItem(p, 'upgrade_stone', 5); giveCoins(p, 20000); dailyProgress(p, 'dungeon', 1); sendTo(p, { t: 'inv', inv: p.save.inv, coins: p.save.coins }); } }
  };
  RAID.tickFn = (now) => {
    if (!RAID.bossId && RAID.respawnAt && now > RAID.respawnAt) spawn();
    const b = RAID.monsters.get(RAID.bossId); if (b && RAID.players.size === 0) { b.hp = Math.min(b.maxhp, b.hp + b.maxhp * 0.05 * DT); }
    for (const m of RAID.monsters.values()) if (m.summoned && now - (m.born ||= now) > 40000) RAID.monsters.delete(m.id);
  };
  return RAID;
}
function raidJoin(p) {
  if (p.inst !== WORLD_INST) return; if (p.save.lv < 30) return sys(p, 'Raid requires level 30');
  const r = raidInst(); if (r.players.size >= 12) return sys(p, 'Raid is full (12/12)');
  p.deaths = 0; joinInstance(p, r, 0, 25); sys(p, 'You entered the raid!');
}

// ------------------------------------------------------------ snapshot
function meInfo(p) {
  const s = p.save;
  return { name: p.name, cls: s.cls, look: s.look, lv: s.lv, xp: s.xp, xpn: D.xpNeed(s.lv), rank: D.rankOf(s.lv), coins: s.coins, stats: s.stats, statPts: s.statPts, skillPts: s.skillPts,
    skills: s.skills, equip: s.equip, summonTokens: s.summonTokens || 0, summons: s.summons || [], activeSummon: s.activeSummon || null, atk: p.atk, def: p.def, maxhp: p.maxhp, maxmp: p.maxmp, crit: p.crit, speed: p.speed, kills: s.kills, pvpWins: s.pvpWins, rating: s.rating, guild: p.guildName || null };
}
function pubInfo(p) { return { id: p.uid, n: p.name, c: p.save.cls, look: p.save.look, lv: p.save.lv, rk: D.rankOf(p.save.lv), g: p.guildName || '', wt: wTier(p), wr: wRar(p) }; }
function snapshot(p) {
  const inst = p.inst, R = 95; const pl = [], ms = [], pj = [], pi = [];
  for (const uid of inst.players) {
    const o = G.players.get(uid); if (!o || o === p) continue;
    if (Math.abs(o.x - p.x) > R || Math.abs(o.z - p.z) > R) continue;
    const fl = (o.block ? 1 : 0) | (Date.now() < o.dodgeUntil ? 2 : 0) | (o.dead ? 4 : 0);
    pl.push([o.uid, +o.x.toFixed(2), +o.z.toFixed(2), +o.ry.toFixed(2), Math.round(o.hp), o.maxhp, fl]);
    if (!p.known.has(o.uid)) { p.known.add(o.uid); pi.push(pubInfo(o)); }
  }
  for (const m of inst.monsters.values()) if (Math.abs(m.x - p.x) < R && Math.abs(m.z - p.z) < R) ms.push([m.id, m.type, +m.x.toFixed(2), +m.z.toFixed(2), +m.ry.toFixed(2), Math.round(m.hp), m.maxhp, m.rar, m.lv, m.state, m.boss ? 1 : 0, +m.size.toFixed(2)]);
  for (const pr of inst.projs.values()) if (Math.abs(pr.x - p.x) < R && Math.abs(pr.z - p.z) < R) pj.push([pr.id, +pr.x.toFixed(1), +pr.z.toFixed(1), pr.k, pr.from === 'm' ? 0 : 1]);
  const now = Date.now(), cd = {}; for (const k in p.cds) if (p.cds[k] > now) cd[k] = p.cds[k] - now;
  return { t: 'snap', k: G.tick, me: { x: +p.x.toFixed(2), z: +p.z.toFixed(2), hp: Math.round(p.hp), mp: Math.round(p.mp), st: Math.round(p.st), seq: p.seq, dead: p.dead ? 1 : 0, cd, sp: p.speed, buf: Object.keys(p.buffs).filter(k => p.buffs[k] > now) }, p: pl, m: ms, j: pj, pi };
}

// ------------------------------------------------------------ main tick
function tick() {
  G.tick++; const now = Date.now();
  for (const inst of G.instances.values()) {
    for (const uid of inst.players) { const p = G.players.get(uid); if (p) updatePlayer(p, now); }
    if (!inst.frozen) for (const m of inst.monsters.values()) monsterAI(inst, m, now);
    updateProjs(inst);
    if (inst.events.length) { const due = inst.events.filter(e => e.at <= now); if (due.length) { inst.events = inst.events.filter(e => e.at > now); due.forEach(e => e.fn()); } }
    if (inst.tickFn) inst.tickFn(now);
    if (inst.type === 'raid' && inst.players.size === 0) { /* idle */ }
  }
  if (G.tick % 20 === 0) arenaTick();
  if (G.tick % 2 === 0) for (const p of G.players.values()) sendTo(p, snapshot(p));
  if (G.tick % 600 === 0) for (const p of G.players.values()) { savePlayer(p); }
}
let loop = null;
function start() { initWorld(); loop = setInterval(tick, TICK_MS); }
function stop() { clearInterval(loop); for (const p of G.players.values()) savePlayer(p); }

Object.assign(G, { addP, removeP, savePlayer, recalc, meInfo, pubInfo, sendTo, sys, emit, addItem, removeItem, takeBase, countBase, sellPrice, itemStat, giveXp, giveCoins, doAttack, doSkill, doDodge, respawn,
  enterGate, leaveInstance, arenaJoin, arenaLeave, raidJoin, emptySave, refreshDaily, dailyProgress, questProgress, grantGear, rollGear, start, stop, INV_MAX, today, clamp });
module.exports = G;
