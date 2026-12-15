// Open world: terrain, zones, villages, city, forests, mountains, day/night, weather, instance arenas.
export function zoneAt(x, z) {
  const d = Math.hypot(x, z);
  if (d < 32) return 'village'; if (d > 150) return 'citadel';
  const a = Math.atan2(z, x);
  if (a >= -Math.PI / 2 && a < 0) return 'forest'; if (a < -Math.PI / 2) return 'frost'; if (a >= Math.PI / 2) return 'swamp'; return 'ember';
}
const ZCOL = { village: 0x8fdc8a, forest: 0x56c26e, frost: 0xe6f1ff, ember: 0xd9a05a, swamp: 0x4f7a58, citadel: 0x4a4466 };
export const ZNAME = { village: 'Hunter Village', forest: 'Whispering Forest', frost: 'Frostfang Peaks', ember: 'Ember Wastes', swamp: 'Gloomveil Marsh', citadel: 'Shadow Citadel' };
function noise(x, z) { return Math.sin(x * 0.07) * Math.cos(z * 0.06) + Math.sin(x * 0.17 + z * 0.11) * 0.4; }
export function height(x, z) {
  const d = Math.hypot(x, z); if (d < 36) return 0;
  const k = Math.min(1, (d - 36) / 20), zn = zoneAt(x, z); let h = noise(x, z) * 1.2;
  if (zn === 'frost') h = h * 3 + 3; else if (zn === 'ember') h *= 1.5; else if (zn === 'swamp') h = h * 0.4 - 0.5; else if (zn === 'citadel') h = h * 0.8;
  return h * k;
}

