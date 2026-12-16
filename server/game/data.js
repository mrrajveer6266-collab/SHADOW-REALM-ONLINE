// Static game data: zones, monsters, bosses, items, skills, quests, NPCs.
const WORLD = 220;                       // map half-size
const ZONES = [                          // checked in order; by distance/angle from origin
  { id: 'village', name: 'Hunter Village', lv: [1, 1],   safe: true },
  { id: 'forest',  name: 'Whispering Forest', lv: [1, 14] },
  { id: 'frost',   name: 'Frostfang Peaks',   lv: [15, 34] },
  { id: 'ember',   name: 'Ember Wastes',      lv: [35, 59] },
  { id: 'swamp',   name: 'Gloomveil Marsh',   lv: [60, 79] },
  { id: 'citadel', name: 'Shadow Citadel',    lv: [80, 100] },
];
function zoneAt(x, z) {
  const d = Math.hypot(x, z);
  if (d < 32) return ZONES[0];
  if (d > 150) return ZONES[5];
  const a = Math.atan2(z, x);                       // -pi..pi
  if (a >= -Math.PI / 2 && a < 0) return ZONES[1];  // NE-ish quadrant (x+, z-)
  if (a < -Math.PI / 2) return ZONES[2];            // x-, z-
  if (a >= Math.PI / 2) return ZONES[4];            // x-, z+
  return ZONES[3];                                  // x+, z+
}
// point inside a zone for spawning
function randomPointInZone(zid, rnd) {
  for (let i = 0; i < 60; i++) {
    const a = rnd() * Math.PI * 2, d = 36 + rnd() * 112;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (zoneAt(x, z).id === zid) return { x, z };
  }
  return { x: 60, z: -60 };
}

// ai: melee | charger | ranged | swarm | caster | tank
const M = (id, name, zone, lv, hp, dmg, speed, ai, color, size, xp) => ({ id, name, zone, lv, hp, dmg, speed, ai, color, size, xp });
const MONSTERS = {};
[
  // Whispering Forest
  M('slime',    'Jade Slime',        'forest', 1,  40,  4, 2.0, 'melee',   '#6bd66b', 0.9, 12),
  M('goblin',   'Thicket Goblin',    'forest', 3,  70,  7, 3.4, 'melee',   '#7fa84a', 1.0, 20),
  M('wolf',     'Mist Wolf',         'forest', 6,  110, 11, 5.2, 'charger', '#9aa3b5', 1.2, 34),
  M('sprite',   'Thorn Sprite',      'forest', 9,  90,  14, 3.0, 'ranged',  '#ff8ad8', 0.8, 42),
  M('treant',   'Elder Treant',      'forest', 12, 360, 20, 2.0, 'tank',    '#7a5a32', 2.0, 85),
  // Frostfang Peaks
  M('frostbat', 'Frost Bat',         'frost',  16, 220, 24, 5.5, 'swarm',   '#aee3ff', 0.8, 70),
  M('yeti',     'Snow Yeti',         'frost',  20, 640, 40, 3.2, 'melee',   '#f0f6ff', 1.9, 120),
  M('iceman',   'Glacier Archer',    'frost',  24, 420, 46, 3.0, 'ranged',  '#6ec6ff', 1.2, 135),
  M('wraith',   'Winter Wraith',     'frost',  28, 520, 58, 4.4, 'caster',  '#b7d8ff', 1.3, 160),
  M('mammoth',  'Tusk Mammoth',      'frost',  32, 1500, 75, 2.6, 'charger', '#c9b8a0', 2.6, 260),
  // Ember Wastes
  M('scorpion', 'Cinder Scorpion',   'ember',  36, 900, 90, 4.0, 'melee',   '#e0603a', 1.4, 210),
  M('imp',      'Magma Imp',         'ember',  41, 800, 105, 4.6, 'caster', '#ff7a2a', 1.0, 250),
  M('golem',    'Obsidian Golem',    'ember',  46, 2600, 130, 2.2, 'tank',  '#3a2f38', 2.4, 380),
  M('drake',    'Ash Drake',         'ember',  51, 2000, 150, 5.0, 'charger','#c23b3b', 2.0, 420),
  M('phoenix',  'Cinder Phoenix',    'ember',  56, 1800, 170, 5.4, 'ranged','#ffb13b', 1.5, 480),
  // Gloomveil Marsh
  M('toad',     'Bog Toad',          'swamp',  60, 3000, 190, 3.6, 'melee', '#5a8f4a', 1.6, 520),
  M('hag',      'Marsh Hag',         'swamp',  66, 2800, 230, 3.4, 'caster','#7a5aa8', 1.3, 600),
  M('hydra',    'Mire Hydra',        'swamp',  72, 6000, 280, 3.0, 'tank',  '#2f6a52', 2.8, 800),
  M('lurker',   'Gloom Lurker',      'swamp',  77, 4200, 320, 5.6, 'swarm', '#3a3a5a', 1.4, 880),
  // Shadow Citadel
  M('knight',   'Hollow Knight',     'citadel',82, 7000, 400, 4.0, 'melee', '#4a4a6a', 1.6, 1100),
  M('reaper',   'Void Reaper',       'citadel',88, 6500, 470, 5.5, 'charger','#6a2a8a',1.7, 1400),
  M('seer',     'Abyss Seer',        'citadel',94, 6000, 540, 3.4, 'caster','#a05cff', 1.4, 1700),
  M('colossus', 'Citadel Colossus',  'citadel',98, 14000, 620, 2.6, 'tank', '#2a2a40', 3.0, 2300),
] .forEach(m => { MONSTERS[m.id] = m; });

