// Social systems: chat, whisper, friends, party, guild, trading.
const G = require('./world');
const { q } = require('../lib/db');
const D = require('./data');

const byName = (n) => { n = String(n || '').toLowerCase(); for (const p of G.players.values()) if (p.name.toLowerCase() === n) return p; return null; };
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const S = {};
let partyId = 1;

// ---- chat
S.chat = (p, msg) => {
  const now = Date.now(); if (now - p.lastChat < 800) return G.sys(p, 'Slow down!'); p.lastChat = now;
  const text = clean(msg.text, 120); if (!text) return;
  const ch = msg.ch;
  const base = { t: 'chat', name: p.name, lv: p.save.lv, msg: text };
  if (ch === 'party') { if (!p.party) return G.sys(p, 'You are not in a party'); for (const u of p.party.members) { const o = G.players.get(u); if (o) G.sendTo(o, { ...base, ch: 'party' }); } }
  else if (ch === 'guild') { if (!p.guildId) return G.sys(p, 'You are not in a guild'); for (const o of G.players.values()) if (o.guildId === p.guildId) G.sendTo(o, { ...base, ch: 'guild' }); }
  else if (ch === 'whisper') {
    const o = byName(msg.to); if (!o) return G.sys(p, 'Player not online'); if (o === p) return;
    G.sendTo(o, { ...base, ch: 'whisper', from: p.name }); G.sendTo(p, { ...base, ch: 'whisper', to: o.name });
  } else for (const o of G.players.values()) G.sendTo(o, { ...base, ch: 'global' });
};

// ---- friends
const friendList = (p) => {
  const rows = q.friendsOf.all(p.uid, p.uid), out = [];
  for (const r of rows) {
    const other = r.a === p.uid ? r.b : r.a, u = q.userById.get(other); if (!u) continue;
    const on = G.players.get(other);
    out.push({ name: u.name, status: r.status === 'ok' ? 'friend' : (r.a === p.uid ? 'sent' : 'incoming'), online: !!on, lv: on ? on.save.lv : null });
  }
  return out;
};
S.friendList = (p) => G.sendTo(p, { t: 'friends', list: friendList(p) });
S.friendAdd = (p, name) => {
  const u = q.userByName.get(clean(name, 14)); if (!u) return G.sys(p, 'No such player'); if (u.id === p.uid) return;
  if (q.getFriend.get(p.uid, u.id) || q.getFriend.get(u.id, p.uid)) {
    const inc = q.getFriend.get(u.id, p.uid);
    if (inc && inc.status === 'pending') { q.putFriend.run(u.id, p.uid, 'ok'); G.sys(p, `You are now friends with ${u.name}`); }
    else return G.sys(p, 'Already friends / request pending');
  } else { q.putFriend.run(p.uid, u.id, 'pending'); G.sys(p, 'Friend request sent'); }
  const o = G.players.get(u.id); if (o) { G.sys(o, `${p.name} sent you a friend request / updated friendship`); S.friendList(o); }
  S.friendList(p);
};
S.friendRemove = (p, name) => { const u = q.userByName.get(clean(name, 14)); if (!u) return; q.delFriend.run(p.uid, u.id, u.id, p.uid); S.friendList(p); const o = G.players.get(u.id); if (o) S.friendList(o); };

// ---- party
const partyInfo = (pt) => ({ id: pt.id, leader: pt.leader, members: [...pt.members].map(u => { const o = G.players.get(u); return o ? { uid: u, name: o.name, lv: o.save.lv, hp: Math.round(o.hp), mhp: o.maxhp, cls: o.save.cls } : null; }).filter(Boolean) });
const partySync = (pt) => { for (const u of pt.members) { const o = G.players.get(u); if (o) G.sendTo(o, { t: 'party', party: partyInfo(pt) }); } };
S.partyInvite = (p, name) => {
  const o = byName(name); if (!o || o === p) return G.sys(p, 'Player not online');
  if (o.party) return G.sys(p, 'That player is already in a party');
  if (p.party && p.party.leader !== p.uid) return G.sys(p, 'Only the leader can invite');
  if (p.party && p.party.members.size >= 4) return G.sys(p, 'Party is full (4)');
  o.partyInvite = { from: p.uid, at: Date.now() }; G.sendTo(o, { t: 'invite', kind: 'party', from: p.name }); G.sys(p, `Invited ${o.name}`);
};
S.partyAccept = (p) => {
  const inv = p.partyInvite; if (!inv || Date.now() - inv.at > 60000) return G.sys(p, 'No pending invite');
  const l = G.players.get(inv.from); p.partyInvite = null; if (!l) return G.sys(p, 'Inviter went offline');
  if (!l.party) { l.party = { id: partyId++, leader: l.uid, members: new Set([l.uid]) }; }
  if (l.party.members.size >= 4) return G.sys(p, 'Party is full');
  l.party.members.add(p.uid); p.party = l.party; partySync(l.party);
};
S.partyLeave = (p) => {
  const pt = p.party; if (!pt) return; pt.members.delete(p.uid); p.party = null; G.sendTo(p, { t: 'party', party: null });
  if (pt.members.size <= 1) { for (const u of pt.members) { const o = G.players.get(u); if (o) { o.party = null; G.sendTo(o, { t: 'party', party: null }); } } return; }
  if (pt.leader === p.uid) pt.leader = [...pt.members][0];
  partySync(pt);
};
S.partyKick = (p, name) => { const pt = p.party; if (!pt || pt.leader !== p.uid) return; const o = byName(name); if (!o || o === p || o.party !== pt) return; S.partyLeave(o); };

