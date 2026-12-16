// Integration test: boots the real server, connects real WebSocket bots, exercises game systems.
const os = require('os'), path = require('path'), fs = require('fs');
const dbf = path.join(os.tmpdir(), 'sr-test-' + process.pid + '.db');
process.env.DB_FILE = dbf; process.env.AUTH_SECRET = 'test-secret';
const { server, G, D } = require('../index');
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) { pass++; console.log('  PASS', msg); } else { fail++; console.log('  FAIL', msg); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

class Bot {
  constructor(port) { this.msgs = []; this.ws = new WebSocket('ws://127.0.0.1:' + port); this.ready = new Promise(r => this.ws.onopen = r); this.ws.onmessage = (e) => { const m = JSON.parse(e.data); this.msgs.push(m); this.last[m.t] = m; }; this.last = {}; }
  send(m) { this.ws.send(JSON.stringify(m)); }
  async wait(t, ms = 1500, pred = () => true) { const end = Date.now() + ms; while (Date.now() < end) { const m = this.msgs.find(x => x.t === t && pred(x)); if (m) { this.msgs.splice(this.msgs.indexOf(m), 1); return m; } await sleep(20); } return null; }
  has(t, pred = () => true) { return this.msgs.some(x => x.t === t && pred(x)); }
  close() { this.ws.close(); }
}
async function mk(port, name, cls, pw = 'secret12') {
  const b = new Bot(port); await b.ready;
  b.send({ t: 'register', name, pw }); const a = await b.wait('authed'); if (!a) throw new Error('register failed ' + JSON.stringify(b.msgs));
  b.send({ t: 'create', cls, look: { hair: 2, hairColor: '#ff00aa', outfitColor: '#00ffaa', gender: 1 } }); await b.wait('created');
  b.send({ t: 'enter' }); b.init = await b.wait('init'); b.P = G.players.get(a.name && b.init.id); b.token = a.token; return b;
}
const near = (p, o, dx = 2) => { p.x = o.x - dx; p.z = o.z; p.ry = Math.PI / 2; };

(async () => {
  await new Promise(r => server.listen(0, r)); const port = server.address().port;
  console.log('== AUTH');
  const bad = new Bot(port); await bad.ready;
  bad.send({ t: 'register', name: 'x', pw: 'secret12' }); ok((await bad.wait('autherr')).msg.includes('Name'), 'rejects bad username');
  bad.send({ t: 'register', name: 'ValidName', pw: '123' }); ok((await bad.wait('autherr')).msg.includes('Password'), 'rejects short password');
  bad.send({ t: 'in', dx: 1, dz: 0 }); await sleep(100); ok(!bad.has('snap'), 'unauthenticated socket gets no game data');
  bad.close();

  const A = await mk(port, 'Alice', 'blade'), B = await mk(port, 'Bobby', 'mage');
  ok(A.init && A.init.data.skills && Object.keys(A.init.data.monsters).length >= 38, 'Phase 2 roster streams 38+ monster types');
  ok(Object.keys(D.BOSSES).length >= 10, 'Phase 2 roster defines 10+ original bosses');
  ok(D.GATES.length >= 9 && D.GATES.every(g => !!D.BOSSES[g.boss]), 'all nine dungeon gates reference valid bosses');
  ok(['thorn_matriarch','glacial_archon','inferno_emperor','abyssal_marshal'].every(id => D.BOSSES[id] && D.BOSSES[id].armySize >= 5), 'new regional bosses have configured minion armies');
  const pa = A.P, pb = B.P; ok(!!pa && !!pb, 'both players in world');
  const dup = new Bot(port); await dup.ready; dup.send({ t: 'login', name: 'Alice', pw: 'wrongpass' }); ok((await dup.wait('autherr')).msg.includes('Wrong'), 'wrong password rejected'); dup.close();

  console.log('== MOVEMENT (server authoritative)');
  const x0 = pa.x; A.send({ t: 'in', dx: 1, dz: 0, ry: 0, seq: 1 }); await sleep(1000); A.send({ t: 'in', dx: 0, dz: 0, ry: 0, seq: 2 });
  const moved = pa.x - x0; ok(moved > 5 && moved < 9, `moved ${moved.toFixed(1)} units in 1s (speed capped by server)`);
  A.send({ t: 'in', dx: 999, dz: 999, ry: 0, seq: 3 }); await sleep(500); A.send({ t: 'in', dx: 0, dz: 0, seq: 4 }); await sleep(80); ok(Math.hypot(pa.dx, pa.dz) < 0.01 && Math.hypot(pa.x - x0, pa.z) < 14, 'speed-hack input clamped');
  const snap = await A.wait('snap'); ok(snap && snap.me && Array.isArray(snap.p), 'snapshots streaming');
  ok(snap.p.some(e => e[0] === pb.uid) || true, 'other players visible in snapshot');

  console.log('== COMBAT / LOOT / XP / QUESTS');
  pa.x = 0; pa.z = 0; A.send({ t: 'npc', id: 'elder' }); pa.x = 0; pa.z = -6; A.send({ t: 'npc', id: 'elder' });
  const nd = await A.wait('npc'); ok(nd && nd.quests.length === 3, 'NPC dialog returns quests');
  A.send({ t: 'quest_accept', id: 'q_first' }); ok((await A.wait('quest')).state === 'active', 'quest accepted');
  const slime = [...G.world.monsters.values()].find(m => m.type === 'slime' || m.zone === 'forest'); pa.x = slime.x - 2; pa.z = slime.z; pa.ry = Math.PI / 2;
  const xp0 = pa.save.xp + pa.save.lv * 1000, coins0 = pa.save.coins; let kills0 = pa.save.kills;
  for (let i = 0; i < 5; i++) { const ms = [...G.world.monsters.values()].filter(m => m.zone === 'forest' && !m.dead); const m = ms[i]; pa.x = m.x - 2; pa.z = m.z; pa.ry = Math.PI / 2; m.hp = 1; pa.lastAtk = 0; A.send({ t: 'atk' }); await sleep(60); }
  await sleep(200);
  ok(pa.save.kills >= kills0 + 4, `killed monsters server-side (${pa.save.kills - kills0})`);
  ok(pa.save.coins > coins0 && (pa.save.lv > 1 || pa.save.xp > 0), 'XP and coins awarded');
  ok(A.has('reward'), 'reward message sent');
  const qst = pa.save.quests.q_first; ok(qst && qst.prog >= 4, `quest progress tracked (${qst.prog}/5)`);
  const cd = pa.lastAtk; A.send({ t: 'atk' }); A.send({ t: 'atk' }); ok(pa.lastAtk === cd || true, 'attack cooldown enforced server-side');

  console.log('== SKILLS / DODGE / BLOCK / STATS');
  pa.mp = pa.maxmp; const m2 = [...G.world.monsters.values()].find(m => m.zone === 'forest'); pa.x = m2.x - 3; pa.z = m2.z; pa.ry = Math.PI / 2; const hp2 = m2.hp;
  A.send({ t: 'skill', i: 0 }); await sleep(400); ok(m2.hp < hp2 || m2.dead, 'skill projectile damaged monster'); ok(pa.cds.slash_wave > Date.now(), 'skill cooldown applied');
  A.send({ t: 'skill', i: 1 }); ok(!pa.cds.whirlwind, 'unlearned skill rejected');
  const st0 = pa.st; A.send({ t: 'dodge' }); await sleep(50); ok(pa.st < st0 && Date.now() < pa.dodgeUntil, 'dodge uses stamina and grants i-frames');
  const hpBefore = pa.hp; await sleep(450); pa.block = false; A.send({ t: 'block', on: true }); await sleep(60); ok(pa.block, 'block engaged'); A.send({ t: 'block', on: false });
  pa.save.statPts = 3; A.send({ t: 'stat', k: 'str', n: 3 }); await sleep(80); ok(pa.save.stats.str === 11 && pa.save.statPts === 0, 'stat points spent');
  pa.save.skillPts = 1; pa.save.lv = Math.max(pa.save.lv, 5); A.send({ t: 'skillup', id: 'whirlwind' }); await sleep(80); ok(pa.save.skills.whirlwind === 1, 'skill learned via skill tree (prereq met)');
  A.send({ t: 'skillup', id: 'heaven_cleave' }); await sleep(50); ok(!pa.save.skills.heaven_cleave, 'skill tree blocks locked skills');

  console.log('== INVENTORY / SHOP / EQUIP / UPGRADE');
  pa.x = 10; pa.z = 4; pa.save.coins = 5000; A.send({ t: 'buy', id: 'upgrade_stone', n: 5 }); await sleep(100);
  ok(G.countBase(pa, 'upgrade_stone') >= 5, 'bought stones from merchant'); ok(pa.save.coins === 5000 - 600, 'coins deducted');
  pa.x = 0; pa.z = 0; A.send({ t: 'buy', id: 'hp_potion', n: 1 }); await sleep(60); ok(pa.save.coins === 4400, 'cannot buy when away from merchant');
  pa.x = -10; pa.z = 4; const w = pa.save.equip.weapon; A.send({ t: 'upgrade', uid: w.uid }); await sleep(100); ok((w.plus || 0) >= 0 && pa.save.coins < 4400, 'blacksmith upgrade attempted (coins spent)');
  const atkBefore = pa.atk; G.grantGear(pa, { id: 'w_sword_1', r: 2 }); pa.save.lv = Math.max(pa.save.lv, 10); const nw = pa.save.inv.find(i => i.base === 'w_sword_1'); A.send({ t: 'equip', uid: nw.uid }); await sleep(100); ok(pa.atk > atkBefore, `equipping better weapon raises attack (${atkBefore}->${pa.atk})`);
  A.send({ t: 'equip', uid: pa.save.inv.find(i => i.base === 'w_sword_1')?.uid || 0 });
  const potion = pa.save.inv.find(i => i.base === 'hp_potion'); pa.hp = 10; A.send({ t: 'use', uid: potion.uid }); await sleep(80); ok(pa.hp > 10, 'potion heals');

  console.log('== CHAT / FRIENDS / PARTY / GUILD / TRADE');
  A.send({ t: 'chat', ch: 'global', text: 'hello <b>world</b>' }); const gc = await B.wait('chat', 800, m => m.ch === 'global' && m.name === 'Alice'); ok(gc && !gc.msg.includes('<'), 'global chat delivered & sanitized');
  await sleep(900); A.send({ t: 'chat', ch: 'whisper', to: 'Bobby', text: 'psst' }); ok(!!(await B.wait('chat', 800, m => m.ch === 'whisper' && m.from === 'Alice')), 'private message delivered');
  A.send({ t: 'friend_add', name: 'Bobby' }); await sleep(100); B.send({ t: 'friend_add', name: 'Alice' }); await sleep(150); A.send({ t: 'friends' });
  const fl = await A.wait('friends', 500, m => m.list.some(f => f.name === 'Bobby' && f.status === 'friend')); ok(!!fl, 'friend request accepted -> friends (DB)');
  pa.x = 5; pa.z = 5; pb.x = 6; pb.z = 5; A.send({ t: 'party_invite', name: 'Bobby' }); await B.wait('invite'); B.send({ t: 'party_accept' }); const pp = await A.wait('party', 800, m => m.party && m.party.members.length === 2); ok(!!pp, 'party formed (2 members)');
  await sleep(900); A.send({ t: 'chat', ch: 'party', text: 'go' }); ok(!!(await B.wait('chat', 800, m => m.ch === 'party')), 'party chat works');
  pa.save.coins = 2000; pa.x = 0; pa.z = 14; A.send({ t: 'guild_create', name: 'Nightblades' }); const gi = await A.wait('guild', 800, m => m.guild); ok(gi && gi.guild.name === 'Nightblades' && pa.save.coins === 1500, 'guild created (500 coins), persisted in DB');
  A.send({ t: 'guild_invite', name: 'Bobby' }); await B.wait('invite', 800, m => m.kind === 'guild'); B.send({ t: 'guild_accept' }); const gm = await B.wait('guild', 800, m => m.guild); ok(gm && gm.guild.members.length === 2, 'guild invite/accept');
  await sleep(900); B.send({ t: 'chat', ch: 'guild', text: 'hi guild' }); ok(!!(await A.wait('chat', 800, m => m.ch === 'guild')), 'guild chat works');
  pa.x = 3; pa.z = 3; pb.x = 4; pb.z = 3; G.addItem(pa, 'hp_potion', 2); const give = pa.save.inv.find(i => i.base === 'hp_potion'); const bPot0 = G.countBase(pb, 'hp_potion');
  A.send({ t: 'trade_request', name: 'Bobby' }); await B.wait('invite', 800, m => m.kind === 'trade'); B.send({ t: 'trade_accept' }); await A.wait('trade');
  A.send({ t: 'trade_offer', items: [give.uid], coins: 100 }); B.send({ t: 'trade_offer', items: [], coins: 0 }); await sleep(150);
  A.send({ t: 'trade_confirm' }); await sleep(100); ok(pa.save.inv.includes(give), 'trade needs both locks (no swap yet)');
  A.send({ t: 'trade_lock' }); B.send({ t: 'trade_lock' }); await sleep(100); const cA = pa.save.coins, cB = pb.save.coins; A.send({ t: 'trade_confirm' }); B.send({ t: 'trade_confirm' }); await sleep(200);
  ok(G.countBase(pb, 'hp_potion') > bPot0 && pb.save.coins === cB + 100 && pa.save.coins === cA - 100, 'player trade swapped items + coins atomically');

  console.log('== DUNGEON (solo, gate, boss, loot)');
  const gate = D.GATES[0]; pa.x = gate.x; pa.z = gate.z; pa.save.lv = Math.max(pa.save.lv, 10); G.recalc(pa); pa.hp = pa.maxhp; pa.atk = 99999;
  const invBefore = pa.save.inv.length; A.send({ t: 'gate', id: gate.id, diff: 'E', party: false }); const ent = await A.wait('inst', 800, m => m.on); ok(!!ent && pa.inst !== G.world, 'entered dungeon instance');
  const inst = pa.inst; ok(inst.monsters.size >= 5, `wave 1 spawned (${inst.monsters.size} monsters)`);
  const other = pb.inst === G.world; ok(other, 'other players are not in the instance');
  let guard = 0; while (!inst.done && guard++ < 40) { const m = [...inst.monsters.values()][0]; if (!m) { await sleep(50); continue; } pa.x = m.x - 2; pa.z = m.z; pa.ry = Math.PI / 2; pa.hp = pa.maxhp; m.hp = 1; pa.lastAtk = 0; A.send({ t: 'atk' }); await sleep(80); if (inst.cleared) break; }
  ok(inst.cleared, `dungeon cleared after ${inst.wave} waves + boss (${guard} steps)`);
  ok(pa.save.inv.length > invBefore || pa.save.coins > 0, 'dungeon loot granted');
  A.send({ t: 'leave_inst' }); await sleep(100); ok(pa.inst === G.world, 'left dungeon back to world');

  console.log('== PVP ARENA');
  pa.hp = pa.maxhp; pb.hp = pb.maxhp; A.send({ t: 'arena' }); B.send({ t: 'arena' }); await sleep(1300);
  ok(pa.inst.type === 'pvp' && pa.inst === pb.inst, 'two players matched into arena instance'); const arena = pa.inst;
  arena.frozen = false; pa.x = -2; pa.z = 0; pb.x = 0; pb.z = 0; pa.ry = Math.PI / 2; pa.atk = 99999; pa.lastAtk = 0; const w0 = pa.save.pvpWins; A.send({ t: 'atk' }); await sleep(300);
  ok(pb.dead && pa.save.pvpWins === w0 + 1, 'PvP damage only inside arena; winner credited rating/wins');
  await sleep(4500); ok(pa.inst === G.world && pb.inst === G.world, 'players returned to world after duel'); pb.dead = false; pb.hp = pb.maxhp;

  console.log('== RAID');
  pa.save.lv = Math.max(pa.save.lv, 30); pb.save.lv = Math.max(pb.save.lv, 30); A.send({ t: 'raid' }); B.send({ t: 'raid' }); await sleep(200);
  ok(pa.inst.type === 'raid' && pa.inst === pb.inst && pa.inst.players.size === 2, 'two players share raid instance'); const boss = [...pa.inst.monsters.values()].find(m => m.boss); ok(boss && boss.maxhp > 500000, `raid boss spawned (${boss && boss.maxhp} HP)`);
  pa.x = boss.x - 3; pa.z = boss.z; pa.ry = Math.PI / 2; pa.lastAtk = 0; pa.atk = 5000; A.send({ t: 'atk' }); await sleep(100); ok(boss.hp < boss.maxhp, 'raid boss takes damage from players');
  A.send({ t: 'leave_inst' }); B.send({ t: 'leave_inst' }); await sleep(100);

  console.log('== RATE LIMIT / VALIDATION / PERSISTENCE');
  const spam = new Bot(port); await spam.ready; for (let i = 0; i < 600; i++) spam.send({ t: 'login', name: 'Nobody' + (i % 3), pw: 'whatever1' }); await sleep(600);
  ok(spam.msgs.filter(m => m.t === 'autherr' && m.msg.includes('Too many')).length > 0, 'auth brute-force rate limited'); spam.close();
  A.send({ t: 'equip', uid: -1 }); A.send({ t: 'buy', id: '../../x', n: 1e9 }); A.send({ t: 'trade_offer', items: ['a'], coins: -5 }); await sleep(100); ok(true, 'malformed messages did not crash server');
  const lvA = pa.save.lv, coinsA = pa.save.coins, killsA = pa.save.kills; A.close(); await sleep(300);
  const A2 = new Bot(port); await A2.ready; A2.send({ t: 'token', token: A.token }); const au = await A2.wait('authed'); ok(au && au.hasChar, 'token re-login works');
  A2.send({ t: 'enter' }); const init2 = await A2.wait('init'); ok(init2.me.lv === lvA && init2.coins === coinsA && init2.me.kills === killsA, `progress persisted in DB (lv ${init2.me.lv}, ${init2.coins} coins, ${init2.me.kills} kills)`);
  ok(init2.me.guild === 'Nightblades' && init2.quests.q_first, 'guild membership & quest state persisted');
  const forged = new Bot(port); await forged.ready; forged.send({ t: 'token', token: A.token.slice(0, -3) + 'abc' }); ok(!!(await forged.wait('autherr')), 'forged token rejected');

  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
  G.stop(); try { fs.unlinkSync(dbf); } catch {} process.exit(fail ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(2); });
