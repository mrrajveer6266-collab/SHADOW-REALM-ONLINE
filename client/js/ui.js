// All 2D UI: panels (inventory, skills, quests, map, profile, social, settings, NPC, trade), toasts, chat.
import { ZNAME, zoneAt } from './world3d.js';
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v); } for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k))); return e; };
const RCOL = ['c8c8d8', '6fe58a', '7aa8ff', 'c98aff', 'ffc25a'], RN = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'];

export function makeUI(ctx) {
  const { net, st, audio } = ctx; let cur = null, chatTab = 'global';
  const panel = $('panel'), body = $('pbody');
  const send = (o) => { audio.sfx('click'); net.send(o); };
  function toast(text, actions = [], ms = 5000) {
    const t = el('div', { class: 'toast' }, text, ...actions.map(a => el('button', { class: 'btn sm', onclick: () => { a.fn(); t.remove(); } }, a.label))); $('toasts').append(t); setTimeout(() => t.remove(), ms);
  }
  // ---------- item helpers
  const base = (it) => st.data.items[it.base];
  const statLine = (it) => { const b = base(it), m = (st.data.rarities.indexOf(b.rarity) >= 0 ? 1 : 1); const rm = [1, 1.25, 1.6, 2.1, 3], bi = st.data.rarities.indexOf(b.rarity), r = it.r ?? bi, f = rm[r] / rm[bi] * (1 + (it.plus || 0) * 0.12); const out = []; if (b.atk) out.push('ATK ' + Math.round(b.atk * f)); if (b.def) out.push('DEF ' + Math.round(b.def * f)); if (b.hp) out.push('HP ' + Math.round(b.hp * f)); if (b.heal) out.push('Heal ' + b.heal * 100 + '%'); if (b.mana) out.push('Mana ' + b.mana * 100 + '%'); return out.join(' · '); };
  function slotEl(it, onclick) {
    const b = base(it), r = it.r ?? st.data.rarities.indexOf(b.rarity);
    const s = el('div', { class: 'slot r' + r, onclick }, el('span', { class: 'col' + r }, b.name + (it.plus ? ' +' + it.plus : '')), it.n > 1 ? el('b', {}, it.n) : null);
    s.title = `${b.name}\n${RN[r]} · ${statLine(it)}${b.reqLv ? '\nReq Lv ' + b.reqLv : ''}`; return s;
  }
  const meRow = (k, v) => el('div', { class: 'row' }, el('span', {}, k), el('b', {}, v));
  function itemMenu(it) {
    const b = base(it); const bx = el('div', { class: 'card', style: 'margin-top:8px' }); const r = it.r ?? st.data.rarities.indexOf(b.rarity);
    bx.append(el('div', { class: 'col' + r, style: 'font-weight:800' }, b.name + (it.plus ? ' +' + it.plus : '') + ' - ' + RN[r]), el('div', {}, statLine(it) + (b.reqLv ? ` · Req Lv ${b.reqLv}` : '')));
    const row = el('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-top:8px' }); bx.append(row);
    if (b.slot === 'use') row.append(el('button', { class: 'btn sm', onclick: () => send({ t: 'use', uid: it.uid }) }, 'Use'));
    else if (b.reqLv) { row.append(el('button', { class: 'btn sm', onclick: () => { send({ t: 'equip', uid: it.uid }); } }, 'Equip'), el('button', { class: 'btn sm alt', onclick: () => send({ t: 'upgrade', uid: it.uid }) }, 'Upgrade (Smith)')); }
    row.append(el('button', { class: 'btn sm red', onclick: () => send({ t: 'sell', uid: it.uid }) }, 'Sell (Merchant)'));
    if (st.trade) row.append(el('button', { class: 'btn sm alt', onclick: () => addTradeItem(it.uid) }, 'Offer in trade'));
    return bx;
  }
  // ---------- panels
  const P = {};
  P.inv = () => {
    const wrap = el('div', { class: 'two' }); const left = el('div'), right = el('div'); wrap.append(left, right);
    left.append(el('div', { style: 'color:var(--gold);margin-bottom:6px' }, `Coins: ${st.coins}  ·  Items ${st.inv.length}/48`));
    const g = el('div', { class: 'grid' }); st.inv.forEach(it => g.append(slotEl(it, () => { right.querySelector('.det')?.remove(); const d = itemMenu(it); d.classList.add('det'); right.append(d); }))); left.append(g);
    right.append(el('h3', { style: 'margin:0 0 6px' }, 'Equipment'));
    for (const sl of ['weapon', 'head', 'body', 'hands', 'feet']) { const it = st.me.equip[sl]; right.append(el('div', { class: 'row' }, el('span', {}, sl.toUpperCase()), it ? el('span', { class: 'col' + (it.r ?? 0), style: 'cursor:pointer', onclick: () => send({ t: 'unequip', slot: sl }) }, base(it).name + (it.plus ? ' +' + it.plus : '') + '  ✕') : el('span', { style: 'opacity:.4' }, 'empty'))); }
    right.append(el('h3', { style: 'margin:10px 0 4px' }, 'Stats'), meRow('Attack', st.me.atk), meRow('Defense', st.me.def), meRow('Max HP', st.me.maxhp), meRow('Max MP', st.me.maxmp), meRow('Crit', Math.round(st.me.crit * 100) + '%'));
    return wrap;
  };
  P.skills = () => {
    const w = el('div'); const s = st.me;
    w.append(el('div', { class: 'row' }, el('b', {}, `Skill Points: ${s.skillPts}`), el('b', {}, `Stat Points: ${s.statPts}`)));
    const sr = el('div', { class: 'chips', style: 'margin:6px 0' });
    for (const k of ['str', 'int', 'agi', 'vit']) sr.append(el('div', { class: 'chip', onclick: () => send({ t: 'stat', k }) }, `${k.toUpperCase()} ${s.stats[k]} ${s.statPts ? '(+)' : ''}`));
    w.append(sr, el('div', { style: 'opacity:.7;font-size:11px;margin-bottom:6px' }, 'STR: blade power · INT: magic power & mana · AGI: crit/speed/rogue power · VIT: HP & defense'));
    Object.values(st.data.skills).filter(k => k.cls === s.cls).forEach((k, i) => {
      const r = s.skills[k.id] || 0, locked = (k.prereq && !s.skills[k.prereq]) || s.lv < k.reqLv;
      w.append(el('div', { class: 'sknode' + (locked && !r ? ' lock' : '') }, el('div', {}, el('b', {}, `[${i + 1}] ${k.name}`), el('div', { style: 'font-size:11px;opacity:.8' }, `${k.type.toUpperCase()} · ${k.dmg ? 'x' + (k.dmg * (1 + 0.2 * Math.max(0, r - 1))).toFixed(1) + ' dmg · ' : ''}CD ${k.cd}s · MP ${k.mp} · Lv ${k.reqLv}${k.prereq ? ' · needs ' + st.data.skills[k.prereq].name : ''}`)), el('div', { style: 'display:flex;gap:6px;align-items:center' }, el('span', {}, `Rank ${r}/5`), el('button', { class: 'btn sm', disabled: locked || r >= 5 || s.skillPts < 1, onclick: () => send({ t: 'skillup', id: k.id }) }, r ? 'Upgrade' : 'Learn'))));
    }); return w;
  };
  P.quests = () => {
    const w = el('div'); w.append(el('h3', { style: 'margin:0 0 6px' }, 'Daily Missions'));
    (st.daily || []).forEach((e, i) => { const d = e.def; const ready = e.prog >= d.n && !e.claimed; w.append(el('div', { class: 'row' }, el('div', {}, el('b', {}, d.name), el('div', { style: 'font-size:11px' }, d.desc.replace('{n}', d.n) + ` — ${e.prog}/${d.n}`)), el('button', { class: 'btn sm', disabled: !ready, onclick: () => send({ t: 'daily_claim', i }) }, e.claimed ? 'Claimed' : 'Claim'))); });
    w.append(el('h3', { style: 'margin:12px 0 6px' }, 'Quests'));
    const act = Object.entries(st.quests); if (!act.length) w.append(el('div', { style: 'opacity:.6' }, 'No quests yet. Talk to Elder Rin (village center) and the scouts in each zone. Press M for the map.'));
    for (const [id, q] of act) { const d = st.data.quests[id]; w.append(el('div', { class: 'row' }, el('div', {}, el('b', {}, d.name), el('div', { style: 'font-size:11px' }, d.desc + ` — ${q.prog}/${d.n}`), el('div', { class: 'pbar' }, el('i', { style: `width:${100 * q.prog / d.n}%` }))), q.state === 'done' ? el('button', { class: 'btn sm', onclick: () => send({ t: 'quest_claim', id }) }, 'Claim') : el('span', {}, q.state === 'claimed' ? '✔ Done' : 'Active'))); }
    return w;
  };
  P.summons = () => {
    const w = el('div');
    w.append(el('div', {class:'card'}, el('b',{},'🌀 Dimensional Summoning'), el('div',{style:'font-size:12px;opacity:.8;margin-top:4px'},'Open gates to recruit original companions. One free Dimensional Seal is included; more seals will be earned through future quest and boss reward integration.')));
    const tokens = st.me.summonTokens || 0; w.append(el('div',{class:'row'},el('b',{},`Dimensional Seals: ${tokens}`),el('span',{},`${(st.me.summons||[]).length}/30 companions`)));
    (st.data.dimensions||[]).forEach(d=>{ const locked=st.me.lv<d.unlockLevel; w.append(el('div',{class:'row'},el('div',{},el('b',{},d.name),el('div',{style:'font-size:11px;opacity:.7'},`Hunter Lv ${d.unlockLevel}+`)),el('button',{class:'btn sm',disabled:locked||tokens<1||((st.me.summons||[]).length>=30),onclick:()=>send({t:'summon',dimension:d.id})},locked?'Locked':'Summon'))); });
    w.append(el('h3',{style:'margin:12px 0 6px'},'Your Companions'));
    const owned=st.me.summons||[]; if(!owned.length) w.append(el('div',{style:'opacity:.7'},'No companions yet. Use your free seal at the Shadow Expanse.'));
    owned.forEach(o=>{const d=(st.data.summons||[]).find(x=>x.id===o.id); if(!d)return; w.append(el('div',{class:'row'},el('div',{},el('b',{},d.name),el('div',{style:'font-size:11px;opacity:.7'},`${d.rarity} · ${d.role} · Power ${d.power} · Lv ${o.level}`)),el('button',{class:'btn sm',disabled:st.me.activeSummon===o.uid,onclick:()=>send({t:'summon_equip',uid:o.uid})},st.me.activeSummon===o.uid?'Active':'Set Active')));});
    return w;
  };
  P.map = () => {
    const c = el('canvas', { id: 'mapC', width: 640, height: 640 }); setTimeout(() => drawMap(c), 0); return c;
  };
  function drawMap(c, small) {
    const g = c.getContext('2d'), W = c.width, sc = small ? W / 170 : W / 470, cx = small ? W / 2 - st.px * sc : W / 2, cz = small ? W / 2 - st.pz * sc : W / 2;
    const X = (x) => cx + x * sc, Y = (z) => cz + z * sc; g.clearRect(0, 0, W, W);
    if (small) { g.save(); g.beginPath(); g.arc(W / 2, W / 2, W / 2, 0, 7); g.clip(); }
    const COL = { forest: '#3f9a58', frost: '#cfe4ff', ember: '#c98a4a', swamp: '#3f6a4c', citadel: '#3a3558', village: '#8fdc8a' };
    const step = small ? 6 : 8; for (let x = -230; x < 230; x += step) for (let z = -230; z < 230; z += step) { g.fillStyle = COL[zoneAt(x + step / 2, z + step / 2)]; g.fillRect(X(x), Y(z), step * sc + 1, step * sc + 1); }
    if (!st.inst) { g.font = (small ? 9 : 14) + 'px sans-serif'; g.textAlign = 'center';
      for (const n of st.data.npcs) { g.fillStyle = n.color; g.beginPath(); g.arc(X(n.x), Y(n.z), small ? 2 : 5, 0, 7); g.fill(); if (!small) { g.fillStyle = '#fff'; g.fillText(n.name.split(' ').pop(), X(n.x), Y(n.z) - 8); } }
      for (const gt of st.data.gates) { g.fillStyle = '#6cf0ff'; g.fillRect(X(gt.x) - 4, Y(gt.z) - 4, 8, 8); if (!small) { g.fillStyle = '#fff'; g.fillText(gt.name, X(gt.x), Y(gt.z) - 8); } }
      if (!small) { g.fillStyle = '#fff'; for (const z of Object.keys(ZNAME)) { const p = { village: [0, 0], forest: [80, -80], frost: [-80, -80], ember: [80, 80], swamp: [-80, 80], citadel: [0, 175] }[z]; g.fillText(ZNAME[z], X(p[0]), Y(p[1])); } } }
    for (const [uid, m] of Object.entries(st.partyPos || {})) { g.fillStyle = '#7dffb0'; g.beginPath(); g.arc(X(m.x), Y(m.z), small ? 3 : 5, 0, 7); g.fill(); }
    g.fillStyle = '#ff4d6d'; g.beginPath(); g.arc(X(st.px), Y(st.pz), small ? 4 : 6, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
    if (small) g.restore();
  }
  P.profile = () => {
    const m = st.profile || st.me; const w = el('div');
    w.append(el('div', { style: 'font-size:22px;font-weight:900' }, `${m.name}  `, el('span', { style: 'color:var(--gold)' }, `Rank ${m.rank}`)), el('div', { style: 'opacity:.8;margin-bottom:8px' }, `${st.data.classes[m.cls].name} · Level ${m.lv}${m.guild ? ' · <' + m.guild + '>' : ''}`),
      meRow('XP', `${m.xp}/${m.xpn}`), meRow('Monsters defeated', m.kills), meRow('Arena wins', m.pvpWins), meRow('Arena rating', m.rating), meRow('Attack / Defense', `${m.atk} / ${m.def}`), meRow('HP / MP', `${m.maxhp} / ${m.maxmp}`),
      el('h3', {}, 'Hunter Ranks'), el('div', { style: 'font-size:12px;opacity:.8' }, 'E (Lv1) · D (10) · C (25) · B (40) · A (60) · S (80) · SS (100)'));
    const f = el('div', { style: 'display:flex;gap:6px;margin-top:10px' }); const inp = el('input', { type: 'text', placeholder: 'Look up online player...', maxlength: 14 }); f.append(inp, el('button', { class: 'btn sm', onclick: () => { net.send({ t: 'profile', name: inp.value }); } }, 'View')); w.append(f); return w;
  };
  P.settings = () => {
    const w = el('div'), s = st.settings; const sl = (label, key, min, max, step, fn) => { const i = el('input', { type: 'range', min, max, step, value: s[key], oninput: () => { s[key] = +i.value; fn && fn(); save(); } }); return el('div', { class: 'row' }, el('span', {}, label), i); };
    w.append(sl('Music volume', 'music', 0, 1, 0.05, () => audio.setVol(s.music, s.sfx)), sl('Effects volume', 'sfx', 0, 1, 0.05, () => audio.setVol(s.music, s.sfx)), sl('Camera sensitivity', 'sens', 0.3, 2, 0.1));
    w.append(el('div', { class: 'row' }, el('span', {}, 'Graphics quality (low-end Android: Low)'), el('select', { onchange: (e) => { s.quality = e.target.value; save(); ctx.applyQuality(); toast('Quality: ' + s.quality); } }, ...['low', 'medium', 'high'].map(q => el('option', { value: q, selected: s.quality === q }, q)))));
    w.append(el('div', { class: 'row' }, el('span', {}, 'Show FPS'), el('input', { type: 'checkbox', checked: s.fps, onchange: (e) => { s.fps = e.target.checked; save(); } })));
    w.append(el('div', { class: 'row' }, el('button', { class: 'btn alt', onclick: () => { net.send({ t: 'save' }); toast('Progress saved'); } }, 'Save now'), el('button', { class: 'btn red', onclick: () => { localStorage.removeItem('sr_token'); location.reload(); } }, 'Log out')));
    return w;
  };
  const save = () => { try { localStorage.setItem('sr_settings', JSON.stringify(st.settings)); } catch {} };
  P.social = () => {
    const w = el('div'); const mk = (ph, btn, fn) => { const i = el('input', { type: 'text', placeholder: ph, maxlength: 16 }); return el('div', { style: 'display:flex;gap:6px;margin:6px 0' }, i, el('button', { class: 'btn sm', onclick: () => { fn(i.value); i.value = ''; } }, btn)); };
    w.append(el('h3', { style: 'margin:0' }, 'Party'));
    if (st.party) { w.append(...st.party.members.map(m => el('div', { class: 'row' }, el('span', {}, `${m.uid === st.party.leader ? '👑 ' : ''}${m.name} Lv${m.lv}`), st.party.leader === st.id && m.uid !== st.id ? el('button', { class: 'btn sm red', onclick: () => send({ t: 'party_kick', name: m.name }) }, 'Kick') : null)), el('button', { class: 'btn sm alt', onclick: () => send({ t: 'party_leave' }) }, 'Leave party')); }
    w.append(mk('Invite player to party', 'Invite', (n) => send({ t: 'party_invite', name: n })));
    w.append(el('h3', {}, 'Friends'), mk('Add friend (name)', 'Add', (n) => send({ t: 'friend_add', name: n })));
    (st.friends || []).forEach(f => w.append(el('div', { class: 'row' }, el('span', {}, `${f.online ? '🟢' : '⚫'} ${f.name} ${f.lv ? 'Lv' + f.lv : ''} ${f.status !== 'friend' ? '(' + f.status + ')' : ''}`), el('div', { style: 'display:flex;gap:4px' }, f.status === 'incoming' ? el('button', { class: 'btn sm', onclick: () => send({ t: 'friend_add', name: f.name }) }, 'Accept') : null, f.online ? el('button', { class: 'btn sm alt', onclick: () => { ctx.startDM(f.name); } }, 'DM') : null, f.online ? el('button', { class: 'btn sm alt', onclick: () => send({ t: 'party_invite', name: f.name }) }, 'Party') : null, f.online ? el('button', { class: 'btn sm alt', onclick: () => send({ t: 'trade_request', name: f.name }) }, 'Trade') : null, el('button', { class: 'btn sm red', onclick: () => send({ t: 'friend_remove', name: f.name }) }, '✕')))));
    w.append(el('h3', {}, 'Guild'));
    if (st.guild) { w.append(el('div', { style: 'font-weight:800' }, `<${st.guild.name}> — you are ${st.guild.rank}`), ...st.guild.members.map(m => el('div', { class: 'row' }, el('span', {}, `${m.online ? '🟢' : '⚫'} ${m.name} (${m.rank})`), st.guild.rank === 'leader' && m.rank !== 'leader' ? el('div', { style: 'display:flex;gap:4px' }, el('button', { class: 'btn sm alt', onclick: () => send({ t: 'guild_promote', name: m.name }) }, m.rank === 'officer' ? 'Demote' : 'Promote'), el('button', { class: 'btn sm red', onclick: () => send({ t: 'guild_kick', name: m.name }) }, 'Kick')) : null)), st.guild.rank !== 'member' ? mk('Invite to guild', 'Invite', (n) => send({ t: 'guild_invite', name: n })) : null, el('button', { class: 'btn sm alt', onclick: () => send({ t: 'guild_leave' }) }, 'Leave guild'), st.guild.rank === 'leader' ? el('button', { class: 'btn sm red', onclick: () => send({ t: 'guild_disband' }) }, 'Disband') : null); }
    else w.append(el('div', { style: 'opacity:.7;font-size:12px' }, 'No guild. Create one at Guild Master Sora in the village (500 coins).'));
    return w;
  };
  const TITLES = { summons: '🌀 Dimensional Summoning', inv: '🎒 Inventory', skills: '✨ Skills & Stats', quests: '📜 Quests & Daily Missions', map: '🗺 World Map', profile: '👤 Hunter Profile', settings: '⚙ Settings', social: '👥 Social', npc: 'NPC', trade: '🤝 Trade' };
  function open(name, force) {
    if (cur === name && !force) return close(); cur = name; if (name === 'profile' && !force) st.profile = null;
    $('ptitle').textContent = name === 'npc' ? st.npc.name : TITLES[name]; body.replaceChildren(P[name]()); panel.classList.add('on'); audio.sfx('click');
    if (name === 'social') { net.send({ t: 'friends' }); net.send({ t: 'guild_info' }); }
    if (name === 'summons') net.send({ t: 'summon_list' });
  }
  function close() { cur = null; panel.classList.remove('on'); }
  function refresh() { if (cur && cur !== 'map') { const sc = body.scrollTop; body.replaceChildren(P[cur]()); body.scrollTop = sc; } }
  $('pclose').onclick = () => { if (cur === 'trade') net.send({ t: 'trade_cancel' }); close(); };
  document.querySelectorAll('#quickBtns button').forEach(b => b.onclick = () => open(b.dataset.p));

  // ---------- NPC dialogs
  P.npc = () => {
    const n = st.npc, w = el('div'); const line = (t) => w.append(el('div', { style: 'margin:6px 0;opacity:.85' }, t));
    if (n.role === 'quest') { line('"Hunter, the realm needs you."'); n.quests.forEach(q => w.append(el('div', { class: 'row' }, el('div', {}, el('b', {}, q.name), el('div', { style: 'font-size:11px' }, `${q.desc}  Reward: ${q.xp} XP, ${q.coins} coins`)), q.state === 'available' ? el('button', { class: 'btn sm', onclick: () => { send({ t: 'quest_accept', id: q.id }); setTimeout(() => net.send({ t: 'npc', id: n.id }), 250); } }, 'Accept') : q.state === 'done' ? el('button', { class: 'btn sm', onclick: () => { send({ t: 'quest_claim', id: q.id }); setTimeout(() => net.send({ t: 'npc', id: n.id }), 250); } }, 'Claim') : el('span', { style: 'opacity:.6' }, q.state === 'locked' ? '🔒 Finish prior quest' : q.state === 'claimed' ? '✔ Complete' : `${q.prog}/${q.n}`)))); }
    if (n.role === 'shop') { line('Potions, stones, and gear for coins. You can sell items from your inventory (🎒) while near me.'); n.shop.forEach(s => w.append(el('div', { class: 'row' }, el('span', {}, `${s.name} — ${s.price}c`), el('div', { style: 'display:flex;gap:4px' }, [1, 5, 20].map(k => el('button', { class: 'btn sm', onclick: () => send({ t: 'buy', id: s.id, n: k }) }, '×' + k)))))); w.append(el('button', { class: 'btn alt', onclick: () => open('inv') }, 'Open inventory to sell')); }
    if (n.role === 'smith') { line('Bring me gear (🎒 → select item → Upgrade). Each + adds 12% stats. Costs coins and Upgrade Stones; higher levels can fail.'); const chance = st.data.upgradeChance; w.append(el('div', { style: 'font-size:12px' }, 'Success chance by level: ' + chance.map((c, i) => `+${i + 1}:${Math.round(c * 100)}%`).join(' '))); w.append(el('button', { class: 'btn', onclick: () => open('inv') }, 'Open inventory')); }
    if (n.role === 'guild') { line('Found a guild for 500 coins, then invite friends.'); if (!st.guild) { const i = el('input', { type: 'text', maxlength: 16, placeholder: 'Guild name' }); w.append(i, el('button', { class: 'btn', onclick: () => send({ t: 'guild_create', name: i.value }) }, 'Create guild (500c)')); } else w.append(el('button', { class: 'btn', onclick: () => open('social') }, 'Open guild')); }
    if (n.role === 'gates') { line('Gates lead to dungeons. Walk to a gate portal (see map) and press E there. Choose difficulty & mode:'); w.append(...gatePicker()); }
    if (n.role === 'arena') { line('Duels are 1v1. Winner earns coins, XP and rating.'); w.append(el('div', { style: 'display:flex;gap:8px' }, el('button', { class: 'btn', onclick: () => { send({ t: 'arena' }); toast('Queued for arena'); close(); } }, 'Queue for duel'), el('button', { class: 'btn alt', onclick: () => send({ t: 'arena', on: false }) }, 'Leave queue'))); }
    if (n.role === 'raid') { line('World boss Kharon awaits. Up to 12 hunters, Lv30+. Everyone who deals damage gets loot.'); w.append(el('button', { class: 'btn', onclick: () => { send({ t: 'raid' }); close(); } }, 'Join Raid')); }
    return w;
  };
  function gatePicker() {
    const gates = st.data.gates, near = gates.find(g => Math.hypot(g.x - st.px, g.z - st.pz) < 8); const out = [];
    gates.forEach(g => out.push(el('div', { class: 'row' }, el('span', {}, `${g.name} (Lv ${g.baseLv - 6}+) ${st.data.bosses[g.boss].name}`), el('span', { style: 'opacity:.6' }, `at ${Math.round(g.x)}, ${Math.round(g.z)}`))));
    if (near) out.push(gateDiff(near)); return out;
  }
  function gateDiff(g) { const w = el('div', { class: 'card', style: 'margin-top:8px' }, el('b', {}, `Enter ${g.name}`)); const row = el('div', { class: 'chips', style: 'margin-top:6px' }); let party = false; const pb = el('div', { class: 'chip', onclick: () => { party = !party; pb.classList.toggle('sel', party); } }, st.party ? 'Bring party' : 'Solo'); if (st.party) pb.classList.add('sel'), party = true; w.append(pb); Object.keys(st.data.diffs).forEach(d => row.append(el('div', { class: 'chip', onclick: () => { send({ t: 'gate', id: g.id, diff: d, party }); close(); } }, `${d} ×${st.data.diffs[d]}`))); w.append(row); return w; }
  function openNpc(n) { st.npc = n; cur = null; open('npc', true); }
  function gateMenu(g) { st.npc = { name: g.name, role: 'gates' }; cur = 'npc'; $('ptitle').textContent = g.name; body.replaceChildren(el('div', {}, el('div', { style: 'margin-bottom:6px' }, 'Boss: ' + st.data.bosses[g.boss].name + ' · requires Lv ' + (g.baseLv - 6)), gateDiff(g))); panel.classList.add('on'); }

  // ---------- trade
  function addTradeItem(uid) { const t = st.trade; if (!t) return; if (!t.offer.includes(uid)) t.offer.push(uid); sendOffer(); }
  function sendOffer() { net.send({ t: 'trade_offer', items: st.trade.offer, coins: st.trade.coins || 0 }); }
  P.trade = () => {
    const t = st.trade, w = el('div'); if (!t.view) { w.append('Waiting...'); return w; }
    const side = (name, v, mine) => { const d = el('div', { class: 'card' }, el('b', {}, name + (v.locked ? ' 🔒' : '') + (v.ok ? ' ✔' : ''))); const g = el('div', { class: 'grid', style: 'margin-top:6px' }); v.items.forEach(it => g.append(slotEl(it, mine ? () => { t.offer = t.offer.filter(u => u !== it.uid); sendOffer(); } : () => {}))); d.append(g, el('div', {}, 'Coins: ' + v.coins)); return d; };
    w.append(el('div', { class: 'two' }, side('You', t.view.mine, true), side(t.view.with, t.view.theirs, false)));
    const ci = el('input', { type: 'text', placeholder: 'Coins to offer', value: t.coins || '' }); w.append(el('div', { style: 'display:flex;gap:6px;margin-top:8px' }, ci, el('button', { class: 'btn sm', onclick: () => { t.coins = Math.max(0, parseInt(ci.value) || 0); sendOffer(); } }, 'Set coins')));
    w.append(el('div', { style: 'margin:8px 0;font-size:12px;opacity:.8' }, 'Open 🎒 Inventory → select an item → "Offer in trade". Then both Lock, then both Confirm.'), el('div', { style: 'display:flex;gap:6px' }, el('button', { class: 'btn', onclick: () => send({ t: 'trade_lock' }) }, 'Lock offer'), el('button', { class: 'btn', onclick: () => send({ t: 'trade_confirm' }) }, 'Confirm'), el('button', { class: 'btn red', onclick: () => send({ t: 'trade_cancel' }) }, 'Cancel')), el('div', { style: 'margin-top:10px' }, 'Your inventory:'));
    const g = el('div', { class: 'grid', style: 'margin-top:6px' }); st.inv.forEach(it => g.append(slotEl(it, () => addTradeItem(it.uid)))); w.append(g); return w;
  };

  // ---------- chat
  const log = $('log'); const chatBuf = [];
  function addChat(m) {
    chatBuf.push(m); if (chatBuf.length > 60) chatBuf.shift(); renderChat();
    if (m.ch === 'whisper' && m.from) toast(`✉ ${m.from}: ${m.msg}`, [{ label: 'Reply', fn: () => ctx.startDM(m.from) }], 6000);
  }
  function renderChat() {
    log.replaceChildren(); chatBuf.filter(m => chatTab === 'global' || m.ch === chatTab || m.ch === 'sys').slice(-8).forEach(m => {
      const tag = m.ch === 'sys' ? '★ ' : m.ch === 'whisper' ? (m.from ? `[From ${m.from}] ` : `[To ${m.to}] `) : `${m.ch !== 'global' ? '[' + m.ch + '] ' : ''}${m.name} [${m.lv}]: `;
      log.append(el('div', { class: 'c-' + m.ch }, tag + m.msg));
    });
  }
  document.querySelectorAll('#chatTabs span').forEach(s => s.onclick = () => { chatTab = s.dataset.c; document.querySelectorAll('#chatTabs span').forEach(x => x.classList.toggle('sel', x === s)); renderChat(); });
  const ci = $('chatIn');
  function focusChat(prefix = '') { ci.style.display = 'block'; ci.value = prefix; ci.focus(); }
  ci.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { sendChat(); } if (e.key === 'Escape') { ci.blur(); ci.style.display = 'none'; } });
  ci.addEventListener('blur', () => { if (!ci.value) ci.style.display = 'none'; });
  function sendChat() {
    const v = ci.value.trim(); ci.value = ''; ci.blur(); ci.style.display = 'none'; if (!v) return;
    let mm; if ((mm = v.match(/^\/w\s+(\S+)\s+(.+)/i))) net.send({ t: 'chat', ch: 'whisper', to: mm[1], text: mm[2] });
    else if (v.startsWith('/p ')) net.send({ t: 'chat', ch: 'party', text: v.slice(3) }); else if (v.startsWith('/g ')) net.send({ t: 'chat', ch: 'guild', text: v.slice(3) });
    else net.send({ t: 'chat', ch: chatTab === 'party' || chatTab === 'guild' ? chatTab : 'global', text: v });
  }
  ctx.startDM = (name) => { close(); focusChat(`/w ${name} `); };
  return { open, close, refresh, toast, addChat, focusChat, openNpc, gateMenu, drawMap, get cur() { return cur; }, P, gatePicker };
}
