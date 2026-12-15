// SHADOW REALM server: static files + WebSocket game protocol. No external dependencies.
const http = require('http');
const fs = require('fs');
const path = require('path');
const ws = require('./lib/ws');
const auth = require('./lib/auth');
const { q } = require('./lib/db');
const D = require('./game/data');
const G = require('./game/world');
const S = require('./game/social');

const CLIENT = path.join(__dirname, '..', 'client');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/health') { res.end('ok'); return; }
  let f = path.normalize(path.join(CLIENT, url === '/' ? 'index.html' : url));
  if (!f.startsWith(CLIENT)) { res.statusCode = 403; res.end(); return; }
  fs.readFile(f, (e, data) => {
    if (e) { res.statusCode = 404; res.end('Not found'); return; }
    res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(data);
  });
});

// ---------- environment: day/night + weather (server clock, shared by everyone)
const DAY_MS = 12 * 60000;
const WEATHER = { forest: ['clear', 'clear', 'rain', 'fog'], frost: ['snow', 'snow', 'clear', 'blizzard'], ember: ['clear', 'ashfall', 'clear'], swamp: ['fog', 'rain', 'fog'], citadel: ['storm', 'fog', 'storm'], village: ['clear', 'clear', 'rain'] };
const weather = {};
const rollWeather = () => { for (const z of D.ZONES) weather[z.id] = WEATHER[z.id][Math.floor(Math.random() * WEATHER[z.id].length)]; };
rollWeather(); setInterval(rollWeather, 3 * 60000).unref();
const envMsg = () => ({ t: 'env', time: (Date.now() % DAY_MS) / DAY_MS, weather });
setInterval(() => { const s = JSON.stringify(envMsg()); for (const p of G.players.values()) p.conn.send(s); }, 5000).unref();

// ---------- per-connection protocol
const GATE_DIST = 7;
function nearNpc(p, id) { const n = D.NPCS.find(x => x.id === id); return n && p.inst === G.world && Math.hypot(p.x - n.x, p.z - n.z) < 9 ? n : null; }
const num = (v, lo, hi) => { v = Math.floor(Number(v)); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo; };
const LOOK = { hair: 8, face: 6, outfit: 8, skin: 6, gender: 2 };
const HEX = /^#[0-9a-fA-F]{6}$/;
function cleanLook(l) { l = l || {}; return { gender: num(l.gender, 0, 1), hair: num(l.hair, 0, LOOK.hair - 1), face: num(l.face, 0, LOOK.face - 1), outfit: num(l.outfit, 0, LOOK.outfit - 1), skin: num(l.skin, 0, LOOK.skin - 1), hairColor: HEX.test(l.hairColor) ? l.hairColor : '#2b1b4a', outfitColor: HEX.test(l.outfitColor) ? l.outfitColor : '#ff4d6d' }; }

function bundle(p) {
  return { t: 'init', id: p.uid, me: G.meInfo(p), inv: p.save.inv, coins: p.save.coins, quests: p.save.quests, daily: dailyView(p), world: D.WORLD,
    data: { classPaths: D.CLASS_PATHS, dimensions: D.DIMENSIONS, summons: D.SUMMONS, zones: D.ZONES, npcs: D.NPCS, gates: D.GATES, skills: D.SKILLS, classes: D.CLASSES, items: D.ITEM_BASES, monsters: D.MONSTERS, bosses: D.BOSSES, quests: D.QUESTS, daily: D.DAILY_POOL, diffs: D.DIFFS, rarities: D.RARITIES, upgradeChance: D.UPGRADE_CHANCE, look: LOOK },
    env: envMsg() };
}
const dailyView = (p) => { G.refreshDaily(p); return p.save.daily.list.map(e => ({ ...e, def: D.DAILY_POOL.find(x => x.id === e.id) })); };