// Phase 2 world roster: additional original enemies across the existing regions.
[
  // Whispering Forest
  M('moss_stalker', 'Mossveil Stalker', 'forest', 4, 95, 9, 3.8, 'charger', '#557a4d', 1.1, 26),
  M('spore_oracle', 'Spore Oracle', 'forest', 8, 145, 16, 2.7, 'caster', '#a6c96b', 1.0, 48),
  M('briar_brute', 'Briarback Brute', 'forest', 13, 520, 27, 1.8, 'tank', '#6d5938', 2.2, 110),
  // Frostfang Peaks
  M('glacier_stalker', 'Glacier Stalker', 'frost', 18, 360, 34, 4.8, 'charger', '#8ecbe8', 1.2, 105),
  M('rime_shaman', 'Rime Shaman', 'frost', 26, 610, 62, 2.8, 'caster', '#8ebeff', 1.3, 175),
  M('frost_colossus', 'Frostbound Colossus', 'frost', 33, 2100, 88, 2.1, 'tank', '#b8d8e8', 2.8, 310),
  // Ember Wastes
  M('ash_reaver', 'Ashen Reaver', 'ember', 38, 1250, 108, 4.8, 'charger', '#bd4937', 1.5, 270),
  M('cinder_witch', 'Cinder Witch', 'ember', 49, 1900, 148, 2.9, 'caster', '#ff8c4b', 1.2, 390),
  M('basalt_behemoth', 'Basalt Behemoth', 'ember', 58, 3900, 205, 2.0, 'tank', '#51404a', 3.0, 590),
  // Gloomveil Marsh
  M('venom_crawler', 'Venomfen Crawler', 'swamp', 62, 3400, 210, 4.5, 'swarm', '#6d9b56', 1.2, 570),
  M('rot_speaker', 'Rotwood Speaker', 'swamp', 69, 5100, 255, 2.8, 'caster', '#8b6b9c', 1.5, 730),
  M('marsh_tyrant', 'Marshland Tyrant', 'swamp', 78, 8500, 350, 2.5, 'tank', '#416b56', 3.1, 980),
  // Shadow Citadel
  M('void_hound', 'Voidfang Hound', 'citadel', 83, 9200, 430, 5.8, 'charger', '#694b8c', 1.6, 1250),
  M('rift_cultist', 'Rift Cultist', 'citadel', 90, 8200, 510, 3.0, 'caster', '#9c63c9', 1.4, 1550),
  M('obsidian_guard', 'Obsidian Guard', 'citadel', 97, 18000, 680, 2.3, 'tank', '#39364f', 3.2, 2600),
].forEach(m => { MONSTERS[m.id] = m; });