export function makeWorld(THREE, M, S) {
  const root = new THREE.Group(), world = new THREE.Group(); root.add(world);
  const W = 230, seg = S.low ? 70 : 120;
  // terrain with vertex colours per zone (blended)
  const geo = new THREE.PlaneGeometry(W * 2, W * 2, seg, seg); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i); pos.setY(i, height(x, z));
    c.setHex(ZCOL[zoneAt(x, z)]); const d = Math.hypot(x, z);
    if (d < 36 && d > 20) c.lerp(new THREE.Color(0xc8a878), 0.4);
    const n = (noise(x * 2.1, z * 2.1) * 0.5 + 0.5) * 0.12; c.offsetHSL(0, 0, n - 0.06);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: M.toon(0xffffff).gradientMap })); ground.receiveShadow = true; world.add(ground);
  // seeded RNG
  let seed = 1337; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const inst = (geoI, mat, n, fn) => { const im = new THREE.InstancedMesh(geoI, mat, n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(); for (let i = 0; i < n; i++) { const r = fn(i); p.set(r.x, r.y, r.z); e.set(0, r.ry || 0, 0); q.setFromEuler(e); s.set(r.sx || 1, r.sy || r.sx || 1, r.sz || r.sx || 1); m.compose(p, q, s); im.setMatrixAt(i, m); if (r.c !== undefined) im.setColorAt(i, new THREE.Color(r.c)); } im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; world.add(im); return im; };
  const pt = (zone, min = 36, max = 148) => { for (let i = 0; i < 40; i++) { const a = rnd() * 6.283, d = min + rnd() * (max - min), x = Math.cos(a) * d, z = Math.sin(a) * d; if (zoneAt(x, z) === zone) return { x, z }; } return { x: 60, z: -60 }; };
  const nT = S.low ? 90 : 220, mw = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: M.toon(0xffffff).gradientMap });
  // forest: trunks + sakura/green crowns
  const trunk = new THREE.CylinderGeometry(0.35, 0.5, 3, 6), crown = new THREE.IcosahedronGeometry(2.2, 0);
  const treePts = Array.from({ length: nT }, () => pt('forest')); 
  inst(trunk, mw.clone(), nT, (i) => ({ x: treePts[i].x, y: height(treePts[i].x, treePts[i].z) + 1.5, z: treePts[i].z, c: 0x7a4b2a, sx: 0.8 + rnd() * 0.6 }));
  inst(crown, mw.clone(), nT, (i) => ({ x: treePts[i].x, y: height(treePts[i].x, treePts[i].z) + 4.2, z: treePts[i].z, c: i % 3 ? 0xffa6c9 : 0x4fbf6a, sx: 0.8 + rnd() * 0.7, ry: rnd() * 6 }));
  // frost: pine trees + mountains
  const pine = new THREE.ConeGeometry(1.8, 5, 6), nP = S.low ? 40 : 90, pp = Array.from({ length: nP }, () => pt('frost'));
  inst(pine, mw.clone(), nP, (i) => ({ x: pp[i].x, y: height(pp[i].x, pp[i].z) + 2.8, z: pp[i].z, c: 0x3a8a7a, sx: 0.8 + rnd() * 0.8 }));
  const mount = new THREE.ConeGeometry(14, 30, 5), nM = 26;
  inst(mount, mw.clone(), nM, (i) => { const a = i / nM * 6.283, d = 195 + rnd() * 25; return { x: Math.cos(a) * d, y: 11, z: Math.sin(a) * d, c: zoneAt(Math.cos(a) * d, Math.sin(a) * d) === 'frost' ? 0xdfeaff : 0x6a5f8a, sx: 0.8 + rnd() * 0.9, sy: 0.8 + rnd() * 0.9, ry: rnd() * 6 }; });
  const nm2 = 14, mp2 = Array.from({ length: nm2 }, () => pt('frost', 60, 140));
  inst(new THREE.ConeGeometry(9, 18, 5), mw.clone(), nm2, (i) => ({ x: mp2[i].x, y: height(mp2[i].x, mp2[i].z) + 7, z: mp2[i].z, c: 0xeaf3ff, sx: 0.8 + rnd() * 0.6 }));
  // ember: rocks/spires ; swamp: mushrooms/dead trees ; citadel: crystals
  const rocks = new THREE.DodecahedronGeometry(1.6), rp = Array.from({ length: S.low ? 30 : 70 }, () => pt('ember'));
  inst(rocks, mw.clone(), rp.length, (i) => ({ x: rp[i].x, y: height(rp[i].x, rp[i].z) + 0.8, z: rp[i].z, c: i % 4 ? 0x9a5a3a : 0xff6a2a, sx: 0.6 + rnd() * 1.8, sy: 0.6 + rnd() * 2.5, ry: rnd() * 6 }));
  const mush = new THREE.SphereGeometry(1.2, 8, 6, 0, 6.283, 0, 1.5), sp = Array.from({ length: S.low ? 30 : 70 }, () => pt('swamp'));
  inst(mush, mw.clone(), sp.length, (i) => ({ x: sp[i].x, y: height(sp[i].x, sp[i].z) + 1, z: sp[i].z, c: i % 3 ? 0x8a5aa8 : 0x5ad0a0, sx: 0.8 + rnd() * 1.6 }));
  inst(new THREE.CylinderGeometry(0.12, 0.3, 6, 5), mw.clone(), sp.length, (i) => ({ x: sp[i].x + 3, y: height(sp[i].x, sp[i].z) + 3, z: sp[i].z + 2, c: 0x3a3a3a }));
  const cr = new THREE.OctahedronGeometry(1.6), cp = Array.from({ length: S.low ? 20 : 45 }, () => pt('citadel', 150, 215));
  inst(cr, mw.clone(), cp.length, (i) => ({ x: cp[i].x, y: 2.5, z: cp[i].z, c: i % 2 ? 0xa05cff : 0x6c8cff, sx: 0.7 + rnd(), sy: 1.5 + rnd() * 2.5, ry: rnd() * 6 }));
  // village: houses, wall, well, fountain
  const house = new THREE.BoxGeometry(5, 3.4, 5), roof = new THREE.ConeGeometry(4.4, 2.4, 4), nH = 9;
  const hp = Array.from({ length: nH }, (_, i) => { const a = i / nH * 6.283 + 0.3, d = 26 + (i % 2) * 2; return { x: Math.cos(a) * d, z: Math.sin(a) * d, a }; });
  inst(house, mw.clone(), nH, (i) => ({ x: hp[i].x, y: 1.7, z: hp[i].z, c: [0xf3e2c2, 0xe9d3b0, 0xf8ead0][i % 3], ry: -hp[i].a }));
  inst(roof, mw.clone(), nH, (i) => ({ x: hp[i].x, y: 4.6, z: hp[i].z, c: [0xd84a5a, 0x4a6ad8, 0xd88a3a][i % 3], ry: -hp[i].a + Math.PI / 4 }));
  const fountain = M.part(new THREE.CylinderGeometry(3, 3.4, 0.9, 16), 0xb8c8e8, { pos: [0, 0.45, 0] }); const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.6, 3, 8), M.glow(0x6cf0ff, 0.6)); jet.position.y = 2; fountain.add(jet); world.add(fountain);
  // Shadow Citadel: wall ring of towers (city on the rim)
  const tw = new THREE.CylinderGeometry(3, 3.6, 16, 8), tcap = new THREE.ConeGeometry(4, 5, 8), wall = new THREE.BoxGeometry(12, 8, 2), nTw = 20;
  inst(tw, mw.clone(), nTw, (i) => { const a = i / nTw * 6.283; return { x: Math.cos(a) * 158, y: 8, z: Math.sin(a) * 158, c: 0x3a3558 }; });
  inst(tcap, mw.clone(), nTw, (i) => { const a = i / nTw * 6.283; return { x: Math.cos(a) * 158, y: 18.5, z: Math.sin(a) * 158, c: 0x8a2ad8 }; });
  inst(wall, mw.clone(), nTw, (i) => { const a = (i + 0.5) / nTw * 6.283; return { x: Math.cos(a) * 158, y: 4, z: Math.sin(a) * 158, ry: -a + Math.PI / 2, sx: 1.9, c: 0x2a2640 }; });
  // gates (portals) & npc beacons are added by main using data
  const portals = [];
  function addPortal(x, z, color) { const g = new THREE.Group(); const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.25, 8, 28), M.glow(color)); ring.position.y = 3; g.add(ring); const disc = new THREE.Mesh(new THREE.CircleGeometry(2.4, 24), M.glow(color, 0.35)); disc.position.y = 3; g.add(disc); g.position.set(x, height(x, z), z); g.rotation.y = Math.atan2(-x, -z); world.add(g); portals.push(g); return g; }

  // ---------- instance arenas ----------
  const arena = new THREE.Group(); arena.visible = false; root.add(arena); const arenaFloor = new THREE.Mesh(new THREE.CircleGeometry(60, 40), new THREE.MeshToonMaterial({ color: 0x3a3060, gradientMap: M.toon(0xffffff).gradientMap })); arenaFloor.rotation.x = -Math.PI / 2; arenaFloor.position.y = 0.02; arena.add(arenaFloor);
  const ringM = new THREE.Mesh(new THREE.TorusGeometry(44, 0.5, 6, 64), M.glow(0xb05cff)); ringM.rotation.x = Math.PI / 2; ringM.position.y = 0.4; arena.add(ringM);
  const pillars = []; for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283, p = M.part(new THREE.CylinderGeometry(1.2, 1.6, 14, 6), 0x2a2448, { pos: [Math.cos(a) * 48, 7, Math.sin(a) * 48] }); const top = new THREE.Mesh(new THREE.OctahedronGeometry(1), M.glow(0xb05cff)); top.position.y = 8; p.add(top); arena.add(p); pillars.push(top); }
  function setArena(on, type) { world.visible = !on; arena.visible = on; const col = type === 'pvp' ? 0xff4d6d : type === 'raid' ? 0xff2a6a : 0xb05cff; ringM.material.color.setHex(col); pillars.forEach(p => p.material.color.setHex(col)); arenaFloor.material.color.setHex(type === 'pvp' ? 0x4a2a40 : type === 'raid' ? 0x3a1a2a : 0x2a3060); }

  // ---------- sky / lights ----------
  const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 16, 10), new THREE.MeshBasicMaterial({ color: 0x8fb8ff, side: THREE.BackSide, fog: false })); root.add(sky);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x7a85c0, 1.0), sun = new THREE.DirectionalLight(0xfff0d0, 1.5); root.add(hemi, sun, sun.target);
  sun.castShadow = !S.low; sun.shadow.mapSize.set(1024, 1024); const sc = sun.shadow.camera; sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.far = 200;
  const stars = new THREE.Points((() => { const g = new THREE.BufferGeometry(), a = []; for (let i = 0; i < 300; i++) { const u = Math.random() * 6.283, v = Math.random() * 1.4, r = 400; a.push(Math.cos(u) * Math.cos(v) * r, Math.sin(v) * r + 20, Math.sin(u) * Math.cos(v) * r); } g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); return g; })(), new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false })); root.add(stars);
  const moon = new THREE.Mesh(new THREE.SphereGeometry(14, 12, 10), new THREE.MeshBasicMaterial({ color: 0xeef4ff, fog: false })); root.add(moon);
  const sunM = new THREE.Mesh(new THREE.SphereGeometry(18, 12, 10), new THREE.MeshBasicMaterial({ color: 0xfff0a0, fog: false })); root.add(sunM);
  // ---------- weather particles ----------
  const NP = S.low ? 250 : 600, wg = new THREE.BufferGeometry(), wp = new Float32Array(NP * 3); for (let i = 0; i < NP; i++) { wp[i * 3] = (Math.random() - .5) * 60; wp[i * 3 + 1] = Math.random() * 30; wp[i * 3 + 2] = (Math.random() - .5) * 60; }
  wg.setAttribute('position', new THREE.BufferAttribute(wp, 3)); const wm = new THREE.PointsMaterial({ color: 0xaad4ff, size: 0.18, transparent: true, opacity: 0.8, depthWrite: false }); const wx = new THREE.Points(wg, wm); wx.frustumCulled = false; root.add(wx);
  const C = (h) => new THREE.Color(h);
  const SKY = [[0, C(0x070a1e)], [0.2, C(0x2a2a6a)], [0.27, C(0xff9a6a)], [0.35, C(0x8fb8ff)], [0.65, C(0x8fb8ff)], [0.73, C(0xff8a5a)], [0.8, C(0x2a2060)], [1, C(0x070a1e)]];
  const skyAt = (t) => { for (let i = 0; i < SKY.length - 1; i++) if (t <= SKY[i + 1][0]) { const k = (t - SKY[i][0]) / (SKY[i + 1][0] - SKY[i][0]); return SKY[i][1].clone().lerp(SKY[i + 1][1], k); } return SKY[0][1].clone(); };
  let flash = 0, wType = 'clear';
  function updateEnv(env, zone, camPos, dt, inInst, now) {
    const t = env.time, ang = (t - 0.25) * 6.283, day = Math.max(0, Math.sin(ang)), night = 1 - Math.min(1, day * 2.5);
    const sk = inInst ? C(0x1a1038) : skyAt(t); wType = inInst ? 'clear' : (env.weather[zone] || 'clear');
    const grey = { rain: 0.4, storm: 0.6, fog: 0.5, snow: 0.25, blizzard: 0.55, ashfall: 0.3, clear: 0 }[wType] || 0;
    sk.lerp(C(0x707890).multiplyScalar(Math.max(0.2, 1 - night * 0.8)), grey); sky.material.color.copy(sk); S.scene.background = sk; S.scene.fog.color.copy(sk);
    S.scene.fog.near = (wType === 'fog' || wType === 'blizzard' ? 8 : 40) * (S.low ? 0.8 : 1); S.scene.fog.far = (wType === 'fog' ? 70 : wType === 'blizzard' ? 55 : 170) * (S.low ? 0.75 : 1);
    sun.position.set(camPos.x + Math.cos(ang) * 80, Math.sin(ang) * 80 + 6, camPos.z + 30); sun.target.position.set(camPos.x, 0, camPos.z); sun.intensity = inInst ? 0.7 : 0.15 + day * 1.5 * (1 - grey * 0.5); sun.color.set(day < 0.3 ? 0xff9a6a : 0xfff0d0);
    hemi.intensity = inInst ? 0.8 : 0.35 + day * 0.8; hemi.color.copy(night > 0.5 ? C(0x6a78ff) : C(0xffffff));
    stars.material.opacity = inInst ? 0.9 : Math.max(0, night * 1.2 - 0.2); moon.visible = !inInst; sunM.visible = !inInst;
    sunM.position.set(camPos.x + Math.cos(ang) * 380, Math.sin(ang) * 380, camPos.z); moon.position.set(camPos.x - Math.cos(ang) * 380, -Math.sin(ang) * 380, camPos.z); stars.position.set(camPos.x, 0, camPos.z); sky.position.set(camPos.x, 0, camPos.z);
    // weather particles
    const on = ['rain', 'storm', 'snow', 'blizzard', 'ashfall'].includes(wType); wx.visible = on; if (on) {
      const fallSp = { rain: 30, storm: 38, snow: 3.5, blizzard: 9, ashfall: 2.5 }[wType], drift = { blizzard: 14, storm: 8, snow: 1.2, ashfall: 2 }[wType] || 0;
      wm.color.setHex({ rain: 0x9fc8ff, storm: 0x9fc8ff, snow: 0xffffff, blizzard: 0xffffff, ashfall: 0xff8a3a }[wType]); wm.size = (wType === 'rain' || wType === 'storm') ? 0.12 : 0.26;
      const a = wg.attributes.position; for (let i = 0; i < NP; i++) { let y = a.getY(i) - fallSp * dt, x = a.getX(i) + drift * dt; if (y < 0) y += 30; if (x > 30) x -= 60; a.setY(i, y); a.setX(i, x); } a.needsUpdate = true; wx.position.set(camPos.x, camPos.y - 8, camPos.z);
    }
    if (wType === 'storm' || (wType === 'rain' && Math.random() < 0.0005)) { if (Math.random() < 0.004) flash = 1; } flash = Math.max(0, flash - dt * 4); if (flash > 0) { hemi.intensity += flash * 2; sk.lerp(C(0xffffff), flash * 0.6); S.scene.background = sk; }
    return { day, night, wType };
  }
  function animate(t) { for (const p of portals) { p.children[0].rotation.z = t; p.children[1].scale.setScalar(1 + Math.sin(t * 3) * 0.05); } jet.scale.y = 1 + Math.sin(t * 4) * 0.2; pillars.forEach((p, i) => { p.rotation.y = t + i; p.position.y = 8 + Math.sin(t * 2 + i) * 0.4; }); }
  return { root, world, arena, ground, height, setArena, updateEnv, addPortal, animate, zoneAt };
}
