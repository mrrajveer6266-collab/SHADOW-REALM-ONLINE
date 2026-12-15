# ⚔️ SHADOW REALM — 3D Anime Open-World MMORPG (v2)

Original anime-style (cel-shaded + outlines) multiplayer RPG for **Android (APK/AAB) and PC browsers**.
सर्वर में **कोई बाहरी package नहीं** (सिर्फ़ Node 22 — अपना WebSocket + Node का built-in SQLite), इसलिए Termux में भी `npm install` के बिना चलता है।

## चलाने का तरीका (Termux)
```bash
pkg update -y && pkg install -y nodejs unzip      # Node 22+ चाहिए: node -v
unzip shadow-realm.zip && cd shadow-realm
bash scripts/vendor-three.sh                      # एक बार: 3D engine local कॉपी (वरना CDN से लोड होगा)
npm start                                         # http://localhost:3000
```
ब्राउज़र खोलो → Create Account → Hunter बनाओ → खेलो। दूसरे फोन/PC से उसी WiFi पर `http://<फोन-IP>:3000` खोलो और साथ खेलो।

Tests: `npm test` (60 server checks, real WebSocket bots) और `node --no-warnings server/test/client-smoke.js` (browser UI flow).

## दुनिया के लिए ऑनलाइन (Deploy)
- **Render / Railway / Fly / कोई भी VPS**: repo push करो → `render.yaml` या `Dockerfile` use करो। **ज़रूरी:** database (SQLite फ़ाइल `DB_FILE`) persistent disk पर रखो, नहीं तो redeploy पर सबका progress मिट जाएगा। Free tier पर disk नहीं मिलता।
- env: `AUTH_SECRET` (लंबा random string), `DB_FILE`, `PORT`.
- HTTPS ज़रूरी है (WebSocket अपने-आप `wss://` बनेगा)।
- एक सर्वर process ~सैकड़ों players के लिए ठीक; इससे ज़्यादा के लिए zones को अलग processes में बाँटना होगा (नीचे Roadmap)।

## Android APK / AAB
1. `capacitor.config.json` में `server.url` को अपने deploy किए HTTPS सर्वर से बदलो।
2. GitHub पर push करो → **Actions → Build Android → Run workflow**।
3. Artifacts में `app-debug.apk` (सीधे install) और `app-release.aab` मिलेगा। Play Store के लिए AAB को अपनी keystore से sign करो (Google Play Console: App signing)।
4. Termux में सीधे Android SDK/Gradle से build करना भारी है; GitHub Actions वाला रास्ता recommended है।
> App एक native shell है जो आपके सर्वर की गेम-साइट लोड करता है, इसलिए गेम update करने पर APK दोबारा बनाने की ज़रूरत नहीं।

## कंट्रोल
PC: WASD चलना · Space/क्लिक attack · 1-5 skills · Shift dodge · Q/राइट-क्लिक block · E बात/gate · I inventory · K skills · L quests · M map · O social · P profile · Enter chat (`/w नाम msg`, `/p`, `/g`) · माउस ड्रैग = कैमरा, स्क्रोल = zoom।
Mobile: जॉयस्टिक, ⚔, 5 skill बटन (उल्टा-चाँद arc), DODGE, BLOCK, TALK/GATE बटन, स्क्रीन ड्रैग = कैमरा। Auto-aim नज़दीकी दुश्मन पर।

## Structure
```
server/index.js        HTTP + WebSocket protocol, rate-limit, NPC/shop/smith/quests handlers
server/lib/ws.js       RFC6455 WebSocket server (no deps)     server/lib/db.js   SQLite (node:sqlite)
server/lib/auth.js     scrypt passwords, HMAC tokens, brute-force limiter
server/game/data.js    zones, 23 monsters, 6 bosses, 57 items, 15 skills, quests, NPCs, gates
server/game/world.js   authoritative sim: movement, combat, AI, loot, XP, dungeons, arena, raid
server/game/social.js  chat, DM, friends, party, guild, trading
server/test/           bot-test.js (multiplayer+DB) · client-smoke.js (UI)
client/js/             main.js (loop/input/fx) · models.js (characters/monsters) · world3d.js (world/day-night/weather) · ui.js (panels) · audio.js · net.js
```