// Bosses: pattern list used by server AI. phases by hp%.
const BOSSES = {
  gnarlroot:   { id: 'gnarlroot',   name: 'Gnarlroot the Ancient', lv: 10, hp: 3500,   dmg: 40,  speed: 2.4, color: '#4a7a3a', size: 3.5, xp: 600,   patterns: ['slam', 'summon', 'fan'] },
  glacira:     { id: 'glacira',     name: 'Glacira, Frost Queen',  lv: 30, hp: 18000,  dmg: 120, speed: 3.0, color: '#8fd4ff', size: 3.2, xp: 2500,  patterns: ['fan', 'slam', 'charge'] },
  pyrothrax:   { id: 'pyrothrax',   name: 'Pyrothrax the Burning', lv: 55, hp: 60000,  dmg: 260, speed: 3.4, color: '#ff4a1a', size: 4.0, xp: 7000,  patterns: ['charge', 'fan', 'slam', 'summon'] },
  mirelord:    { id: 'mirelord',    name: 'Mirelord Vorgath',      lv: 75, hp: 140000, dmg: 420, speed: 3.0, color: '#3f9a6a', size: 4.4, xp: 16000, patterns: ['slam', 'summon', 'fan'] },
  umbraxis:    { id: 'umbraxis',    name: 'Umbraxis, Shadow Sovereign', lv: 100, hp: 400000, dmg: 750, speed: 3.6, color: '#7a2aff', size: 5.0, xp: 50000, patterns: ['charge', 'fan', 'slam', 'summon'] },
  raidtitan:   { id: 'raidtitan',   name: 'Kharon, World Eater',   lv: 100, hp: 2500000, dmg: 900, speed: 2.8, color: '#ff2a6a', size: 6.5, xp: 120000, armySize: 10, patterns: ['slam', 'fan', 'charge', 'summon'] },
  // Phase 2 original regional bosses. Their armies are spawned by the server AI.
  thorn_matriarch: { id: 'thorn_matriarch', name: 'Vaelora, Thorn Matriarch', lv: 18, hp: 24000, dmg: 105, speed: 2.6, color: '#5e9a55', size: 4.2, xp: 3600, armySize: 5, patterns: ['slam', 'summon', 'fan'] },
  glacial_archon: { id: 'glacial_archon', name: 'Nivaryn, Glacial Archon', lv: 42, hp: 92000, dmg: 230, speed: 3.0, color: '#8edfff', size: 4.8, xp: 9800, armySize: 6, patterns: ['fan', 'charge', 'summon', 'slam'] },
  inferno_emperor: { id: 'inferno_emperor', name: 'Rhazakar, Inferno Emperor', lv: 68, hp: 260000, dmg: 390, speed: 3.3, color: '#ff6633', size: 5.2, xp: 28000, armySize: 8, patterns: ['charge', 'slam', 'fan', 'summon'] },
  abyssal_marshal: { id: 'abyssal_marshal', name: 'Vorthane, Abyssal Marshal', lv: 96, hp: 720000, dmg: 820, speed: 3.5, color: '#9b4cff', size: 5.8, xp: 82000, armySize: 10, patterns: ['summon', 'fan', 'charge', 'slam'] },
};

const RANKS = [['E', 1], ['D', 10], ['C', 25], ['B', 40], ['A', 60], ['S', 80], ['SS', 100]];
const rankOf = (lv) => { let r = 'E'; for (const [n, l] of RANKS) if (lv >= l) r = n; return r; };
const MAXLV = 100;
const xpNeed = (lv) => Math.round(60 + lv * 40 + Math.pow(lv, 2.35) * 3);