// ---- guild
const GUILD_COST = 500;
S.loadGuild = (p) => {
  const m = q.memberOf.get(p.uid); p.guildId = null; p.guildName = null; p.guildRank = null;
  if (m) { const g = q.guildById.get(m.guild_id); if (g) { p.guildId = g.id; p.guildName = g.name; p.guildRank = m.rank; } }
};
S.guildInfo = (p) => {
  if (!p.guildId) return G.sendTo(p, { t: 'guild', guild: null });
  const mem = q.members.all(p.guildId).map(m => ({ name: m.name, rank: m.rank, online: !!G.players.get(m.user_id) }));
  G.sendTo(p, { t: 'guild', guild: { name: p.guildName, rank: p.guildRank, members: mem } });
};
const guildRefresh = (gid) => { for (const o of G.players.values()) if (o.guildId === gid) S.guildInfo(o); };
S.guildCreate = (p, name) => {
  name = clean(name, 16); if (!/^[A-Za-z0-9 ]{3,16}$/.test(name)) return G.sys(p, 'Guild name: 3-16 letters/numbers');
  if (p.guildId) return G.sys(p, 'Leave your guild first');
  if (p.save.coins < GUILD_COST) return G.sys(p, `Creating a guild costs ${GUILD_COST} coins`);
  if (q.guildByName.get(name)) return G.sys(p, 'Guild name taken');
  p.save.coins -= GUILD_COST; const r = q.addGuild.run(name, p.uid, Date.now());
  q.setMember.run(p.uid, Number(r.lastInsertRowid), 'leader'); S.loadGuild(p); G.sys(p, `Guild ${name} created!`);
  S.guildInfo(p); G.sendTo(p, { t: 'inv', inv: p.save.inv, coins: p.save.coins }); for (const o of G.players.values()) o.known.delete(p.uid);
};
S.guildInvite = (p, name) => {
  if (!p.guildId || p.guildRank === 'member') return G.sys(p, 'Only leader/officers can invite');
  const o = byName(name); if (!o || o.guildId) return G.sys(p, 'Player not available');
  o.guildInvite = { gid: p.guildId, name: p.guildName, at: Date.now() }; G.sendTo(o, { t: 'invite', kind: 'guild', from: p.name, guild: p.guildName }); G.sys(p, `Invited ${o.name}`);
};
S.guildAccept = (p) => {
  const inv = p.guildInvite; if (!inv || Date.now() - inv.at > 60000 || p.guildId) return G.sys(p, 'No pending guild invite');
  q.setMember.run(p.uid, inv.gid, 'member'); p.guildInvite = null; S.loadGuild(p); guildRefresh(inv.gid);
  for (const o of G.players.values()) o.known.delete(p.uid);
};
S.guildLeave = (p) => {
  if (!p.guildId) return; const gid = p.guildId;
  if (p.guildRank === 'leader') { const mem = q.members.all(gid); if (mem.length > 1) return G.sys(p, 'Leader must disband (or kick everyone) first'); q.delMembers.run(gid); q.delGuild.run(gid); }
  else q.delMember.run(p.uid);
  S.loadGuild(p); G.sendTo(p, { t: 'guild', guild: null }); guildRefresh(gid); for (const o of G.players.values()) o.known.delete(p.uid);
};
S.guildDisband = (p) => {
  if (!p.guildId || p.guildRank !== 'leader') return G.sys(p, 'Only the leader can disband'); const gid = p.guildId;
  q.delMembers.run(gid); q.delGuild.run(gid);
  for (const o of G.players.values()) if (o.guildId === gid) { S.loadGuild(o); G.sendTo(o, { t: 'guild', guild: null }); G.sys(o, 'Your guild was disbanded'); o.known.clear(); }
};
S.guildKick = (p, name) => {
  if (p.guildRank !== 'leader') return G.sys(p, 'Only the leader can kick'); const u = q.userByName.get(clean(name, 14)); if (!u || u.id === p.uid) return;
  const m = q.memberOf.get(u.id); if (!m || m.guild_id !== p.guildId) return; q.delMember.run(u.id);
  const o = G.players.get(u.id); if (o) { S.loadGuild(o); G.sendTo(o, { t: 'guild', guild: null }); G.sys(o, 'You were removed from the guild'); }
  guildRefresh(p.guildId);
};
S.guildPromote = (p, name) => {
  if (p.guildRank !== 'leader') return; const u = q.userByName.get(clean(name, 14)); if (!u) return; const m = q.memberOf.get(u.id);
  if (!m || m.guild_id !== p.guildId || m.rank === 'leader') return; q.setMember.run(u.id, p.guildId, m.rank === 'officer' ? 'member' : 'officer');
  const o = G.players.get(u.id); if (o) S.loadGuild(o); guildRefresh(p.guildId);
};

