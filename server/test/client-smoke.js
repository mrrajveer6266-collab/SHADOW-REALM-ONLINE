// Headless-browser smoke test of the real client against the real server.
// three.js can't be downloaded in some sandboxes, so a stub engine is injected: this validates UI, networking, HUD and game logic wiring (not pixels).
const os = require('os'), path = require('path');
process.env.DB_FILE = path.join(os.tmpdir(), 'sr-smoke-' + process.pid + '.db'); process.env.AUTH_SECRET = 's';
const { server, G } = require('../index');
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const STUB = `
const mk = () => new Proxy(function(){}, { get(t, p) { if (p === Symbol.toPrimitive) return () => 0; if (p === 'then') return undefined; if (p === 'userData') return t.__ud || (t.__ud = new Proxy({}, { get(o, k) { return k in o ? o[k] : (k === 'parts' || k === 'weapon' || k === 'body' || k === 'mark' ? mk() : 0); }, set(o, k, v) { o[k] = v; return true; } })); if (p === 'position' || p === 'scale' || p === 'rotation' || p === 'attributes' || p === 'children') return t['__' + String(p)] || (t['__' + String(p)] = mk()); return (t.__p && p in t.__p) ? t.__p[p] : mk(); }, set(t, p, v) { (t.__p ||= {})[p] = v; return true; }, apply() { return mk(); }, construct() { return mk(); } });
export default new Proxy({}, { get: (t, p) => p === 'then' ? undefined : p === 'WebGLRenderer' ? function () { return { setPixelRatio() {}, setSize() {}, render() {}, shadowMap: {} }; } : mk() });
`;
(async () => {
  await new Promise(r => server.listen(0, r)); const port = server.address().port;
  const br = await chromium.launch(); const pg = await br.newPage({ viewport: { width: 900, height: 500 } }); const errs = [];
  pg.on('pageerror', e => errs.push('PAGEERR ' + e.message)); pg.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  await pg.route('**/vendor/three.module.js', r => r.fulfill({ contentType: 'text/javascript', body: STUB }));
  await pg.route('https://**', r => r.abort());
  await pg.goto('http://127.0.0.1:' + port + '/'); await pg.waitForSelector('#auth.on', { timeout: 8000 }).catch(async (e) => { console.log('LOADMSG:', await pg.textContent('#loadMsg')); console.log(errs.join('\n')); throw e; }); console.log('PASS auth screen shown after boot');
  await pg.fill('#aName', 'SmokeUser'); await pg.fill('#aPw', 'secret12'); await pg.click('#aReg');
  await pg.waitForSelector('#create.on', { timeout: 5000 }); console.log('PASS registered -> character creation screen');
  console.log('PASS creation options:', await pg.$$eval('#cRight .chip', e => e.length), 'chips');
  await pg.click('#cLeft .chip >> nth=1'); await pg.click('#cGo'); await pg.waitForSelector('#hud', { state: 'visible', timeout: 6000 }); console.log('PASS entered world, HUD visible');
  await pg.waitForTimeout(600); console.log('PASS HUD name:', await pg.textContent('#pName'));
  for (const [sel, title] of [['inv', 'Inventory'], ['skills', 'Skills'], ['quests', 'Quests'], ['map', 'World Map'], ['social', 'Social'], ['profile', 'Profile'], ['settings', 'Settings']]) { await pg.click(`#quickBtns [data-p=${sel}]`); await pg.waitForTimeout(150); const t = await pg.textContent('#ptitle'); console.log(t.includes(title) ? 'PASS' : 'FAIL', 'panel', sel, '->', t); await pg.click('#pclose'); }
  await pg.keyboard.press('Enter'); await pg.keyboard.type('hello realm'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(500); const log = await pg.textContent('#log'); console.log(log.includes('hello realm') ? 'PASS' : 'FAIL', 'chat round-trip via server');
  const p = [...G.players.values()][0]; const x0 = p.x; await pg.keyboard.down('KeyD'); await pg.waitForTimeout(800); await pg.keyboard.up('KeyD'); await pg.waitForTimeout(200); console.log(Math.abs(p.x - x0) + Math.abs(p.z) > 2 ? 'PASS' : 'FAIL', `keyboard movement reached server (moved ${(p.x - x0).toFixed(1)},${p.z.toFixed(1)})`);
  p.x = 0; p.z = -6; await pg.waitForTimeout(300); await pg.keyboard.press('KeyE'); await pg.waitForSelector('#panel.on', { timeout: 3000 }); console.log('PASS NPC dialog opened with E:', await pg.textContent('#ptitle'));
  await pg.click('#pbody .btn >> nth=0'); await pg.waitForTimeout(500); console.log(Object.keys(p.save.quests).length ? 'PASS' : 'FAIL', 'quest accepted from NPC UI'); await pg.click('#pclose');
  await pg.waitForTimeout(500); await pg.keyboard.press('Escape'); p.x = 40; p.z = -40; p.mp = p.maxmp; console.log('panel open?', await pg.evaluate(() => document.getElementById('panel').classList.contains('on'))); await pg.keyboard.press('Space'); await pg.keyboard.press('Digit1'); await pg.keyboard.press('ShiftLeft'); await pg.waitForTimeout(400); console.log(p.lastAtk > 0 && (p.cds.slash_wave || p.cds.fire_orb || p.cds.shadow_dart) && p.cds.dodge ? 'PASS' : 'FAIL', 'attack/skill/dodge keys reach server', JSON.stringify({ atk: p.lastAtk > 0, cds: Object.keys(p.cds) }));
  console.log('skill buttons:', await pg.$$eval('#skBtns .ab', e => e.length));
  console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'PASS no JS errors'); await br.close(); G.stop(); process.exit(errs.length ? 1 : 0);
})().catch(e => { console.error('SMOKE CRASH', e); process.exit(2); });