// ---- Skills ---- type: cone | aoe | proj | dash | buff | summon
// dmg = multiplier of attack power; reqLv, prereq (skill id), max ranks 5
const SKILLS = {
  // Sword (Blade Hunter)
  slash_wave:   { id: 'slash_wave', cls: 'blade', name: 'Crescent Wave', type: 'proj', dmg: 1.8, cd: 4, mp: 12, range: 14, reqLv: 1 },
  whirlwind:    { id: 'whirlwind',  cls: 'blade', name: 'Whirlwind',     type: 'aoe',  dmg: 2.2, cd: 7, mp: 20, radius: 5, reqLv: 5, prereq: 'slash_wave' },
  blade_rush:   { id: 'blade_rush', cls: 'blade', name: 'Blade Rush',    type: 'dash', dmg: 2.6, cd: 9, mp: 22, range: 9, reqLv: 12, prereq: 'whirlwind' },
  iron_will:    { id: 'iron_will',  cls: 'blade', name: 'Iron Will',     type: 'buff', buff: 'guard', dur: 8, cd: 20, mp: 25, reqLv: 18, prereq: 'blade_rush' },
  heaven_cleave:{ id: 'heaven_cleave', cls: 'blade', name: 'Heaven Cleaver (Ultimate)', type: 'cone', dmg: 9, cd: 60, mp: 60, range: 10, reqLv: 30, prereq: 'iron_will', ult: true },
  // Magic (Arcane Mage)
  fire_orb:     { id: 'fire_orb',   cls: 'mage', name: 'Fire Orb',       type: 'proj', dmg: 2.0, cd: 3, mp: 14, range: 22, reqLv: 1 },
  frost_nova:   { id: 'frost_nova', cls: 'mage', name: 'Frost Nova',     type: 'aoe',  dmg: 2.4, cd: 8, mp: 26, radius: 7, reqLv: 5, prereq: 'fire_orb', slow: true },
  arcane_blink: { id: 'arcane_blink', cls: 'mage', name: 'Arcane Blink', type: 'dash', dmg: 0, cd: 6, mp: 15, range: 12, reqLv: 12, prereq: 'frost_nova' },
  mana_shield:  { id: 'mana_shield', cls: 'mage', name: 'Mana Shield',   type: 'buff', buff: 'guard', dur: 8, cd: 22, mp: 30, reqLv: 18, prereq: 'arcane_blink' },
  meteor:       { id: 'meteor',     cls: 'mage', name: 'Starfall (Ultimate)', type: 'aoe', dmg: 10, cd: 60, mp: 80, radius: 11, reqLv: 30, prereq: 'mana_shield', ult: true },
  // Shadow (Shadow Rogue)
  shadow_dart:  { id: 'shadow_dart', cls: 'shadow', name: 'Shadow Darts', type: 'proj', dmg: 1.6, cd: 2.5, mp: 10, range: 16, reqLv: 1 },
  umbral_step:  { id: 'umbral_step', cls: 'shadow', name: 'Umbral Step', type: 'dash', dmg: 1.8, cd: 5, mp: 14, range: 10, reqLv: 5, prereq: 'shadow_dart' },
  void_slash:   { id: 'void_slash', cls: 'shadow', name: 'Void Slash',   type: 'cone', dmg: 3.0, cd: 8, mp: 22, range: 6, reqLv: 12, prereq: 'umbral_step' },
  shade_clone:  { id: 'shade_clone', cls: 'shadow', name: 'Shadow Veil', type: 'buff', buff: 'haste', dur: 8, cd: 20, mp: 25, reqLv: 18, prereq: 'void_slash' },
  shadow_sovereign: { id: 'shadow_sovereign', cls: 'shadow', name: 'Sovereign\'s Domain (Ultimate)', type: 'aoe', dmg: 9.5, cd: 60, mp: 70, radius: 9, reqLv: 30, prereq: 'shade_clone', ult: true },
};
const CLASSES = {
  blade:  { name: 'Blade Hunter', atkRange: 3.6, atkCd: 0.5,  baseStats: { str: 8, int: 3, agi: 5, vit: 8 }, weapon: 'sword' },
  mage:   { name: 'Arcane Mage',  atkRange: 12,  atkCd: 0.85, baseStats: { str: 3, int: 9, agi: 4, vit: 5 }, weapon: 'staff' },
  shadow: { name: 'Shadow Rogue', atkRange: 3.0, atkCd: 0.32, baseStats: { str: 5, int: 4, agi: 9, vit: 6 }, weapon: 'dagger' },
};