function onConnection(conn) {
  const st = { uid: null, name: null, P: null, bucket: 120, last: Date.now(), strikes: 0 };
  const reply = (m) => conn.send(JSON.stringify(m));
  conn.on('close', () => { if (st.P) { G.removeP(st.P); } });
  conn.on('message', (raw) => {
    // rate limit: token bucket (refill 80/s, burst 160)
    const now = Date.now(); st.bucket = Math.min(160, st.bucket + (now - st.last) * 0.08); st.last = now;
    if (--st.bucket < 0) { if (++st.strikes > 30) conn.close(); return; }
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    try { handle(m); } catch (e) { console.error('handler error', m.t, e); }
  });

  function handle(m) {
    // ----- unauthenticated
    if (!st.uid) {
      if (m.t === 'register') { const r = auth.register(m.name, m.pw, conn.ip); return reply(r.err ? { t: 'autherr', msg: r.err } : authed(r)); }
      if (m.t === 'login') { const r = auth.login(m.name, m.pw, conn.ip); return reply(r.err ? { t: 'autherr', msg: r.err } : authed(r)); }
      if (m.t === 'token') { const id = auth.verifyToken(m.token); const u = id && q.userById.get(id); if (!u) return reply({ t: 'autherr', msg: 'Session expired', expired: true }); return reply(authed({ id: u.id, name: u.name, token: m.token })); }
      return;
    }
    if (!st.P) {
      if (m.t === 'create') {
        if (q.getSave.get(st.uid)) return reply({ t: 'autherr', msg: 'Character already exists' });
        if (!D.CLASSES[m.cls]) return;
        q.putSave.run(st.uid, JSON.stringify(G.emptySave(m.cls, cleanLook(m.look))), Date.now()); return reply({ t: 'created' });
      }
      if (m.t === 'enter') return enter();
      return;
    }
    const p = st.P;
    switch (m.t) {
      case 'in': // movement intent only; position is computed by the server
        p.dx = Math.max(-1, Math.min(1, Number(m.dx) || 0)); p.dz = Math.max(-1, Math.min(1, Number(m.dz) || 0)); if (Number.isFinite(m.ry)) p.ry = m.ry; p.seq = num(m.seq, 0, 1e9); return;
      case 'atk': return G.doAttack(p);
      case 'skill': return G.doSkill(p, num(m.i, 0, 4));
      case 'dodge': return G.doDodge(p);
      case 'block': p.block = !!m.on && !p.dead && p.st > 5; return;
      case 'respawn': if (p.dead && Date.now() - p.deadAt > 1500 && p.inst === G.world) G.respawn(p); return;
      case 'use': return useItem(p, num(m.uid, 0, 1e9));
      case 'equip': return equip(p, num(m.uid, 0, 1e9));
      case 'unequip': if (p.save.equip[m.slot] && p.save.inv.length < G.INV_MAX) { p.save.inv.push(p.save.equip[m.slot]); delete p.save.equip[m.slot]; G.recalc(p); sync(p); } return;
      case 'sell': { if (!nearNpc(p, 'shop')) return G.sys(p, 'Go to the merchant'); const it = p.save.inv.find(i => i.uid === num(m.uid, 0, 1e9)); if (!it) return; const n = it.n ? num(m.n || it.n, 1, it.n) : 1; const price = G.sellPrice(it) * n; if (G.removeItem(p, it.uid, n)) { G.giveCoins(p, price); sync(p); G.sys(p, `Sold for ${price} coins`); } return; }
      case 'buy': { if (!nearNpc(p, 'shop')) return G.sys(p, 'Go to the merchant'); const b = D.ITEM_BASES[m.id]; if (!b || !b.price || !b.stack) return; const n = num(m.n, 1, 99); const cost = b.price * n; if (p.save.coins < cost) return G.sys(p, 'Not enough coins'); if (!G.addItem(p, b.id, n)) return G.sys(p, 'Inventory full'); p.save.coins -= cost; sync(p); return; }
      case 'upgrade': return upgrade(p, num(m.uid, 0, 1e9));
      case 'stat': { const k = m.k; if (!(k in p.save.stats) || p.save.statPts < 1) return; const n = Math.min(num(m.n || 1, 1, 50), p.save.statPts); p.save.stats[k] += n; p.save.statPts -= n; G.recalc(p); sync(p); return; }
      case 'skillup': { const sk = D.SKILLS[m.id]; const s = p.save; if (!sk || sk.cls !== s.cls || s.skillPts < 1 || s.lv < sk.reqLv) return G.sys(p, 'Cannot learn that skill yet'); const r = s.skills[sk.id] || 0; if (r >= 5) return; if (sk.prereq && !s.skills[sk.prereq]) return G.sys(p, 'Learn the previous skill first'); s.skills[sk.id] = r + 1; s.skillPts--; sync(p); return; }
      case 'summon_list': return reply({ t: 'summons', tokens: p.save.summonTokens || 0, collection: p.save.summons || [], active: p.save.activeSummon || null, dimensions: D.DIMENSIONS, catalog: D.SUMMONS });
      case 'summon': {
        const dim = D.DIMENSIONS.find(x => x.id === m.dimension);
        if (!dim || p.save.lv < dim.unlockLevel) return G.sys(p, 'Dimension is locked. Increase your Hunter level.');
        if ((p.save.summons || []).length >= 30) return G.sys(p, 'Summon collection is full (30/30).');
        if ((p.save.summonTokens || 0) < 1) return G.sys(p, 'No Dimensional Seal. Earn seals from quests and boss rewards.');
        const pool = D.SUMMONS.filter(x => x.dimension === dim.id && p.save.lv >= x.unlockLevel);
        if (!pool.length) return G.sys(p, 'No summon is available in this dimension yet.');
        p.save.summonTokens--;
        const weights = { common: 60, rare: 27, epic: 10, legendary: 3 };
        const weighted = pool.flatMap(x => Array(weights[x.rarity] || 1).fill(x));
        const got = weighted[Math.floor(Math.random() * weighted.length)];
        const owned = { id: got.id, uid: Date.now() + Math.floor(Math.random()*1000), level: 1, xp: 0, obtained: Date.now() };
        p.save.summons.push(owned); p.save.activeSummon = owned.uid; G.savePlayer(p);
        reply({ t: 'summons', tokens: p.save.summonTokens, collection: p.save.summons, active: p.save.activeSummon, catalog: D.SUMMONS, dimensions: D.DIMENSIONS, obtained: got });
        G.sys(p, `Dimensional gate opened: ${got.name} (${got.rarity}) joined your collection!`); return;
      }
      case 'summon_equip': {
        const owned = (p.save.summons || []).find(x => x.uid === Number(m.uid)); if (!owned) return;
        p.save.activeSummon = owned.uid; G.savePlayer(p);
        reply({ t: 'summons', tokens: p.save.summonTokens || 0, collection: p.save.summons, active: p.save.activeSummon, catalog: D.SUMMONS, dimensions: D.DIMENSIONS }); return;
      }
      case 'npc': return npc(p, m);
      case 'quest_accept': { const d = D.QUESTS[m.id]; if (!d || p.save.quests[m.id]) return; if (d.req && !(p.save.quests[d.req] && p.save.quests[d.req].state === 'claimed')) return G.sys(p, 'Finish the previous quest first'); const giver = D.NPCS.find(n => n.quests && n.quests.includes(m.id)); if (!giver || !nearNpc(p, giver.id)) return G.sys(p, 'Talk to the quest giver'); p.save.quests[m.id] = { state: 'active', prog: 0 }; reply({ t: 'quest', id: m.id, ...p.save.quests[m.id] }); return; }
      case 'quest_claim': { const d = D.QUESTS[m.id], s = p.save.quests[m.id]; if (!d || !s || s.state !== 'done') return; s.state = 'claimed'; G.giveXp(p, d.xp); G.giveCoins(p, d.coins); for (const [b, n] of d.items) G.addItem(p, b, n); sync(p); reply({ t: 'quest', id: m.id, ...s }); G.sys(p, `Quest complete: ${d.name}`); return; }
      case 'daily_claim': { const e = p.save.daily.list[num(m.i, 0, 9)]; if (!e || e.claimed) return; const d = D.DAILY_POOL.find(x => x.id === e.id); if (e.prog < d.n) return; e.claimed = true; G.giveXp(p, d.xp * (1 + p.save.lv * 0.5)); G.giveCoins(p, d.coins); G.addItem(p, 'upgrade_stone', 1); sync(p); reply({ t: 'daily', daily: dailyView(p) }); return; }
      case 'gate': return G.enterGate(p, m.id, m.diff, !!m.party);
      case 'leave_inst': if (p.inst !== G.world) G.leaveInstance(p); return;
      case 'arena': return m.on === false ? G.arenaLeave(p) : G.arenaJoin(p);
      case 'raid': return G.raidJoin(p);
      case 'chat': return S.chat(p, m);
      case 'friends': return S.friendList(p);
      case 'friend_add': return S.friendAdd(p, m.name);
      case 'friend_remove': return S.friendRemove(p, m.name);
      case 'party_invite': return S.partyInvite(p, m.name);
      case 'party_accept': return S.partyAccept(p);
      case 'party_leave': return S.partyLeave(p);
      case 'party_kick': return S.partyKick(p, m.name);
      case 'guild_info': return S.guildInfo(p);
      case 'guild_create': if (nearNpc(p, 'guildm')) return S.guildCreate(p, m.name); return G.sys(p, 'Talk to the Guild Master');
      case 'guild_invite': return S.guildInvite(p, m.name);
      case 'guild_accept': return S.guildAccept(p);
      case 'guild_leave': return S.guildLeave(p);
      case 'guild_disband': return S.guildDisband(p);
      case 'guild_kick': return S.guildKick(p, m.name);
      case 'guild_promote': return S.guildPromote(p, m.name);
      case 'trade_request': return S.tradeRequest(p, m.name);
      case 'trade_accept': return S.tradeAccept(p);
      case 'trade_offer': return S.tradeOffer(p, m);
      case 'trade_lock': return S.tradeLock(p);
      case 'trade_confirm': return S.tradeConfirm(p);
      case 'trade_cancel': return S.tradeCancel(p);
      case 'profile': { const o = S.byName(m.name) || p; return reply({ t: 'profile', ...G.meInfo(o), online: true }); }
      case 'save': return G.savePlayer(p);
    }
  }
  const sync = (p) => { reply({ t: 'inv', inv: p.save.inv, coins: p.save.coins }); reply({ t: 'me', ...G.meInfo(p) }); };
  function authed(r) { st.uid = r.id; st.name = r.name; return { t: 'authed', name: r.name, token: r.token, hasChar: !!q.getSave.get(r.id) }; }
  function enter() {
    if (G.players.has(st.uid)) { const old = G.players.get(st.uid); old.conn.send(JSON.stringify({ t: 'kicked', msg: 'Logged in elsewhere' })); old.conn.close(); G.removeP(old); }
    const row = q.getSave.get(st.uid); if (!row) return reply({ t: 'autherr', msg: 'No character' });
    const save = JSON.parse(row.data); const p = G.addP(conn, st.uid, st.name, save); st.P = p; S.loadGuild(p);
    reply(bundle(p)); G.sys(p, 'Welcome to Shadow Realm, ' + p.name + '!'); S.friendList(p); S.guildInfo(p);
    for (const o of G.players.values()) if (o !== p) G.sys(o, `${p.name} entered the realm`);
  }
  function useItem(p, uid) {
    const it = p.save.inv.find(i => i.uid === uid); if (!it) return; const b = D.ITEM_BASES[it.base]; if (b.slot !== 'use' || p.dead) return;
    if (Date.now() - p.lastPotion < 1500) return; p.lastPotion = Date.now();
    if (b.heal) p.hp = Math.min(p.maxhp, p.hp + p.maxhp * b.heal); if (b.mana) p.mp = Math.min(p.maxmp, p.mp + p.maxmp * b.mana);
    G.removeItem(p, uid, 1); sync(p);
  }
  function equip(p, uid) {
    const i = p.save.inv.findIndex(x => x.uid === uid); if (i < 0) return; const it = p.save.inv[i], b = D.ITEM_BASES[it.base];
    if (!b.reqLv || b.slot === 'use' || b.slot === 'mat') return; if (p.save.lv < b.reqLv) return G.sys(p, `Requires level ${b.reqLv}`);
    if (b.slot === 'weapon' && b.weapon !== D.CLASSES[p.save.cls].weapon) return G.sys(p, `Your class uses a ${D.CLASSES[p.save.cls].weapon}`);
    const old = p.save.equip[b.slot]; p.save.equip[b.slot] = it; p.save.inv.splice(i, 1); if (old) p.save.inv.push(old);
    G.recalc(p); for (const o of G.players.values()) o.known.delete(p.uid); sync(p);
  }
  function upgrade(p, uid) {
    if (!nearNpc(p, 'smith')) return G.sys(p, 'Visit Smith Kaito');
    const it = p.save.inv.find(i => i.uid === uid) || Object.values(p.save.equip).find(i => i && i.uid === uid); if (!it || it.n) return;
    const plus = it.plus || 0; if (plus >= 10) return G.sys(p, 'Already at max (+10)');
    const cost = D.COSTS.upgrade(plus), stones = 1 + Math.floor(plus / 3);
    if (p.save.coins < cost || G.countBase(p, 'upgrade_stone') < stones) return G.sys(p, `Needs ${cost} coins and ${stones} Upgrade Stone(s)`);
    p.save.coins -= cost; G.takeBase(p, 'upgrade_stone', stones);
    if (Math.random() < D.UPGRADE_CHANCE[plus]) { it.plus = plus + 1; G.sys(p, `Upgrade success! Now +${it.plus}`); } else G.sys(p, 'Upgrade failed - the stone shattered.');
    G.recalc(p); sync(p);
  }
  function npc(p, m) {
    const n = nearNpc(p, m.id); if (!n) return G.sys(p, 'Too far away');
    const out = { t: 'npc', id: n.id, name: n.name, role: n.role };
    if (n.role === 'quest') out.quests = n.quests.map(id => { const d = D.QUESTS[id], s = p.save.quests[id]; const locked = d.req && !(p.save.quests[d.req] && p.save.quests[d.req].state === 'claimed'); return { id, name: d.name, desc: d.desc, n: d.n, xp: d.xp, coins: d.coins, state: s ? s.state : (locked ? 'locked' : 'available'), prog: s ? s.prog : 0 }; });
    if (n.role === 'shop') out.shop = Object.values(D.ITEM_BASES).filter(b => b.price && b.stack && b.slot === 'use' || b.id === 'upgrade_stone').map(b => ({ id: b.id, name: b.name, price: b.price }));
    reply(out);
  }
}

ws.attach(server, onConnection);
G.start();
const PORT = process.env.PORT || 3000;
if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => console.log('SHADOW REALM server on :' + PORT));
  const shutdown = () => { G.stop(); process.exit(0); };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
}
module.exports = { server, G, D };