// ---- trading (both sides lock, then both confirm; swap is atomic)
const tradeView = (p) => { const o = G.players.get(p.trade.with); const view = (x) => ({ items: x.trade.items.map(uid => x.save.inv.find(i => i.uid === uid)).filter(Boolean), coins: x.trade.coins, locked: x.trade.locked, ok: x.trade.ok }); return { t: 'trade', with: o.name, mine: view(p), theirs: view(o) }; };
const tradeSync = (a, b) => { G.sendTo(a, tradeView(a)); G.sendTo(b, tradeView(b)); };
const tradeCancel = (p, why) => { if (!p.trade) return; const o = G.players.get(p.trade.with); p.trade = null; G.sendTo(p, { t: 'trade', end: true, why }); if (o && o.trade) { o.trade = null; G.sendTo(o, { t: 'trade', end: true, why }); } };
S.tradeRequest = (p, name) => {
  const o = byName(name); if (!o || o === p) return G.sys(p, 'Player not online'); if (p.trade || o.trade) return G.sys(p, 'Already trading');
  if (p.inst !== o.inst || p.inst.pvp || Math.hypot(p.x - o.x, p.z - o.z) > 15) return G.sys(p, 'Must be near each other in the world');
  o.tradeInvite = { from: p.uid, at: Date.now() }; G.sendTo(o, { t: 'invite', kind: 'trade', from: p.name }); G.sys(p, `Trade request sent to ${o.name}`);
};
S.tradeAccept = (p) => {
  const inv = p.tradeInvite; if (!inv || Date.now() - inv.at > 30000) return G.sys(p, 'No pending trade'); const o = G.players.get(inv.from); p.tradeInvite = null;
  if (!o || o.trade || p.trade) return G.sys(p, 'Trade unavailable');
  p.trade = { with: o.uid, items: [], coins: 0, locked: false, ok: false }; o.trade = { with: p.uid, items: [], coins: 0, locked: false, ok: false }; tradeSync(p, o);
};
S.tradeOffer = (p, msg) => {
  if (!p.trade) return; const o = G.players.get(p.trade.with); if (!o) return tradeCancel(p, 'Partner left');
  const items = (Array.isArray(msg.items) ? msg.items : []).map(Number).filter((v, i, a) => a.indexOf(v) === i).slice(0, 12);
  for (const uid of items) { const it = p.save.inv.find(i => i.uid === uid); if (!it || it.n > 1) { /* stacks traded whole */ } if (!it) return G.sys(p, 'Invalid item'); }
  const coins = Math.max(0, Math.min(p.save.coins, Math.floor(Number(msg.coins) || 0)));
  p.trade.items = items; p.trade.coins = coins; p.trade.locked = false; p.trade.ok = false; o.trade.locked = false; o.trade.ok = false; tradeSync(p, o);
};
S.tradeLock = (p) => { if (!p.trade) return; const o = G.players.get(p.trade.with); if (!o) return; p.trade.locked = true; tradeSync(p, o); };
S.tradeConfirm = (p) => {
  if (!p.trade) return; const o = G.players.get(p.trade.with); if (!o) return tradeCancel(p, 'Partner left');
  if (!(p.trade.locked && o.trade.locked)) return G.sys(p, 'Both players must lock their offers first');
  p.trade.ok = true; tradeSync(p, o);
  if (!(p.trade.ok && o.trade.ok)) return;
  // validate again & check space
  const give = (x) => x.trade.items.map(uid => x.save.inv.find(i => i.uid === uid));
  const A = give(p), B = give(o);
  if (A.includes(undefined) || B.includes(undefined) || p.save.coins < p.trade.coins || o.save.coins < o.trade.coins) return tradeCancel(p, 'Trade failed validation');
  if (p.save.inv.length - A.length + B.length > G.INV_MAX || o.save.inv.length - B.length + A.length > G.INV_MAX) return tradeCancel(p, 'Not enough inventory space');
  const mv = (from, to, items) => { for (const it of items) { from.save.inv.splice(from.save.inv.indexOf(it), 1); const ex = it.n ? to.save.inv.find(i => i.base === it.base && i.n) : null; if (ex) ex.n += it.n; else { it.uid = to.save.nextUid++; to.save.inv.push(it); } } };
  mv(p, o, A); mv(o, p, B);
  p.save.coins += o.trade.coins - p.trade.coins; o.save.coins += p.trade.coins - o.trade.coins;
  for (const x of [p, o]) { x.trade = null; G.sendTo(x, { t: 'trade', end: true, why: 'Trade complete!' }); G.sendTo(x, { t: 'inv', inv: x.save.inv, coins: x.save.coins }); G.savePlayer(x); }
};
S.tradeCancel = (p) => tradeCancel(p, 'Trade cancelled');

S.onLeave = (p) => { tradeCancel(p, 'Partner left'); S.partyLeave(p); G.arenaLeave(p); };
S.byName = byName;
G.social = S;
module.exports = S;
