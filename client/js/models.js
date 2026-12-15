// Procedural anime-style (cel-shaded + outlined) models. All original designs, no external assets.
export function makeModels(THREE) {
  const grad = new THREE.DataTexture(new Uint8Array([60, 60, 60, 255, 150, 150, 150, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
  grad.minFilter = grad.magFilter = THREE.NearestFilter; grad.needsUpdate = true;
  const matCache = new Map();
  const toon = (c) => { const k = typeof c === 'number' ? c : String(c); let m = matCache.get(k); if (!m) { m = new THREE.MeshToonMaterial({ color: c, gradientMap: grad }); matCache.set(k, m); } return m; };
  const glow = (c, o = 1) => new THREE.MeshBasicMaterial({ color: c, transparent: o < 1, opacity: o });
  const outMat = new THREE.MeshBasicMaterial({ color: 0x0d0a1e, side: THREE.BackSide });
  const quality = { outline: true };
  function part(geo, color, o = {}) {
    const g = new THREE.Group();
    const m = new THREE.Mesh(geo, o.mat || toon(color)); m.castShadow = !!o.shadow; g.add(m);
    if (quality.outline && !o.noOutline) { const ol = new THREE.Mesh(geo, outMat); ol.scale.setScalar(o.ol || 1.07); g.add(ol); }
    if (o.pos) g.position.set(...o.pos); if (o.rot) g.rotation.set(...o.rot); if (o.scale) g.scale.set(...o.scale);
    return g;
  }
  const SKIN = ['#ffe0c8', '#f5c9a0', '#d9a070', '#b57a4a', '#8a5a36', '#e8d8ff'];
  const PRESETS = [
    { name: 'Kaien', cls: 'blade', look: { gender: 0, hair: 0, face: 0, outfit: 0, skin: 1, hairColor: '#ff3b3b', outfitColor: '#c9283e' } },
    { name: 'Mira', cls: 'mage', look: { gender: 1, hair: 3, face: 1, outfit: 1, skin: 0, hairColor: '#6c8cff', outfitColor: '#3a56c8' } },
    { name: 'Ren', cls: 'shadow', look: { gender: 0, hair: 5, face: 2, outfit: 2, skin: 2, hairColor: '#22183a', outfitColor: '#5b2aa8' } },
    { name: 'Sora', cls: 'blade', look: { gender: 1, hair: 4, face: 3, outfit: 3, skin: 0, hairColor: '#ffd76b', outfitColor: '#e08a1a' } },
    { name: 'Dax', cls: 'mage', look: { gender: 0, hair: 1, face: 4, outfit: 4, skin: 3, hairColor: '#e8f0ff', outfitColor: '#2a8a8a' } },
    { name: 'Yuna', cls: 'shadow', look: { gender: 1, hair: 6, face: 5, outfit: 5, skin: 5, hairColor: '#ff7ad9', outfitColor: '#2a1a4a' } },
    { name: 'Zane', cls: 'blade', look: { gender: 0, hair: 2, face: 1, outfit: 6, skin: 4, hairColor: '#4fd06a', outfitColor: '#1d6a3a' } },
    { name: 'Lyra', cls: 'mage', look: { gender: 1, hair: 7, face: 0, outfit: 7, skin: 1, hairColor: '#b05cff', outfitColor: '#8a2ab0' } },
  ];
  const HAIR_NAMES = ['Spiky', 'Swept', 'Wild', 'Bob', 'Long', 'Mohawk-fade', 'Twin tails', 'Bun'];
  const OUTFIT_NAMES = ['Hunter Coat', 'Mage Robe', 'Shadow Hood', 'Knight Plate', 'Scholar', 'Assassin Wrap', 'Ranger Cloak', 'Royal Dress'];
  const FACE_NAMES = ['Determined', 'Gentle', 'Sharp', 'Bright', 'Calm', 'Fierce'];
  const TIER_COL = [0xb8c0d0, 0xd8e4f0, 0x8ad0ff, 0xffd76b, 0xff7a4a, 0xc060ff, 0x60ffd0];
  const RAR_COL = ['#c8c8d8', '#6fe58a', '#7aa8ff', '#c98aff', '#ffc25a'];

  function buildHunter(cls, look, wt = 0, wr = 0) {
    look = look || {}; const g = new THREE.Group(); const fem = look.gender === 1;
    const skin = SKIN[look.skin ?? 0], hc = look.hairColor || '#2b1b4a', oc = look.outfitColor || '#ff4d6d';
    const root = new THREE.Group(); g.add(root); g.userData.root = root;
    const torso = part(new THREE.CapsuleGeometry(fem ? 0.33 : 0.38, 0.55, 4, 10), oc, { pos: [0, 1.25, 0], shadow: true });
    const head = new THREE.Group(); head.position.y = 2.0; root.add(head);
    head.add(part(new THREE.SphereGeometry(0.4, 14, 12), skin, { pos: [0, 0, 0] }));
    // eyes (face variants: size/shape/colour)
    const fc = [0x2a1a5a, 0x2a8a5a, 0xc23a3a, 0x3a7aff, 0x8a5aff, 0xff9a2a][look.face ?? 0];
    for (const sx of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), glow(fc)); const sy = [1.3, 1.5, 0.9, 1.6, 1.0, 1.1][look.face ?? 0];
      e.scale.set(0.9, sy, 0.5); e.position.set(sx * 0.15, 0.02, 0.35); head.add(e);
      const hl = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), glow(0xffffff)); hl.position.set(sx * 0.15 + 0.03, 0.07, 0.4); head.add(hl);
      if ((look.face ?? 0) % 3 === 2) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.02), glow(0x1a1030)); b.position.set(sx * 0.15, 0.17, 0.38); b.rotation.z = -sx * 0.3; head.add(b); }
    }
    // hair
    const hair = new THREE.Group(); head.add(hair); const hcm = toon(hc);
    const hp = (geo, pos, rot, scl) => { const m = part(geo, hc, { mat: hcm, pos, rot, scale: scl }); hair.add(m); return m; };
    hp(new THREE.SphereGeometry(0.44, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), [0, 0.05, -0.02]);
    switch (look.hair ?? 0) {
      case 0: for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28; hp(new THREE.ConeGeometry(0.14, 0.5, 6), [Math.sin(a) * 0.25, 0.4, Math.cos(a) * 0.25 - 0.05], [Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5]); } break;
      case 1: hp(new THREE.ConeGeometry(0.3, 0.55, 8), [0.1, 0.42, 0.1], [0.5, 0, -0.6]); hp(new THREE.BoxGeometry(0.5, 0.2, 0.15), [0, 0.2, 0.35]); break;
      case 2: for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; hp(new THREE.ConeGeometry(0.12, 0.6, 5), [Math.sin(a) * 0.35, 0.2, Math.cos(a) * 0.35 - 0.05], [Math.cos(a) * 1.1, 0, -Math.sin(a) * 1.1]); } break;
      case 3: hp(new THREE.CylinderGeometry(0.45, 0.45, 0.4, 12, 1, true), [0, -0.1, -0.02]); hp(new THREE.BoxGeometry(0.7, 0.14, 0.14), [0, 0.2, 0.34]); break;
      case 4: hp(new THREE.CapsuleGeometry(0.38, 0.9, 4, 8), [0, -0.5, -0.2], [0, 0, 0], [1, 1, 0.7]); break;
      case 5: hp(new THREE.BoxGeometry(0.12, 0.35, 0.7), [0, 0.42, -0.05]); hp(new THREE.SphereGeometry(0.4, 10, 8, 0, 6.28, 0, 1.2), [0, 0.02, -0.04]); break;
      case 6: for (const sx of [-1, 1]) hp(new THREE.CapsuleGeometry(0.12, 0.8, 4, 8), [sx * 0.5, -0.35, -0.1], [0, 0, sx * 0.15]); break;
      case 7: hp(new THREE.SphereGeometry(0.2, 10, 8), [0, 0.5, -0.15]); hp(new THREE.CylinderGeometry(0.44, 0.42, 0.25, 12, 1, true), [0, -0.05, -0.02]); break;
    }
    // body parts for animation
    const mkLimb = (len, w, col, x, y) => { const p = new THREE.Group(); p.position.set(x, y, 0); p.add(part(new THREE.CapsuleGeometry(w, len, 4, 8), col, { pos: [0, -len / 2 - w * 0.3, 0] })); root.add(p); return p; };
    const armL = mkLimb(0.5, 0.11, skin, -0.5, 1.65), armR = mkLimb(0.5, 0.11, skin, 0.5, 1.65);
    const legL = mkLimb(0.55, 0.14, oc, -0.18, 0.95), legR = mkLimb(0.55, 0.14, oc, 0.18, 0.95);
    root.add(torso);
    // outfit variants
    const of = look.outfit ?? 0; const dark = new THREE.Color(oc).multiplyScalar(0.55).getStyle();
    const add = (geo, col, pos, rot, scl, p = root) => { const m = part(geo, col, { pos, rot, scale: scl }); p.add(m); return m; };
    add(new THREE.CylinderGeometry(0.4, 0.42, 0.12, 10), dark, [0, 1.0, 0]);                       // belt
    switch (of) {
      case 0: add(new THREE.BoxGeometry(0.85, 0.5, 0.12), dark, [0, 1.45, -0.28]); break;         // coat back
      case 1: add(new THREE.ConeGeometry(0.55, 1.0, 10, 1, true), oc, [0, 0.75, 0]); add(new THREE.SphereGeometry(0.18, 8, 8), '#ffd76b', [0, 1.65, 0.34]); break;
      case 2: add(new THREE.ConeGeometry(0.5, 0.55, 8), dark, [0, 2.15, -0.08], [-0.25, 0, 0]); add(new THREE.BoxGeometry(0.5, 0.2, 0.05), '#1a1030', [0, 1.72, 0.3]); break;
      case 3: for (const sx of [-1, 1]) add(new THREE.SphereGeometry(0.22, 8, 8), '#c8d0e0', [sx * 0.5, 1.7, 0]); add(new THREE.BoxGeometry(0.5, 0.55, 0.06), '#c8d0e0', [0, 1.35, 0.34]); break;
      case 4: add(new THREE.BoxGeometry(0.9, 0.9, 0.06), '#f0e6c8', [0, 1.2, 0.34]); break;
      case 5: add(new THREE.TorusGeometry(0.4, 0.07, 6, 12), '#1a1030', [0, 1.7, 0], [Math.PI / 2, 0, 0]); add(new THREE.BoxGeometry(0.12, 0.7, 0.05), '#1a1030', [0.2, 1.3, 0.34], [0, 0, 0.3]); break;
      case 6: add(new THREE.ConeGeometry(0.5, 1.4, 8, 1, true), dark, [0, 1.15, -0.25], [-0.15, 0, 0]); break;
      case 7: add(new THREE.ConeGeometry(0.7, 1.1, 12, 1, true), oc, [0, 0.7, 0]); add(new THREE.SphereGeometry(0.14, 8, 8), '#ff8ad8', [0, 1.5, 0.37]); break;
    }
    // weapon (tier colour + rarity glow)
    const w = new THREE.Group(); const tc = TIER_COL[Math.min(6, wt)];
    if (cls === 'blade') { w.add(part(new THREE.BoxGeometry(0.1, 1.5 + wt * 0.05, 0.04), tc, { pos: [0, 0.9, 0] })); w.add(part(new THREE.BoxGeometry(0.36, 0.07, 0.1), 0x333355, { pos: [0, 0.15, 0] })); w.add(part(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 6), 0x442222, { noOutline: true })); }
    else if (cls === 'mage') { w.add(part(new THREE.CylinderGeometry(0.04, 0.05, 1.9, 6), 0x7a4a2a, { pos: [0, 0.7, 0] })); const orb = part(new THREE.IcosahedronGeometry(0.2, 1), tc, { mat: glow(tc), pos: [0, 1.75, 0], noOutline: true }); w.add(orb); w.userData.orb = orb; }
    else { for (const sx of [-0.1, 0.1]) w.add(part(new THREE.ConeGeometry(0.06, 0.7, 4), tc, { pos: [sx, 0.45, 0], rot: [Math.PI, 0, 0] })); w.add(part(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 6), 0x22183a, { noOutline: true })); }
    if (wr >= 2) { const aura = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), glow(RAR_COL[wr], 0.35)); aura.position.y = cls === 'mage' ? 1.75 : 1.0; w.add(aura); }
    armR.add(w); w.position.set(0, -0.8, 0.12); w.rotation.x = Math.PI / 2 - 0.2; g.userData.weapon = w;
    if (cls === 'mage') w.rotation.x = 0.1;
    g.userData.parts = { armL, armR, legL, legR, head, torso, root }; g.userData.cls = cls; g.userData.phase = Math.random() * 6; g.userData.swing = 0; g.userData.swingKind = 0; g.userData.roll = 0;
    g.scale.setScalar(fem ? 0.93 : 1);
    return g;
  }
  // procedural animation of a hunter. st: {moving, speed, block, dodge, dead, t, dt}
  function animateHunter(g, st) {
    const P = g.userData.parts, ph = g.userData.phase, t = st.t + ph; const u = g.userData;
    const sp = st.moving ? 9 : 2, amp = st.moving ? 0.9 : 0.05;
    P.legL.rotation.x = Math.sin(t * sp) * amp; P.legR.rotation.x = -Math.sin(t * sp) * amp;
    P.armL.rotation.x = -Math.sin(t * sp) * amp * 0.8; P.armR.rotation.x = Math.sin(t * sp) * amp * 0.5;
    P.root.position.y = st.moving ? Math.abs(Math.sin(t * sp)) * 0.08 : Math.sin(t * 2) * 0.02;
    P.torso.rotation.z = st.moving ? Math.sin(t * sp) * 0.05 : 0;
    u.swing = Math.max(0, u.swing - st.dt * 3.2);
    if (u.swing > 0) {
      const k = u.swing, c = u.swingKind;
      if (u.cls === 'mage') { P.armR.rotation.x = -2.2 + (1 - k) * 1.2; }
      else if (c === 1) { P.armR.rotation.x = -2.4 * k + 0.5; P.armR.rotation.z = -0.4 * k; P.root.rotation.y = 0.5 * k; }
      else if (c === 2) { P.armR.rotation.x = -1.2 * k; P.armR.rotation.z = 1.2 * k; P.root.rotation.y = -0.6 * k; }
      else { P.armR.rotation.x = -2.8 * k; P.armR.rotation.z = 0; P.root.rotation.y = 0; P.root.rotation.x = 0.25 * k; }
    } else { P.armR.rotation.z = 0; P.root.rotation.y = 0; P.root.rotation.x = 0; }
    if (st.block) { P.armL.rotation.x = -1.7; P.armR.rotation.x = -1.7; P.armL.rotation.z = 0.5; P.armR.rotation.z = -0.5; P.root.rotation.x = 0.1; }
    else if (u.swing <= 0) { P.armL.rotation.z = 0; }
    if (st.dodge) { u.roll += st.dt * 26; P.root.rotation.x = u.roll; } else if (u.roll) { u.roll = 0; P.root.rotation.x = 0; }
    if (st.dead) { u.fall = Math.min(1.5, (u.fall || 0) + st.dt * 3); g.rotation.x = -u.fall; g.position.y -= 0; } else if (u.fall) { u.fall = 0; g.rotation.x = 0; }
    if (u.weapon.userData.orb) u.weapon.userData.orb.rotation.y += st.dt * 3;
  }

  // ---------- monsters ----------
  const SHAPE = { slime: 'blob', goblin: 'human', wolf: 'quad', sprite: 'float', treant: 'tree', frostbat: 'bat', yeti: 'human', iceman: 'human', wraith: 'float', mammoth: 'quad', scorpion: 'quad', imp: 'float', golem: 'human', drake: 'quad', phoenix: 'bat', toad: 'blob', hag: 'float', hydra: 'multi', lurker: 'bat', knight: 'human', reaper: 'float', seer: 'float', colossus: 'human', raidtitan: 'multi' };
  function buildMonster(type, color, size, boss, rar) {
    const g = new THREE.Group(); const shape = SHAPE[type] || (boss ? 'human' : 'blob'); const c = color || '#6bd66b'; const S = size || 1;
    const body = new THREE.Group(); g.add(body); g.userData.body = body; g.userData.shape = shape; g.userData.phase = Math.random() * 6;
    const eye = (x, y, z, s = 0.1) => { const e = new THREE.Mesh(new THREE.SphereGeometry(s * S, 6, 6), glow(boss ? 0xff2020 : 0xffee33)); e.position.set(x * S, y * S, z * S); body.add(e); };
    const dark = new THREE.Color(c).multiplyScalar(0.6).getStyle();
    switch (shape) {
      case 'blob': body.add(part(new THREE.SphereGeometry(0.8 * S, 12, 10), c, { pos: [0, 0.65 * S, 0], scale: [1, 0.8, 1], shadow: true })); eye(-0.28, 0.85, 0.65); eye(0.28, 0.85, 0.65); break;
      case 'human': body.add(part(new THREE.CapsuleGeometry(0.4 * S, 0.7 * S, 4, 8), c, { pos: [0, 1.0 * S, 0], shadow: true })); body.add(part(new THREE.SphereGeometry(0.38 * S, 10, 8), dark, { pos: [0, 1.9 * S, 0] })); eye(-0.15, 1.95, 0.32); eye(0.15, 1.95, 0.32);
        for (const sx of [-1, 1]) { body.add(part(new THREE.ConeGeometry(0.1 * S, 0.45 * S, 5), 0xfff2c0, { pos: [sx * 0.25 * S, 2.3 * S, 0], rot: [0, 0, -sx * 0.4] })); body.add(part(new THREE.CapsuleGeometry(0.12 * S, 0.6 * S, 3, 6), c, { pos: [sx * 0.55 * S, 1.1 * S, 0] })); } break;
      case 'quad': body.add(part(new THREE.CapsuleGeometry(0.45 * S, 1.0 * S, 4, 8), c, { pos: [0, 0.9 * S, 0], rot: [Math.PI / 2, 0, 0], shadow: true })); body.add(part(new THREE.SphereGeometry(0.4 * S, 8, 8), dark, { pos: [0, 1.2 * S, 0.9 * S] })); eye(-0.15, 1.3, 1.2); eye(0.15, 1.3, 1.2);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) body.add(part(new THREE.CylinderGeometry(0.1 * S, 0.1 * S, 0.7 * S, 6), dark, { pos: [sx * 0.3 * S, 0.35 * S, sz * 0.5 * S] }));
        if (type === 'mammoth') for (const sx of [-1, 1]) body.add(part(new THREE.ConeGeometry(0.1 * S, 0.9 * S, 6), 0xfff2c0, { pos: [sx * 0.3 * S, 0.9 * S, 1.3 * S], rot: [1.9, 0, 0] }));
        if (type === 'drake') for (const sx of [-1, 1]) body.add(part(new THREE.ConeGeometry(0.5 * S, 1.4 * S, 3), dark, { pos: [sx * 0.9 * S, 1.5 * S, 0], rot: [0, 0, -sx * 1.3] })); break;
      case 'float': body.add(part(new THREE.ConeGeometry(0.6 * S, 1.6 * S, 8), c, { pos: [0, 1.1 * S, 0], rot: [Math.PI, 0, 0], shadow: true })); body.add(part(new THREE.SphereGeometry(0.35 * S, 8, 8), dark, { pos: [0, 2.1 * S, 0] })); eye(-0.12, 2.15, 0.3); eye(0.12, 2.15, 0.3); body.position.y = 0.6; break;
      case 'bat': body.add(part(new THREE.SphereGeometry(0.4 * S, 8, 8), c, { pos: [0, 1.4 * S, 0] })); eye(-0.15, 1.5, 0.33); eye(0.15, 1.5, 0.33); g.userData.wings = [];
        for (const sx of [-1, 1]) { const w = new THREE.Group(); w.position.set(sx * 0.3 * S, 1.45 * S, 0); w.add(part(new THREE.ConeGeometry(0.5 * S, 1.2 * S, 3), dark, { pos: [sx * 0.6 * S, 0, 0], rot: [0, 0, -sx * Math.PI / 2], noOutline: false })); body.add(w); g.userData.wings.push(w); } break;
      case 'tree': body.add(part(new THREE.CylinderGeometry(0.5 * S, 0.7 * S, 2.2 * S, 8), '#7a5a32', { pos: [0, 1.1 * S, 0], shadow: true })); body.add(part(new THREE.SphereGeometry(1.1 * S, 10, 8), c, { pos: [0, 2.8 * S, 0] })); eye(-0.25, 1.6, 0.55, 0.14); eye(0.25, 1.6, 0.55, 0.14);
        for (const sx of [-1, 1]) body.add(part(new THREE.CapsuleGeometry(0.15 * S, 1.2 * S, 3, 6), '#6a4a28', { pos: [sx * 0.8 * S, 1.4 * S, 0], rot: [0, 0, sx * 0.5] })); break;
      case 'multi': body.add(part(new THREE.SphereGeometry(0.9 * S, 10, 8), c, { pos: [0, 0.9 * S, 0], scale: [1, 0.9, 1.3], shadow: true })); for (let i = -1; i <= 1; i++) { body.add(part(new THREE.CapsuleGeometry(0.15 * S, 1.1 * S, 3, 6), dark, { pos: [i * 0.5 * S, 1.8 * S, 0.5 * S], rot: [0.3, 0, -i * 0.3] })); body.add(part(new THREE.SphereGeometry(0.28 * S, 8, 8), c, { pos: [i * 0.68 * S, 2.45 * S, 0.7 * S] })); eye(i * 0.68 - 0.08, 2.5, 0.95, 0.06); eye(i * 0.68 + 0.08, 2.5, 0.95, 0.06); } break;
    }
    if (boss) { const ring = new THREE.Mesh(new THREE.TorusGeometry(1.4 * S, 0.06 * S, 6, 24), glow(0xff3a5a, 0.7)); ring.rotation.x = Math.PI / 2; ring.position.y = 0.1; g.add(ring); g.userData.ring = ring; }
    if (rar) { const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0 * S, 0.05, 6, 20), glow(rar === 2 ? 0xffd76b : 0x6cf0ff, 0.8)); ring.rotation.x = Math.PI / 2; ring.position.y = 0.1; g.add(ring); g.userData.ring2 = ring; }
    return g;
  }
  function animateMonster(g, st) {
    const u = g.userData, t = st.t + u.phase;
    if (u.wings) { const f = Math.sin(t * 14) * 0.7; u.wings[0].rotation.z = f; u.wings[1].rotation.z = -f; u.body.position.y = 0.4 + Math.sin(t * 3) * 0.2; }
    else if (u.shape === 'float') u.body.position.y = 0.5 + Math.sin(t * 2) * 0.15;
    else if (u.shape === 'blob') { const k = 1 + Math.sin(t * 5) * (st.moving ? 0.12 : 0.05); u.body.scale.set(1 / k, k, 1 / k); }
    else u.body.position.y = st.moving ? Math.abs(Math.sin(t * 8)) * 0.12 : 0;
    if (st.state === 1) { u.body.rotation.x = 0.35; } else if (st.state === 2) { u.body.rotation.x = -0.25; const s = 1 + Math.sin(t * 40) * 0.04; u.body.scale.set(s, s, s); } else { u.body.rotation.x = 0; }
    if (u.ring) u.ring.rotation.z += st.dt * 2; if (u.ring2) u.ring2.rotation.z -= st.dt * 3;
  }
  function buildNpc(name, color) {
    const g = buildHunter('blade', { gender: name.includes('Rin') || name.includes('Mei') || name.includes('Hana') || name.includes('Ayame') || name.includes('Yuki') ? 1 : 0, hair: Math.floor(Math.random() * 8), face: Math.floor(Math.random() * 6), outfit: Math.floor(Math.random() * 8), skin: Math.floor(Math.random() * 4), hairColor: '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0'), outfitColor: color }, 0, 0);
    g.userData.weapon.visible = false;
    const mark = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), glow(new THREE.Color(color).getHex())); mark.position.y = 3.5; g.add(mark); g.userData.mark = mark; return g;
  }
  return { toon, glow, part, buildHunter, animateHunter, buildMonster, animateMonster, buildNpc, PRESETS, HAIR_NAMES, OUTFIT_NAMES, FACE_NAMES, SKIN, quality, RAR_COL, outMat };
}