// ---- Items ----
const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
const RAR_MULT = [1, 1.25, 1.6, 2.1, 3];
const WEAPON_NAMES = { sword: ['Iron Blade', 'Steel Katana', 'Moonsteel Saber', 'Dragonfang Edge', 'Voidreaver'], staff: ['Oak Staff', 'Crystal Rod', 'Runed Scepter', 'Stormcaller', 'Astral Spire'], dagger: ['Iron Dirk', 'Night Fang', 'Viper Kris', 'Phantom Knives', 'Umbral Reapers'] };
const ARMOR_SLOTS = { head: 'Helm', body: 'Armor', hands: 'Gloves', feet: 'Boots' };
const ITEM_BASES = {};   // id -> {id,name,slot,cls,tier,rarity,reqLv,atk,def,hp}
function addGear() {
  const tiers = [1, 10, 22, 36, 50, 66, 82];
  for (let t = 0; t < tiers.length; t++) {
    const lv = tiers[t];
    for (const w of ['sword', 'staff', 'dagger']) {
      const r = Math.min(4, Math.floor(t * 0.7));
      const id = `w_${w}_${t}`;
      ITEM_BASES[id] = { id, slot: 'weapon', weapon: w, name: `${WEAPON_NAMES[w][Math.min(4, t)]}${t > 4 ? ' +' + (t - 4) : ''}`, reqLv: lv, atk: Math.round(8 + lv * 3.2 * RAR_MULT[r]), rarity: RARITIES[r], tier: t };
    }
    for (const [slot, nm] of Object.entries(ARMOR_SLOTS)) {
      const r = Math.min(4, Math.floor(t * 0.7));
      const id = `a_${slot}_${t}`;
      ITEM_BASES[id] = { id, slot, name: `${['Hunter', 'Ranger', 'Knight', 'Warden', 'Sentinel', 'Dread', 'Void'][t]} ${nm}`, reqLv: lv, def: Math.round((3 + lv * 1.4) * RAR_MULT[r] * (slot === 'body' ? 1.4 : 0.8)), hp: Math.round((10 + lv * 6) * RAR_MULT[r]), rarity: RARITIES[r], tier: t };
    }
  }
  // legendary drops (special)
  ITEM_BASES.w_legend_sword = { id: 'w_legend_sword', slot: 'weapon', weapon: 'sword', name: 'Eclipse Sovereign', reqLv: 40, atk: 420, rarity: 'legendary', tier: 9 };
  ITEM_BASES.w_legend_staff = { id: 'w_legend_staff', slot: 'weapon', weapon: 'staff', name: 'Heartstar Scepter', reqLv: 40, atk: 420, rarity: 'legendary', tier: 9 };
  ITEM_BASES.w_legend_dagger = { id: 'w_legend_dagger', slot: 'weapon', weapon: 'dagger', name: 'Fang of the Void', reqLv: 40, atk: 420, rarity: 'legendary', tier: 9 };
  // consumables & materials
  ITEM_BASES.hp_potion = { id: 'hp_potion', slot: 'use', name: 'Health Potion', heal: 0.4, price: 40, rarity: 'common', stack: true };
  ITEM_BASES.hp_potion_l = { id: 'hp_potion_l', slot: 'use', name: 'Greater Health Potion', heal: 1.0, price: 160, rarity: 'uncommon', stack: true };
  ITEM_BASES.mp_potion = { id: 'mp_potion', slot: 'use', name: 'Mana Potion', mana: 0.5, price: 40, rarity: 'common', stack: true };
  ITEM_BASES.upgrade_stone = { id: 'upgrade_stone', slot: 'mat', name: 'Upgrade Stone', price: 120, rarity: 'uncommon', stack: true };
  ITEM_BASES.monster_core = { id: 'monster_core', slot: 'mat', name: 'Monster Core', price: 15, rarity: 'common', stack: true };
}
addGear();
const SELL_MULT = { common: 1, uncommon: 2, rare: 5, epic: 14, legendary: 40 };
const gearTierFor = (lv) => { const t = [1, 10, 22, 36, 50, 66, 82]; let r = 0; for (let i = 0; i < t.length; i++) if (lv >= t[i]) r = i; return r; };