## ✅ क्या पूरा है और टेस्ट हुआ (server: 60/60 bot checks पास)
| Feature | Status |
|---|---|
| Register/login (scrypt, signed tokens, rate-limit), persistent SQLite saves | ✅ tested |
| Server-authoritative movement (client सिर्फ़ direction भेजता है), speed clamp, cooldowns, input validation | ✅ tested |
| Sword/magic/shadow classes, combo attack, 5 skills each + ultimate, dash, dodge i-frames, block+stamina | ✅ tested |
| 23 monster types (5 AI patterns: melee/charger/ranged/caster/tank/swarm), 6 bosses with telegraphed patterns, rare (3×) & legendary (8×) variants, drops | ✅ tested (kill/loot/XP) |
| Levels 1–100, XP curve, ranks E–SS, stat points, skill tree w/ prerequisites | ✅ tested |
| Inventory 48 slots, equip, shop buy/sell, blacksmith +1…+10 (risky), potions | ✅ tested |
| 8 quests with chain unlocks + 3 random daily missions/day | ✅ tested |
| Dungeon gates ×5, difficulty E–S, solo or party, 3 waves + boss, loot, time limit | ✅ tested |
| PvP 1v1 arena (queue, countdown, rating), Raid world boss (12 players, contribution loot) | ✅ tested |
| Global/party/guild chat, whispers, friends (DB), party (4), guild (DB, ranks), secure trading | ✅ tested |
| Day/night cycle, per-zone weather, 6 zones + village/citadel structures, minimap/world map | ✅ UI loads & runs (stub-engine browser test) |
| Character creator: 8 presets, 2 body types, 8 hairstyles, 6 faces, 8 outfits, colours; procedural animations; synthesized music/SFX; settings; auto-quality for low-end | ✅ code runs; **visuals not yet seen by me** |

## ⚠️ अभी पूरा नहीं / ईमानदार सीमाएँ
- **3D visuals मैं यहाँ देख नहीं पाया**: sandbox में three.js download blocked था, इसलिए रेंडरिंग असली GPU पर टेस्ट नहीं हुई (UI, network, game logic टेस्ट हुए)। पहली बार चलाने पर रंग/पैमाने/कैमरा tweak करने पड़ सकते हैं। असली फोन पर Android performance भी मापी नहीं गई।
- **Art असली artist-quality नहीं**: सब models procedural primitives हैं (placeholder-grade anime look)। असली बेहतरीन characters/monsters के लिए Blender/VRoid `.glb` models + GLTFLoader जोड़ना अगला बड़ा कदम है।
- कोई collision (पेड़/इमारतें walk-through हैं), terrain सिर्फ़ ऊँचाई से दिखता है; monsters terrain पर नहीं चढ़ते-उतरते (flat server logic)।
- Weather सिर्फ़ visual है; mail/auction house/guild bank/guild wars नहीं हैं; PvP सिर्फ़ 1v1।
- Anti-cheat बुनियादी है (authoritative sim + clamps + rate-limit); पैसे वाली economy से पहले ऑडिट करो। पासवर्ड reset/email नहीं है।
- Scaling: सारा world एक process में है (single-server)। हज़ारों concurrent के लिए sharding/Redis चाहिए।
- Android release signing/AdMob/Play Billing जोड़े नहीं गए (Capacitor plugins से जुड़ेंगे)।
- Audio original synthesized है पर बहुत simple।

## आगे के stages (सुझाव)
1. असली फोन पर चलाकर visuals/performance tune (draw calls, instancing, LOD)  2. `.glb` anime models + animations  3. collision/navmesh  4. Monetization (rewarded ads, cosmetics shop, battle pass)  5. Mail/auction, guild features, seasonal events  6. Sharding + Postgres.

## कानूनी
सभी नाम, characters, monsters, कहानी ओरिजिनल हैं; किसी मौजूदा anime (Overlord/Solo Leveling आदि) के असली नाम/characters/assets मत जोड़ना। Chat moderation (report/mute) Play Store के लिए ज़रूरी है — अभी नहीं है।

## 🌀 Ultimate Expansion – Phase 1 (implemented)
- Added an original 15-path class advancement catalogue (the current playable combat engine still uses the 3 fully implemented base classes: Blade Hunter, Arcane Mage, Shadow Rogue; other paths are progression designs, not yet selectable combat classes).
- Added 7 dimensional regions and 9 original summon companions with level gates and rarity weights.
- Every new character starts with 1 free Dimensional Seal. The Summoning panel (🌀) lets players summon from unlocked dimensions, stores companions in the persistent player save, supports selecting an active companion, and caps the collection at 30.
- Summon outcomes and currency are validated server-side. This first phase stores and displays the companion collection; companion 3D battle-follow AI, combat abilities, and additional seal reward sources are future work.
- The expansion does not yet add real-money purchases or a monetization checkout. Do not sell paid currency until billing, refund handling, anti-fraud, and platform compliance are implemented and audited.