// ---- NPCs (village + outposts) ----
const NPCS = [
  { id: 'elder',   name: 'Elder Rin',        x: 0,    z: -8,  role: 'quest',   color: '#ffd76b', quests: ['q_first', 'q_slimes', 'q_goblins'] },
  { id: 'smith',   name: 'Smith Kaito',      x: -10,  z: 4,   role: 'smith',   color: '#ff8a4a' },
  { id: 'shop',    name: 'Merchant Mei',     x: 10,   z: 4,   role: 'shop',    color: '#7de0ff' },
  { id: 'guildm',  name: 'Guild Master Sora',x: 0,    z: 14,  role: 'guild',   color: '#b05cff' },
  { id: 'gatekeep',name: 'Gatekeeper Ryo',   x: 18,   z: -12, role: 'gates',   color: '#6cf0ff' },
  { id: 'arena',   name: 'Arena Master Daigo',x: -18, z: -12, role: 'arena',   color: '#ff4d6d' },
  { id: 'raidk',   name: 'Raid Warden Ayame',x: -18,  z: 14,  role: 'raid',    color: '#ff2a6a' },
  { id: 'scout1',  name: 'Scout Hana',       x: 70,   z: -60, role: 'quest',   color: '#9dffb0', quests: ['q_wolves', 'q_treant'] },
  { id: 'scout2',  name: 'Ranger Yuki',      x: -70,  z: -60, role: 'quest',   color: '#aee3ff', quests: ['q_frost', 'q_yeti'] },
  { id: 'scout3',  name: 'Pilgrim Ember',    x: 70,   z: 60,  role: 'quest',   color: '#ffb13b', quests: ['q_scorp'] },
];
// ---- Quests ---- kinds: kill (target monster id or 'any'), collect (item), talk
const QUESTS = {
  q_first:  { id: 'q_first',  name: 'First Steps',        desc: 'Defeat 5 monsters outside the village.', kind: 'kill', target: 'any', n: 5, xp: 80, coins: 100, items: [['hp_potion', 3]] },
  q_slimes: { id: 'q_slimes', name: 'Slime Trouble',      desc: 'Defeat 8 Jade Slimes.', kind: 'kill', target: 'slime', n: 8, xp: 150, coins: 150, items: [['mp_potion', 3]], req: 'q_first' },
  q_goblins:{ id: 'q_goblins',name: 'Goblin Raiders',     desc: 'Defeat 10 Thicket Goblins.', kind: 'kill', target: 'goblin', n: 10, xp: 300, coins: 250, items: [['upgrade_stone', 1]], req: 'q_slimes' },
  q_wolves: { id: 'q_wolves', name: 'Howls in the Mist',  desc: 'Defeat 10 Mist Wolves.', kind: 'kill', target: 'wolf', n: 10, xp: 700, coins: 500, items: [['hp_potion_l', 2]] },
  q_treant: { id: 'q_treant', name: 'Heart of the Grove', desc: 'Defeat 3 Elder Treants.', kind: 'kill', target: 'treant', n: 3, xp: 1500, coins: 900, items: [['upgrade_stone', 2]], req: 'q_wolves' },
  q_frost:  { id: 'q_frost',  name: 'Chill in the Air',   desc: 'Defeat 12 Frost Bats.', kind: 'kill', target: 'frostbat', n: 12, xp: 4000, coins: 2500, items: [['upgrade_stone', 2]] },
  q_yeti:   { id: 'q_yeti',   name: 'Abominable',         desc: 'Defeat 6 Snow Yetis.', kind: 'kill', target: 'yeti', n: 6, xp: 8000, coins: 4500, items: [['upgrade_stone', 3]], req: 'q_frost' },
  q_scorp:  { id: 'q_scorp',  name: 'Sting of the Wastes',desc: 'Defeat 10 Cinder Scorpions.', kind: 'kill', target: 'scorpion', n: 10, xp: 20000, coins: 12000, items: [['upgrade_stone', 4]] },
};
const DAILY_POOL = [
  { id: 'd_kill', name: 'Monster Hunter', desc: 'Defeat {n} monsters', kind: 'kill', target: 'any', n: 25, xp: 300, coins: 300 },
  { id: 'd_dungeon', name: 'Gate Clearer', desc: 'Clear {n} dungeon gate', kind: 'dungeon', n: 1, xp: 500, coins: 500 },
  { id: 'd_coins', name: 'Treasure Seeker', desc: 'Earn {n} coins', kind: 'coins', n: 500, xp: 250, coins: 250 },
  { id: 'd_boss', name: 'Boss Slayer', desc: 'Defeat {n} boss', kind: 'boss', n: 1, xp: 800, coins: 800 },
  { id: 'd_pvp', name: 'Arena Challenger', desc: 'Win {n} arena duel', kind: 'pvp', n: 1, xp: 400, coins: 400 },
];
// ---- Dungeon gates (world locations) ----
const GATES = [
  { id: 'g_forest', name: 'Gate of Roots',  x: 52, z: -52, boss: 'gnarlroot', baseLv: 8 },
  { id: 'g_frost',  name: 'Gate of Frost',  x: -60, z: -60, boss: 'glacira',  baseLv: 28 },
  { id: 'g_ember',  name: 'Gate of Embers', x: 60, z: 60,  boss: 'pyrothrax', baseLv: 52 },
  { id: 'g_swamp',  name: 'Gate of Mire',   x: -60, z: 60, boss: 'mirelord',  baseLv: 74 },
  { id: 'g_void',   name: 'Gate of the Void', x: 0, z: 118, boss: 'umbraxis', baseLv: 95 },
  { id: 'g_thornheart', name: 'Gate of Thornheart', x: 88, z: -88, boss: 'thorn_matriarch', baseLv: 16 },
  { id: 'g_glacial', name: 'Gate of the Glacial Crown', x: -112, z: -72, boss: 'glacial_archon', baseLv: 40 },
  { id: 'g_inferno', name: 'Gate of the Inferno Throne', x: 112, z: 82, boss: 'inferno_emperor', baseLv: 66 },
  { id: 'g_abyssal', name: 'Gate of the Abyssal Host', x: -92, z: 112, boss: 'abyssal_marshal', baseLv: 94 },
];

// Expansion catalogs: original class paths and dimensional companions.
const CLASS_PATHS = [
  ['blade','Blade Hunter','Sword DPS','Sword Adept','Blade Sovereign'],
  ['mage','Arcane Mage','Ranged Magic','Elemental Sage','Astral Archmage'],
  ['shadow','Shadow Rogue','Stealth DPS','Phantom Assassin','Void Reaper'],
  ['shield_guardian','Shield Guardian','Tank','Fortress Knight','Aegis Immortal'],
  ['berserker','Berserker','Bruiser','Warborn Ravager','Worldbreaker'],
  ['archer','Ranger','Ranged DPS','Windstalker','Starshot'],
  ['necromancer','Necromancer','Summoner','Gravecaller','Death Sovereign'],
  ['dragon_knight','Dragon Knight','Hybrid','Drake Warden','Elder Dragonlord'],
  ['paladin','Paladin','Support Tank','Radiant Templar','Solar Paragon'],
  ['battle_monk','Battle Monk','Melee Combo','Spirit Fist','Astral Martial Saint'],
  ['beast_master','Beast Master','Pet DPS','Primal Caller','Wildheart Monarch'],
  ['spellblade','Spellblade','Hybrid DPS','Runeblade','Arcane Duelist'],
  ['demon_hunter','Demon Hunter','Anti-demon DPS','Hellstriker','Abyss Bane'],
  ['lancer','Lancer','Reach DPS','Storm Spear','Heaven Piercer'],
  ['blood_knight','Blood Knight','Drain Tank','Crimson Vow','Sanguine Lord']
].map(([id,name,role,adv1,adv2])=>({id,name,role,advancement:[name,adv1,adv2],unlockLevel:id==='blade'||id==='mage'||id==='shadow'?1:15}));
const DIMENSIONS = [
  {id:'shadow',name:'Shadow Expanse',theme:'violet',unlockLevel:1},
  {id:'demon',name:'Demon Crucible',theme:'crimson',unlockLevel:10},
  {id:'beast',name:'Primal Wilds',theme:'emerald',unlockLevel:15},
  {id:'frost',name:'Frozen Beyond',theme:'ice',unlockLevel:25},
  {id:'dragon',name:'Elder Dragon Reach',theme:'ember',unlockLevel:40},
  {id:'celestial',name:'Celestial Archive',theme:'gold',unlockLevel:60},
  {id:'abyss',name:'Abyssal Rift',theme:'void',unlockLevel:80}
];
const SUMMONS = [
  {id:'shade_scout',name:'Shade Scout',dimension:'shadow',rarity:'common',role:'assassin',power:12,unlockLevel:1},
  {id:'gloom_guard',name:'Gloom Guard',dimension:'shadow',rarity:'rare',role:'tank',power:25,unlockLevel:8},
  {id:'ember_imp',name:'Ember Imp',dimension:'demon',rarity:'common',role:'caster',power:16,unlockLevel:10},
  {id:'hellfang',name:'Hellfang Hound',dimension:'demon',rarity:'epic',role:'charger',power:42,unlockLevel:20},
  {id:'thorn_stag',name:'Thorn Stag',dimension:'beast',rarity:'rare',role:'support',power:28,unlockLevel:15},
  {id:'frost_wisp',name:'Frost Wisp',dimension:'frost',rarity:'rare',role:'caster',power:34,unlockLevel:25},
  {id:'drake_whelp',name:'Drake Whelp',dimension:'dragon',rarity:'epic',role:'charger',power:58,unlockLevel:40},
  {id:'sun_warden',name:'Sun Warden',dimension:'celestial',rarity:'legendary',role:'tank',power:90,unlockLevel:60},
  {id:'abyss_knight',name:'Abyss Knight',dimension:'abyss',rarity:'legendary',role:'assassin',power:110,unlockLevel:80}
];

const DIFFS = { E: 1.0, D: 1.4, C: 1.9, B: 2.6, A: 3.5, S: 5.0 };   // multiplier on hp/dmg & loot
const COSTS = { upgrade: (plus) => 100 * (plus + 1) * (plus + 1) };
const UPGRADE_CHANCE = [1, 1, 0.9, 0.8, 0.7, 0.55, 0.45, 0.35, 0.25, 0.15];

module.exports = { CLASS_PATHS, DIMENSIONS, SUMMONS, WORLD, ZONES, zoneAt, randomPointInZone, MONSTERS, BOSSES, RANKS, rankOf, MAXLV, xpNeed, SKILLS, CLASSES,
  ITEM_BASES, RARITIES, RAR_MULT, SELL_MULT, gearTierFor, NPCS, QUESTS, DAILY_POOL, GATES, DIFFS, COSTS, UPGRADE_CHANCE };
