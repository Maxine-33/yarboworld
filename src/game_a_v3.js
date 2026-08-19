'use strict';
/* =========================================================
   YARBO · Neighborhood Free Time — Neighbor Showcase
   PART A v3.0 — world rebuild (1000×1000, 6 lots × 3 acres)
   Single source of truth: WORLD_V3_SPEC.md
   3D yard-robot game built on Three.js (inlined, no network)
   ========================================================= */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const sm01 = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const rand = (a, b) => a + Math.random() * (b - a);
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const YARBO_YELLOW = 0xffb800;
const $ = id => document.getElementById(id);
// Entity pop-in (physically plausible): scheduled entities (cars/people/dogs) scale up when they appear, not blinking in from nothing. Self-driven rAF, independent of the game main loop.
function appearPop(g, dur = 0.55) {
  if (!g || REDUCED) return;
  const s0 = g.scale.x || 1, t0 = performance.now();
  g.scale.setScalar(s0 * 0.02);
  (function step() {
    const p = Math.min(1, (performance.now() - t0) / (dur * 1000));
    const e = 1 - Math.pow(1 - p, 3);
    g.scale.setScalar(s0 * (0.02 + 0.98 * e));
    if (p < 1 && g.visible) requestAnimationFrame(step);
    else g.scale.setScalar(s0);
  })();
}

/* ---------- WORLD export contract (read at runtime by B/C/D; coordinates per the spec doc) ---------- */
const WORLD = {
  lots: {
    henderson: { rect: [-8, 124, 12, 124],    house: { x: 58, z: 44, w: 17, d: 13 },    porch: [58, 37],     door: [58, 38.5],    mailbox: [58, 7],    yard: [40, 70] },
    dave:      { rect: [-160, -28, 12, 124],  house: { x: -94, z: 52, w: 15, d: 11 },   porch: [-94, 45],    door: [-94, 46.5],   mailbox: [-84, 7],   yard: [-110, 80] },
    priya:     { rect: [-8, 124, -124, -12],  house: { x: 58, z: -56, w: 15, d: 11 },   porch: [58, -49],    door: [58, -50.5],   mailbox: [62, -7],   yard: [40, -80] },
    margaret:  { rect: [-160, -28, -124, -12],house: { x: -120, z: -98, w: 13, d: 10 }, porch: [-114, -92],  door: [-120, -93],   mailbox: [-70, -7],  yard: [-88, -104] },
    gus:       { rect: [-344, -232, -132, -20],house: { x: -300, z: -60, w: 14, d: 10 },porch: [-300, -54],  door: [-300, -55],   mailbox: [-236, -52],yard: [-290, -90] },
    player:    { rect: [136, 248, -124, -12], house: { x: 168, z: -40, w: 12, d: 9 },   porch: [171, -35],   door: [170, -36],    mailbox: [172, -7],  yard: [196, -40] }
  },
  dock: { x: 196, z: -24 },
  roadA: { z: 0, x1: -340, x2: 180 },
  roadB: { x: -230, z1: -160, z2: 0 },
  lake: { x: 320, z: -220, r: 70 },
  marDrive: { pts: [[-70, -12], [-76, -38], [-96, -58], [-116, -78], [-124, -92]], w: 7, pad: [-134, -114, -100, -84] }
};
window.WORLD = WORLD;

/* ---------- renderer / scene ---------- */
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fc9ea).convertSRGBToLinear();
scene.fog = new THREE.Fog(new THREE.Color(0xc2ddec).convertSRGBToLinear(), 320, 1000);

const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.5, 2600);

const hemi = new THREE.HemisphereLight(0xd8ecff, 0x54713f, 0.62);
hemi.color.convertSRGBToLinear(); hemi.groundColor.convertSRGBToLinear();
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2cf, 1.35);
sun.color.convertSRGBToLinear();
sun.position.set(140, 190, 80);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -220; sun.shadow.camera.right = 220;
sun.shadow.camera.top = 220; sun.shadow.camera.bottom = -220;
sun.shadow.camera.near = 40; sun.shadow.camera.far = 760;
sun.shadow.bias = -0.0006;
scene.add(sun);
scene.add(sun.target);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

/* ---------- terrain height (v3: spec "groundH v3") ---------- */
function groundH(x, z) {
  let h = 0;
  // Henderson estate back slope (the 35°+ showcase hill): z 94→124, rise 18, x∈[-4,120]
  if (z > 94 && x > -4 && x < 120) {
    const side = sm01((x + 4) / 12) * sm01((120 - x) / 12);
    h += 18 * sm01((Math.min(z, 124) - 94) / 30) * side;
  }
  // lake depression (320,-220)
  const dl = Math.hypot(x - 320, z + 220);
  if (dl < 76) h -= 2.8 * sm01((76 - dl) / 40);
  // border hills r>420
  const r = Math.hypot(x, z);
  if (r > 420) {
    const t = sm01((r - 420) / 80);
    h += t * (20 + 6 * Math.sin(x * 0.05) + 5 * Math.cos(z * 0.043));
  }
  return h;
}

/* ---------- season system ---------- */
const seasonReg = []; // {o:object, p:prop, kind:'color'|'num'|'vec3', summer, autumn, winter, sunrise}
function reg(o, p, kind, vals) { seasonReg.push({ o, p, kind, ...vals }); }
const seasonToggles = []; // {set(t01, name)}
let seasonName = 'summer';
let seasonTween = null; // {from:[], toName, t, dur}

const SEASON_KEYS = ['summer', 'autumn', 'winter', 'sunrise'];
function ccol(h) { return new THREE.Color(h).convertSRGBToLinear(); }

function setSeason(name, dur = 2.6) {
  if (REDUCED) dur = 0.01;
  const from = seasonReg.map(e => {
    if (e.kind === 'color') return e.o[e.p].clone();
    if (e.kind === 'vec3') return e.o[e.p].clone();
    return e.o[e.p];
  });
  seasonTween = { from, toName: name, prev: seasonName, t: 0, dur };
  seasonName = name;
}
function tickSeason(dt) {
  if (!seasonTween) return;
  seasonTween.t += dt / seasonTween.dur;
  const t = sm01(seasonTween.t);
  const n = seasonTween.toName;
  seasonReg.forEach((e, i) => {
    const target = e[n];
    if (e.kind === 'color') e.o[e.p].copy(seasonTween.from[i]).lerp(target, t);
    else if (e.kind === 'vec3') e.o[e.p].copy(seasonTween.from[i]).lerp(target, t);
    else e.o[e.p] = lerp(seasonTween.from[i], target, t);
  });
  seasonToggles.forEach(f => f(t, n, seasonTween.prev));
  if (seasonTween.t >= 1) seasonTween = null;
}

// sky / fog / lights (v3: fog far summer 1000 / winter 700)
reg(scene, 'background', 'color', { summer: ccol(0x8fc9ea), autumn: ccol(0xe3bd8b), winter: ccol(0x27354f), sunrise: ccol(0xf5a86a) });
reg(scene.fog, 'color', 'color', { summer: ccol(0xc2ddec), autumn: ccol(0xecd3a8), winter: ccol(0x41536b), sunrise: ccol(0xf7c390) });
reg(scene.fog, 'near', 'num', { summer: 320, autumn: 280, winter: 180, sunrise: 280 });
reg(scene.fog, 'far', 'num', { summer: 1000, autumn: 900, winter: 700, sunrise: 900 });
reg(sun, 'color', 'color', { summer: ccol(0xfff2cf), autumn: ccol(0xffd9a0), winter: ccol(0x93a9d4), sunrise: ccol(0xffbe82) });
reg(sun, 'intensity', 'num', { summer: 1.35, autumn: 1.1, winter: 0.45, sunrise: 1.0 });
const sunOffset = { v: new THREE.Vector3(140, 190, 80) };
reg(sunOffset, 'v', 'vec3', {
  summer: new THREE.Vector3(140, 190, 80), autumn: new THREE.Vector3(170, 95, -50),
  winter: new THREE.Vector3(-130, 75, -70), sunrise: new THREE.Vector3(190, 55, -30)
});
reg(hemi, 'intensity', 'num', { summer: 0.62, autumn: 0.55, winter: 0.48, sunrise: 0.55 });
reg(hemi, 'color', 'color', { summer: ccol(0xd8ecff), autumn: ccol(0xfbe3bd), winter: ccol(0x8fa5c8), sunrise: ccol(0xffd9b0) });
reg(hemi, 'groundColor', 'color', { summer: ccol(0x5d7a48), autumn: ccol(0x7a6a3d), winter: ccol(0x4a5666), sunrise: ccol(0x6b5b44) });

/* ---------- shared materials ---------- */
function stdMat(color, opts = {}) { const m = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.02, ...opts }); m.color = new THREE.Color(color).convertSRGBToLinear(); if (opts.emissive !== undefined) m.emissive = new THREE.Color(opts.emissive).convertSRGBToLinear(); return m; }

const groundMat = stdMat(0x699a3f);
reg(groundMat, 'color', 'color', { summer: ccol(0x699a3f), autumn: ccol(0x8f8a48), winter: ccol(0xdde6ee), sunrise: ccol(0xe6e3de) });
const roadMat = stdMat(0x4a505a, { roughness: 0.98 });
reg(roadMat, 'color', 'color', { summer: ccol(0x4a505a), autumn: ccol(0x53535a), winter: ccol(0x9fadbd), sunrise: ccol(0x99a2b0) });
const lakeMat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.92 });
lakeMat.color = new THREE.Color(0x4d9fd4).convertSRGBToLinear();
lakeMat.roughness = 0.42;
lakeMat.emissive = new THREE.Color(0x1d4a6e).convertSRGBToLinear();
lakeMat.emissiveIntensity = 0.55;
reg(lakeMat, 'color', 'color', { summer: ccol(0x4d9fd4), autumn: ccol(0x5a8fb5), winter: ccol(0xb9d3e2), sunrise: ccol(0xe8b890) });
reg(lakeMat, 'emissiveIntensity', 'num', { summer: 0.55, autumn: 0.45, winter: 0.2, sunrise: 0.5 });

/* ---------- world root ---------- */
const world = new THREE.Group();
scene.add(world);
const colliders = { circles: [], rects: [] }; // rects: {x,z,hw,hz}
function addCircleCol(x, z, r) { colliders.circles.push({ x, z, r }); }
function addRectCol(x, z, hw, hz) { colliders.rects.push({ x, z, hw, hz }); }

/* ---------- v3 instancing helpers (performance: world ×3, repeated bodies must be merged) ---------- */
function mergeGeoms(list) {
  let vcount = 0, icount = 0;
  for (const g of list) { vcount += g.attributes.position.count; icount += g.index.count; }
  const pos = new Float32Array(vcount * 3), nor = new Float32Array(vcount * 3);
  const idx = new (vcount > 65535 ? Uint32Array : Uint16Array)(icount);
  let vo = 0, io = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, vo * 3);
    nor.set(g.attributes.normal.array, vo * 3);
    const gi = g.index.array;
    for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo;
    vo += g.attributes.position.count; io += gi.length;
    g.dispose && g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
const _iM = new THREE.Matrix4(), _iP = new THREE.Vector3(), _iQ = new THREE.Quaternion(), _iS = new THREE.Vector3(), _iE = new THREE.Euler();
/* transforms: [{x,y,z, ry?, rx?, rz?, s?, sy?, color?}] */
function instMesh(geo, mat, transforms, opts = {}) {
  const m = new THREE.InstancedMesh(geo, mat, transforms.length);
  transforms.forEach((t, i) => {
    _iE.set(t.rx || 0, t.ry || 0, t.rz || 0);
    _iQ.setFromEuler(_iE);
    const s = t.s == null ? 1 : t.s;
    _iS.set(s, t.sy == null ? s : t.sy, s);
    _iP.set(t.x, t.y, t.z);
    _iM.compose(_iP, _iQ, _iS);
    m.setMatrixAt(i, _iM);
    if (t.color) m.setColorAt(i, t.color);
  });
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
  m.castShadow = opts.cast !== false;
  m.receiveShadow = !!opts.receive;
  world.add(m);
  return m;
}

/* ---------- ground (v3: 1000×1000, segments 160) ---------- */
(function buildGround() {
  const g = new THREE.PlaneGeometry(1000, 1000, 160, 160);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, groundH(pos.getX(i), pos.getZ(i)));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, groundMat);
  m.receiveShadow = true;
  world.add(m);
})();

/* ---------- road & driveways ---------- */
function flatQuad(w, d, mat, x, z, y = 0.04, rotY = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  m.rotation.x = -Math.PI / 2; m.rotation.z = rotY;
  m.position.set(x, y, z);
  m.receiveShadow = true;
  return m;
}
(function buildRoad() {
  // ROAD A (main road E-W): z=0, width 9, x∈[-340,180]
  world.add(flatQuad(520, 9, roadMat, -80, 0));
  // cul-de-sac center (180,0) r15
  const circ = new THREE.Mesh(new THREE.CircleGeometry(15, 44), roadMat);
  circ.rotation.x = -Math.PI / 2; circ.position.set(180, 0.04, 0); circ.receiveShadow = true;
  world.add(circ);
  // ROAD B (south branch, in front of Gus): x=-230, width 8, z∈[-160,0]
  world.add(flatQuad(8, 160, roadMat, -230, -80));
  // center dashes (spacing 14, InstancedMesh single draw call)
  const dashMat = stdMat(0xd9d4b8, { roughness: 0.8 });
  const dashGeo = new THREE.PlaneGeometry(4.6, 0.5); dashGeo.rotateX(-Math.PI / 2);
  const dashes = [];
  for (let x = -334; x < 168; x += 14) dashes.push({ x, y: 0.06, z: 0 });
  for (let z = -152; z < -10; z += 14) dashes.push({ x: -230, y: 0.06, z, ry: Math.PI / 2 });
  instMesh(dashGeo, dashMat, dashes, { cast: false, receive: true });
  // driveways: Henderson / Dave / Priya / Player (straight), Gus (joins ROAD B)
  world.add(flatQuad(5, 38, roadMat, 64.5, 19, 0.14));    // Henderson x[62,67] z[0,38]
  world.add(flatQuad(5, 46, roadMat, -85.5, 23, 0.14));   // Dave x[-88,-83] z[0,46]
  world.add(flatQuad(5, 44, roadMat, 64.5, -22, 0.14));   // Priya x[62,67] z[-44,0]
  world.add(flatQuad(5, 26, roadMat, 168.5, -13, 0.14));  // Player x[166,171] z[-26,0]
  world.add(flatQuad(66, 5, roadMat, -263, -49.5, 0.14)); // Gus z[-52,-47] x[-296,-230]
})();

/* ---------- lake + pier + boat (v3: lake (320,-220) r70) ---------- */
(function buildLake() {
  const w = new THREE.Mesh(new THREE.CircleGeometry(70, 56), lakeMat);
  w.rotation.x = -Math.PI / 2; w.position.set(320, -0.55, -220);
  world.add(w);
  addCircleCol(320, -220, 70);
  // pier from (255,-180), 6 blocks, facing the lake center
  const pierMat = stdMat(0x8a6f4d);
  const blocks = [];
  for (let i = 0; i < 6; i++) blocks.push({ x: 255 + i * 2.0, y: 0.45, z: -180 - i * 1.3, ry: -Math.atan2(-1.3, 2.0) });
  instMesh(new THREE.BoxGeometry(2.6, 0.22, 1.9), pierMat, blocks, { receive: true });
})();
const boat = new THREE.Group();
(function buildBoat() {
  const hull = new THREE.Mesh(new THREE.BoxGeometry(5.4, 1.1, 2.1), stdMat(0xf0ede2, { roughness: 0.6 }));
  hull.castShadow = true;
  const bow = new THREE.Mesh(new THREE.ConeGeometry(1.06, 2.2, 4), stdMat(0xf0ede2, { roughness: 0.6 }));
  bow.rotation.z = -Math.PI / 2; bow.rotation.y = Math.PI / 4; bow.position.x = 3.6;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 6), stdMat(0x8a6f4d));
  mast.position.y = 3.4;
  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0); sailShape.lineTo(0, 5.0); sailShape.lineTo(2.8, 0.4); sailShape.closePath();
  const sail = new THREE.Mesh(new THREE.ShapeGeometry(sailShape), (function(){const m=new THREE.MeshStandardMaterial({side:THREE.DoubleSide,roughness:0.9}); m.color=new THREE.Color(0xfff6df).convertSRGBToLinear(); return m;})());
  sail.position.set(0.1, 0.9, 0); sail.castShadow = true;
  boat.add(hull, bow, mast, sail);
  boat.position.set(300, 0.1, -205);
  world.add(boat);
})();

/* ---------- trees ---------- */
const deciduousMats = []; // for per-tree autumn tints
const AUTUMN_TINTS = [0xd0762e, 0xc9532f, 0xdf9a2f, 0xb8862c, 0xd8b13a];
const snowCaps = [];
function makeCap(r, y, parent) {
  const cap = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 6, 0, TAU, 0, Math.PI * 0.42), stdMat(0xf2f6fa, { roughness: 0.85 }));
  cap.position.y = y; cap.visible = false;
  parent.add(cap); snowCaps.push(cap);
  return cap;
}
const SNOWY = { winter: true, sunrise: true, summer: false, autumn: false };
seasonToggles.push((t, n, prev) => {
  const was = SNOWY[prev], want = SNOWY[n];
  const vis = was === want ? want : (t > 0.5 ? want : was);
  snowCaps.forEach(c => c.visible = vis);
});
/* merged canopy geometry (near swaying trees: 3 meshes each; far trees: InstancedMesh) */
const OAK_BLOBS = [[0, 4.6, 0, 2.5], [1.5, 3.9, 0.6, 1.7], [-1.4, 4.0, -0.5, 1.6], [0.2, 5.6, 0.9, 1.4]];
const oakCanopyGeo = mergeGeoms(OAK_BLOBS.map(([bx, by, bz, br]) => { const g = new THREE.SphereGeometry(br, 10, 8); g.translate(bx, by, bz); return g; }));
const pineCanopyGeo = mergeGeoms([0, 1, 2].map(i => { const c = new THREE.ConeGeometry(2.6 - i * 0.62, 2.6, 8); c.translate(0, 2.6 + i * 1.7, 0); return c; }));
const oakTrunkGeo = (function () { const g = new THREE.CylinderGeometry(0.32, 0.5, 3.1); g.translate(0, 1.55, 0); return g; })();
const pineTrunkGeo = (function () { const g = new THREE.CylinderGeometry(0.28, 0.42, 2.4); g.translate(0, 1.2, 0); return g; })();
const capOakGeo = (function () { const g = new THREE.SphereGeometry(1.9, 10, 6, 0, TAU, 0, Math.PI * 0.42); g.translate(0, 6.1, 0); return g; })();
const capPineGeo = (function () { const g = new THREE.SphereGeometry(1.15, 10, 6, 0, TAU, 0, Math.PI * 0.42); g.translate(0, 6.9, 0); return g; })();

const TREES = []; // near swaying trees (game_b sets rotation.z each frame; capped at MAX_SWAY_TREES)
const MAX_SWAY_TREES = 60;
function tree(x, z, kind = 'oak', s = 1) {
  const g = new THREE.Group();
  const h0 = groundH(x, z);
  const trunkMat = stdMat(kind === 'pine' ? 0x5b4632 : 0x6e5138);
  if (kind === 'pine') {
    const trunk = new THREE.Mesh(pineTrunkGeo, trunkMat);
    trunk.castShadow = true; g.add(trunk);
    const fm = stdMat(0x396640);
    reg(fm, 'color', 'color', { summer: ccol(0x396640), autumn: ccol(0x41603a), winter: ccol(0x2c4736), sunrise: ccol(0x2c4736) });
    const canopy = new THREE.Mesh(pineCanopyGeo, fm);
    canopy.castShadow = true; g.add(canopy);
    makeCap(1.15, 2.6 + 2 * 1.7 + 0.9, g);
  } else { // oak / maple
    const trunk = new THREE.Mesh(oakTrunkGeo, trunkMat);
    trunk.castShadow = true; g.add(trunk);
    const tint = AUTUMN_TINTS[(Math.random() * AUTUMN_TINTS.length) | 0];
    const fm = stdMat(kind === 'maple' ? 0x4e8c31 : 0x468534);
    reg(fm, 'color', 'color', { summer: ccol(kind === 'maple' ? 0x4e8c31 : 0x468534), autumn: ccol(tint), winter: ccol(0x63523f), sunrise: ccol(0x6b5a48) });
    deciduousMats.push(fm);
    const canopy = new THREE.Mesh(oakCanopyGeo, fm);
    canopy.castShadow = true; g.add(canopy);
    makeCap(1.9, 6.1, g);
  }
  g.scale.setScalar(s);
  g.position.set(x, h0, z);
  g.userData.swayPhase = rand(0, TAU);
  if (TREES.length < MAX_SWAY_TREES) TREES.push(g);
  world.add(g);
  addCircleCol(x, z, 0.9 * s);
  return g;
}
/* far / clustered trees: InstancedMesh (trunk+canopy+cap, 1 draw call each per tree kind) */
const instOakLeafMat = stdMat(0x468534);
reg(instOakLeafMat, 'color', 'color', { summer: ccol(0x468534), autumn: ccol(0xd0762e), winter: ccol(0x63523f), sunrise: ccol(0x6b5a48) });
const instMapleLeafMat = stdMat(0x4e8c31);
reg(instMapleLeafMat, 'color', 'color', { summer: ccol(0x4e8c31), autumn: ccol(0xc9532f), winter: ccol(0x63523f), sunrise: ccol(0x6b5a48) });
const instPineLeafMat = stdMat(0x396640);
reg(instPineLeafMat, 'color', 'color', { summer: ccol(0x396640), autumn: ccol(0x41603a), winter: ccol(0x2c4736), sunrise: ccol(0x2c4736) });
const capMat = stdMat(0xf2f6fa, { roughness: 0.85 });
function instTreeField(list) { // list: [{x,z,kind,s}]
  const mk = (arr, trunkGeo, canopyGeo, capGeo, leafMat, trunkColor) => {
    if (!arr.length) return;
    const tf = arr.map(t => ({ x: t.x, y: groundH(t.x, t.z), z: t.z, s: t.s || 1, ry: rand(0, TAU) }));
    instMesh(trunkGeo, stdMat(trunkColor), tf);
    instMesh(canopyGeo, leafMat, tf);
    const caps = instMesh(capGeo, capMat, tf, { cast: false });
    caps.visible = false;
    snowCaps.push(caps);
    arr.forEach(t => addCircleCol(t.x, t.z, 0.9 * (t.s || 1)));
  };
  mk(list.filter(t => t.kind === 'oak'), oakTrunkGeo, oakCanopyGeo, capOakGeo, instOakLeafMat, 0x6e5138);
  mk(list.filter(t => t.kind === 'maple'), oakTrunkGeo, oakCanopyGeo, capOakGeo, instMapleLeafMat, 0x6e5138);
  mk(list.filter(t => t.kind === 'pine'), pineTrunkGeo, pineCanopyGeo, capPineGeo, instPineLeafMat, 0x5b4632);
}

/* ---------- houses ---------- */
function gableRoof(w, d, h, color) {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2 - 0.5, 0); shape.lineTo(w / 2 + 0.5, 0); shape.lineTo(0, h); shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d + 1, bevelEnabled: false });
  geo.translate(0, 0, -(d + 1) / 2);
  const m = new THREE.Mesh(geo, stdMat(color, { roughness: 0.85 }));
  m.castShadow = true;
  return m;
}
/* v3: doors/windows/chimneys/porch posts collected into InstancedMesh (built together by finalizeHouseInst); shared materials keep their season reg */
const winMat = new THREE.MeshStandardMaterial({ roughness: 0.4, emissiveIntensity: 0 });
winMat.color = new THREE.Color(0x2e3c4c).convertSRGBToLinear(); winMat.emissive = new THREE.Color(0xffc46b).convertSRGBToLinear();
reg(winMat, 'emissiveIntensity', 'num', { summer: 0, autumn: 0.35, winter: 1.6, sunrise: 0.9 });
const windowMats = [winMat];
const porchLightMat = (function(){const m=new THREE.MeshStandardMaterial({emissiveIntensity:0}); m.color=new THREE.Color(0xfff1c4).convertSRGBToLinear(); m.emissive=new THREE.Color(0xffd27a).convertSRGBToLinear(); return m;})();
reg(porchLightMat, 'emissiveIntensity', 'num', { summer: 0, autumn: 0.6, winter: 2.4, sunrise: 1.2 });
const _pend = { win: [], door: [], chim: [], post: [], light: [] };
function _lw(cx, cz, baseY, rot, lx, ly, lz) { // house-local → world transform
  const c = Math.cos(rot), s = Math.sin(rot);
  return { x: cx + lx * c + lz * s, y: baseY + ly, z: cz - lx * s + lz * c, ry: rot };
}
function house(cfg) {
  const { x, z, w = 14, d = 10, hh = 4.2, rot = 0, wall = 0xdcd3bd, roof = 0x7a5240, porch = false, ramp = false, dish = false } = cfg;
  const g = new THREE.Group();
  const baseY = groundH(x, z);
  const base = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), stdMat(wall, { roughness: 0.9 }));
  base.position.y = hh / 2; base.castShadow = base.receiveShadow = true;
  g.add(base);
  const r = gableRoof(w, d, 3.2, roof);
  r.position.y = hh; g.add(r);
  // snow layer on roof: a slightly larger white copy
  const rs = gableRoof(w * 1.02, d * 1.02, 3.25, 0xf2f6fa);
  rs.position.y = hh + 0.12; rs.visible = false; g.add(rs); snowCaps.push(rs);
  // chimney / windows / door → instanced
  _pend.chim.push(_lw(x, z, baseY, rot, w * 0.28, hh + 2.2, d * 0.18));
  [[-w / 4, d / 2], [w / 4, d / 2], [-w / 4, -d / 2], [w / 4, -d / 2]].forEach(([wx, wz]) => {
    _pend.win.push(_lw(x, z, baseY, rot, wx, hh * 0.55, wz + (wz > 0 ? 0.05 : -0.05)));
  });
  _pend.door.push(_lw(x, z, baseY, rot, 0, 1.2, d / 2 + 0.06));
  if (porch) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(w * 0.6, 0.35, 2.6), stdMat(0xb9a789));
    p.position.set(0, 0.18, d / 2 + 1.4); p.receiveShadow = true; g.add(p);
    const roofP = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, 0.2, 3), stdMat(roof));
    roofP.position.set(0, 3.0, d / 2 + 1.4); roofP.castShadow = true; g.add(roofP);
    for (const sx of [-w * 0.28, w * 0.28]) _pend.post.push(_lw(x, z, baseY, rot, sx, 1.5, d / 2 + 2.4));
    _pend.light.push(_lw(x, z, baseY, rot, w * 0.2, 2.5, d / 2 + 0.2));
  }
  if (ramp) { // wheelchair ramp — Margaret's persona detail
    const rp = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.14, 5.6), stdMat(0xc9c2ae));
    rp.position.set(w * 0.42, 0.35, d / 2 + 2.6); rp.rotation.x = -0.13; g.add(rp);
    for (const rz of [0.6, 2.4, 4.4]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9), stdMat(0xe8e0cc));
      rail.position.set(w * 0.42 + 0.85, 0.8, d / 2 + rz); g.add(rail);
    }
  }
  if (dish) { // geek satellite dish
    const dishM = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8, 0, TAU, 0, Math.PI * 0.4), stdMat(0xcfd4da, { roughness: 0.4, metalness: 0.4 }));
    dishM.rotation.x = Math.PI * 0.9; dishM.position.set(-w * 0.3, hh + 2.6, -d * 0.2);
    g.add(dishM);
  }
  g.position.set(x, baseY, z);
  g.rotation.y = rot;
  world.add(g);
  addRectCol(x, z, w / 2 + 0.6, d / 2 + 0.6);
  return g;
}
function finalizeHouseInst() {
  if (_pend.win.length) instMesh(new THREE.BoxGeometry(1.5, 1.3, 0.15), winMat, _pend.win, { cast: false });
  if (_pend.door.length) instMesh(new THREE.BoxGeometry(1.5, 2.4, 0.18), stdMat(0x54432e), _pend.door, { cast: false });
  if (_pend.chim.length) instMesh(new THREE.BoxGeometry(1.1, 2.6, 1.1), stdMat(0x8d6b57), _pend.chim);
  if (_pend.post.length) instMesh(new THREE.CylinderGeometry(0.12, 0.12, 2.8), stdMat(0xe8e0cc), _pend.post, { cast: false });
  if (_pend.light.length) instMesh(new THREE.SphereGeometry(0.22, 8, 8), porchLightMat, _pend.light, { cast: false });
  _pend.win = []; _pend.door = []; _pend.chim = []; _pend.post = []; _pend.light = [];
}

/* ---------- props (v3: repeated small items collected → InstancedMesh) ---------- */
const _mbT = [];
function mailbox(x, z) { _mbT.push({ x, y: groundH(x, z), z, ry: rand(-0.2, 0.2) }); }
function finalizeMailboxes() {
  if (!_mbT.length) return;
  const post = new THREE.CylinderGeometry(0.07, 0.07, 1.1); post.translate(0, 0.55, 0);
  const box = new THREE.BoxGeometry(0.6, 0.35, 0.35); box.translate(0, 1.2, 0);
  const flag = new THREE.BoxGeometry(0.06, 0.22, 0.05); flag.translate(0.2, 1.42, 0.2);
  instMesh(post, stdMat(0x5c4a33), _mbT, { cast: false });
  instMesh(box, stdMat(0x35404b, { metalness: 0.3, roughness: 0.5 }), _mbT);
  instMesh(flag, stdMat(0xd94f30), _mbT, { cast: false });
}
let _softTex = null;
function softDiscTex() {
  if (_softTex) return _softTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  _softTex = new THREE.CanvasTexture(c);
  return _softTex;
}
const lampHeadMat = new THREE.MeshStandardMaterial({ emissiveIntensity: 0 });
lampHeadMat.color = new THREE.Color(0xfff3cd).convertSRGBToLinear(); lampHeadMat.emissive = new THREE.Color(0xffdf9a).convertSRGBToLinear();
reg(lampHeadMat, 'emissiveIntensity', 'num', { summer: 0, autumn: 0.5, winter: 2.6, sunrise: 1.0 });
const lampGlowMat = new THREE.SpriteMaterial({ color: new THREE.Color(0xffd98a).convertSRGBToLinear(), transparent: true, opacity: 0, depthWrite: false });
reg(lampGlowMat, 'opacity', 'num', { summer: 0, autumn: 0.12, winter: 0.5, sunrise: 0.22 });
const _lampT = [];
function streetlamp(x, z) { // lamp arm faces the road center: rotY turns local +x toward the road side
  const ry = z > 0 ? Math.PI / 2 : -Math.PI / 2;
  _lampT.push({ x, y: groundH(x, z), z, ry });
  addCircleCol(x, z, 0.4);
}
function finalizeStreetlamps() {
  if (!_lampT.length) return;
  const pole = new THREE.CylinderGeometry(0.11, 0.14, 5.6); pole.translate(0, 2.8, 0);
  const arm = new THREE.BoxGeometry(1.4, 0.12, 0.12); arm.translate(0.6, 5.5, 0);
  const head = new THREE.SphereGeometry(0.26, 8, 8); head.translate(1.2, 5.4, 0);
  instMesh(pole, stdMat(0x30353b, { metalness: 0.4, roughness: 0.5 }), _lampT);
  instMesh(arm, stdMat(0x30353b), _lampT, { cast: false });
  instMesh(head, lampHeadMat, _lampT, { cast: false });
  lampGlowMat.map = softDiscTex();
  for (const t of _lampT) {
    const glow = new THREE.Sprite(lampGlowMat);
    glow.scale.set(6, 6, 1);
    glow.position.set(t.x + Math.cos(t.ry) * 1.2, t.y + 5.4, t.z - Math.sin(t.ry) * 1.2);
    world.add(glow);
  }
}
const _fbBedT = [], _fbFlowerT = [];
function flowerBed(x, z) {
  const y = groundH(x, z);
  _fbBedT.push({ x, y: y + 0.2, z });
  const cols = [0xe86a92, 0xf2c14e, 0xd9503f, 0xc084d8];
  for (let i = 0; i < 9; i++) {
    const a = rand(0, TAU), rr = rand(0.3, 1.7);
    _fbFlowerT.push({ x: x + Math.cos(a) * rr, y: y + 0.55, z: z + Math.sin(a) * rr, color: ccol(cols[i % cols.length]) });
  }
  addCircleCol(x, z, 2.5);
}
function finalizeFlowerBeds() {
  if (!_fbBedT.length) return;
  instMesh(new THREE.CylinderGeometry(2.2, 2.4, 0.4, 12), stdMat(0x6b4f36), _fbBedT, { cast: false, receive: true });
  instMesh(new THREE.SphereGeometry(0.24, 6, 5), stdMat(0xffffff, { roughness: 0.7 }), _fbFlowerT, { cast: false });
}
function pumpkin(x, z, s = 1) {
  const p = new THREE.Mesh(new THREE.SphereGeometry(0.5 * s, 10, 8), stdMat(0xe07b28, { roughness: 0.75 }));
  p.scale.y = 0.8;
  p.position.set(x, groundH(x, z) + 0.4 * s, z);
  p.castShadow = true;
  world.add(p);
}
function soccerGoal(x, z) {
  const g = new THREE.Group();
  const m = stdMat(0xf2efe4, { roughness: 0.6 });
  const geoV = new THREE.CylinderGeometry(0.09, 0.09, 2.2);
  for (const sx of [-2.4, 2.4]) {
    const p = new THREE.Mesh(geoV, m); p.position.set(sx, 1.1, 0); g.add(p);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 4.8), m);
  bar.rotation.z = Math.PI / 2; bar.position.y = 2.2; g.add(bar);
  g.position.set(x, groundH(x, z), z);
  world.add(g);
  return g;
}

/* ---------- yard detailing: bushes / rock clusters (aggregated into InstancedMesh) ---------- */
const bushGreenMat = stdMat(0x3f7a35, { roughness: 0.95 });
reg(bushGreenMat, 'color', 'color', { summer: ccol(0x3f7a35), autumn: ccol(0x8a6b2c), winter: ccol(0x4a4438), sunrise: ccol(0x4a4438) });
const bushPurpleMat = stdMat(0x9a6bc9, { roughness: 0.8 });
reg(bushPurpleMat, 'color', 'color', { summer: ccol(0x9a6bc9), autumn: ccol(0xb0568a), winter: ccol(0x6a5a70), sunrise: ccol(0x8a6a90) });
const _bushT = [], _bushPT = [], _rockT = [];
function bushCluster(x, z, purple = false) {
  const y = groundH(x, z);
  const n = 2 + (Math.random() * 3 | 0);
  for (let i = 0; i < n; i++) {
    const r = rand(0.5, 1.0);
    const bx = x + rand(-1.2, 1.2), bz = z + rand(-1.2, 1.2);
    _bushT.push({ x: bx, y: y + r * 0.7, z: bz, s: r, sy: r * 0.8 });
    if (purple && Math.random() < 0.7) _bushPT.push({ x: bx + rand(-0.3, 0.3), y: y + r * 1.15, z: bz + rand(-0.3, 0.3), s: r * 0.5 });
  }
  addCircleCol(x, z, 1.4);
}
function rockCluster(x, z, s = 1) {
  const y = groundH(x, z);
  const n = 2 + (Math.random() * 3 | 0);
  for (let i = 0; i < n; i++) {
    const r = rand(0.35, 0.8) * s;
    _rockT.push({ x: x + rand(-1, 1) * s, y: y + r * 0.35, z: z + rand(-1, 1) * s, s: r, sy: r * 0.7, ry: rand(0, 3), rx: rand(0, 0.4) });
  }
  addCircleCol(x, z, 1.3 * s);
}
function finalizeShrubs() {
  if (_bushT.length) instMesh(new THREE.SphereGeometry(1, 8, 6), bushGreenMat, _bushT);
  if (_bushPT.length) instMesh(new THREE.SphereGeometry(1, 7, 5), bushPurpleMat, _bushPT, { cast: false });
  if (_rockT.length) instMesh(new THREE.DodecahedronGeometry(1, 0), stdMat(0x9a958c, { roughness: 0.95 }), _rockT);
}

/* ---------- Henderson estate low stone wall (v3: along the four lot edges; south wall driveway gap x[60,69]) ---------- */
function estateWall() {
  const wm = stdMat(0xb8b2a4, { roughness: 0.9 });
  const segs = [
    [-8, 12, 60, 12], [69, 12, 124, 12],       // south wall (driveway opening x 60..69)
    [124, 12, 124, 124], [-8, 12, -8, 124],    // east / west
    [-8, 124, 124, 124]                        // north (hilltop)
  ];
  // whole-segment colliders
  addRectCol(26, 12, 34, 0.45);      // south-left x[-8,60]
  addRectCol(96.5, 12, 27.5, 0.45);  // south-right x[69,124]
  addRectCol(124, 68, 0.45, 56);     // east
  addRectCol(-8, 68, 0.45, 56);      // west
  addRectCol(58, 124, 66, 0.45);     // north
  const blocks = [];
  for (const [x1, z1, x2, z2] of segs) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const n = Math.ceil(len / 6);
    const horiz = Math.abs(x2 - x1) > 0;
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const mx = lerp(x1, x2, (t0 + t1) / 2), mz = lerp(z1, z2, (t0 + t1) / 2);
      blocks.push({ x: mx, y: groundH(mx, mz) + 0.45, z: mz, ry: horiz ? 0 : Math.PI / 2, s: (len / n - 0.3) / 5.7 });
    }
  }
  // base block 5.7×0.9×0.5, scaled by segment length
  const geo = new THREE.BoxGeometry(5.7, 0.9, 0.5);
  const m = instMesh(geo, wm, blocks.map(b => ({ ...b, sy: 1 })), { receive: true });
  return m;
}
estateWall();

/* ---------- No-Go Zone (visible in map mode, semi-transparent red) ---------- */
const noGoZones = [];
function noGo(x, z, w, d) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe8452e).convertSRGBToLinear(), transparent: true, opacity: 0.3, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, groundH(x, z) + 0.25, z);
  m.visible = false;
  world.add(m);
  const edges = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-w/2, 0, -d/2), new THREE.Vector3(w/2, 0, -d/2),
    new THREE.Vector3(w/2, 0, d/2), new THREE.Vector3(-w/2, 0, d/2)
  ]), new THREE.LineBasicMaterial({ color: new THREE.Color(0xe8452e).convertSRGBToLinear() }));
  edges.position.copy(m.position); edges.position.y += 0.05;
  edges.visible = false;
  world.add(edges);
  noGoZones.push(m, edges);
}
noGo(30, 86, 24, 24);   // pond no-go zone (v3)
noGo(84, 33, 9, 6);     // in front of the garage (v3)
/* charging dock / RTK map icons (visible in map mode) */
const mapIcons = [];
function mapIcon(emojiText, color, x, z, y) {
  const c = document.createElement('canvas'); c.width = 96; c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.roundRect(8, 8, 80, 80, 20); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 5; ctx.stroke();
  ctx.font = '46px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(emojiText, 48, 52);
  const tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(7, 7, 1); s.position.set(x, y, z); s.visible = false;
  world.add(s); mapIcons.push(s);
}
mapIcon('⚡', '#2f7de0', 196, -24, 10);
mapIcon('📡', '#f2a63c', 204, -30, 12);

/* ---------- pond (Henderson, v3: (30,86) r9) ---------- */
(function pond() {
  const w = new THREE.Mesh(new THREE.CircleGeometry(8.5, 30), lakeMat);
  w.rotation.x = -Math.PI / 2; w.position.set(30, 0.16, 86);
  world.add(w);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(8.6, 0.5, 8, 30), stdMat(0x9a8c72));
  rim.rotation.x = -Math.PI / 2; rim.position.set(30, 0.2, 86);
  world.add(rim);
  addCircleCol(30, 86, 9.3);
})();

/* ---------- stuck wheeled competitor (easter egg on the slope, v3: (60,108)) ---------- */
const competitor = new THREE.Group();
(function buildCompetitor() {
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.6, 1.1), stdMat(0xe8e6e0, { roughness: 0.5 }));
  body.position.y = 0.55; body.castShadow = true;
  competitor.add(body);
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.25, 0.8), stdMat(0x3d444c));
  top.position.y = 0.95; competitor.add(top);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 6), (function(){const m=new THREE.MeshStandardMaterial({emissiveIntensity:2}); m.color=new THREE.Color(0xff3b2f).convertSRGBToLinear(); m.emissive=m.color.clone(); return m;})());
  led.position.set(0.5, 1.05, 0); competitor.add(led);
  competitor.userData.led = led;
  const wg = new THREE.CylinderGeometry(0.28, 0.28, 0.16, 12);
  for (const [wx, wz] of [[-0.6, 0.55], [0.6, 0.55], [-0.6, -0.55], [0.6, -0.55]]) {
    const wheel = new THREE.Mesh(wg, stdMat(0x23262a));
    wheel.rotation.x = Math.PI / 2; wheel.position.set(wx, 0.28, wz);
    competitor.add(wheel);
  }
  const mud = new THREE.Mesh(new THREE.CircleGeometry(1.6, 14), stdMat(0x5d4a30, { roughness: 1 }));
  mud.rotation.x = -Math.PI / 2; mud.position.y = 0.03;
  competitor.add(mud);
  const gx = 60, gz = 108;
  competitor.position.set(gx, groundH(gx, gz) + 0.1, gz);
  competitor.rotation.set(0.42, 0.6, 0.18);
  world.add(competitor);
  addCircleCol(gx, gz, 1.4);
})();

/* ---------- RTK base station (v3: (204,-30)) ---------- */
(function rtk() {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.9), stdMat(0x9aa0a8, { metalness: 0.5, roughness: 0.4 }));
    const a = i / 3 * TAU;
    leg.position.set(Math.cos(a) * 0.5, 0.9, Math.sin(a) * 0.5);
    leg.rotation.z = Math.cos(a) * 0.3; leg.rotation.x = -Math.sin(a) * 0.3;
    g.add(leg);
  }
  const headM = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.5, 12), stdMat(0xffb800, { roughness: 0.5 }));
  headM.position.y = 2.0; headM.castShadow = true; g.add(headM);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9), stdMat(0x23262a));
  ant.position.y = 2.7; g.add(ant);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), (function(){const m=new THREE.MeshStandardMaterial({emissiveIntensity:2.5}); m.color=new THREE.Color(0x51e07c).convertSRGBToLinear(); m.emissive=m.color.clone(); return m;})());
  led.position.y = 3.15; g.add(led);
  g.userData.led = led;
  g.position.set(204, 0, -30);
  world.add(g);
  addCircleCol(204, -30, 0.8);
  world.userData.rtk = g;
})();

/* ---------- Yarbo dock + module rack (v3: dock(196,-24), rack(196,-18.4)) ---------- */
const DOCK = { x: 196, z: -24 };
const rackModules = {};
(function dock() {
  // pad 0.06 thin slab: new track-lug base 0.08 / snow-auger base 0.06; 0.18 thick would sink in (clipping fix)
  const pad = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.06, 5), stdMat(0x494f57, { roughness: 0.8 }));
  pad.position.set(DOCK.x, 0.03, DOCK.z); pad.receiveShadow = true;
  world.add(pad);
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.6, 0.5), stdMat(0x2c3036));
  post.position.set(DOCK.x - 2.6, 0.8, DOCK.z); post.castShadow = true;
  world.add(post);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.1, 0.12), (function(){const m=new THREE.MeshStandardMaterial({emissiveIntensity:1.6}); m.color=new THREE.Color(0x51e07c).convertSRGBToLinear(); m.emissive=m.color.clone(); return m;})());
  bar.position.set(DOCK.x - 2.2, 0.8, DOCK.z);
  world.add(bar);
  // sign
  const signPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.4), stdMat(0x2c3036));
  signPost.position.set(DOCK.x + 3.6, 1.2, DOCK.z - 2.6);
  world.add(signPost);
  const sign = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.0, 0.12), stdMat(0xffb800, { roughness: 0.55 }));
  sign.position.set(DOCK.x + 3.6, 2.5, DOCK.z - 2.6);
  sign.castShadow = true;
  world.add(sign);
  const signTex = textTex('YARBO DOCK', '#171204', 'rgba(0,0,0,0)', 220, 64, 800);
  const signFace = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.8), new THREE.MeshBasicMaterial({ map: signTex, transparent: true }));
  signFace.position.set(DOCK.x + 3.6, 2.5, DOCK.z - 2.52);
  world.add(signFace);
  // module rack: cradles with mini-modules
  const rack = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.3, 2.4), stdMat(0x63594a));
  frame.position.y = 0.55; frame.castShadow = true; rack.add(frame);
  for (const sx of [-3.4, 3.4]) {
    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.55, 2.2), stdMat(0x4e463a));
    legL.position.set(sx, 0.27, 0); rack.add(legL);
  }
  // auto-seat by bounding box: real bottom face rests on the board (clipping fix; modules won't sink or float even if reshaped); large parts scaled to 0.8
  const defs = [['mower', -3.6, 0.8], ['snow', -1.2, 0.8], ['blower', 1.2, 0.9], ['arm', 3.6, 0.9]];
  const _bb = new THREE.Box3();
  defs.forEach(([name, sx, sc]) => {
    const m = buildModuleMesh(name);
    m.scale.setScalar(sc);
    m.position.set(sx, 0, 0);
    rack.add(m);
    m.updateMatrixWorld(true);
    _bb.setFromObject(m);
    m.position.y = 0.71 - _bb.min.y;      // board surface 0.7 + 1cm margin
    rackModules[name] = m;
  });
  rack.position.set(DOCK.x, 0, DOCK.z + 5.6);
  world.add(rack);
  addRectCol(DOCK.x, DOCK.z + 5.6, 5.1, 1.5);
})();

function textTex(text, fg, bg, w = 256, h = 64, weight = 700) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (bg !== 'rgba(0,0,0,0)') { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h); }
  ctx.fillStyle = fg;
  ctx.font = `${weight} ${Math.floor(h * 0.55)}px "Avenir Next Condensed","Arial Narrow",sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

/* ---------- Yarbo robot ---------- */
function buildModuleMesh(name) {
  const g = new THREE.Group();
  const yel = stdMat(YARBO_YELLOW, { roughness: 0.5, metalness: 0.08 });
  const dark = stdMat(0x2b2f34, { roughness: 0.6 });
  if (name === 'mower') {
    // real Lawn Mower Pro low-poly (per Lawnmower pro.stp, measured 691 W × 745 L × 407 H):
    // rounded square deck (lower skirt + upper deck) + rear wedge motor hood + front-edge comb teeth + yellow front corners / side trim (colors per photos)
    const body = stdMat(0x181b1f, { roughness: 0.6, metalness: 0.15 });
    const gloss = stdMat(0x0e1013, { roughness: 0.3, metalness: 0.5 });
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.26, 2.15), body);
    skirt.position.y = -0.08; skirt.castShadow = true; g.add(skirt);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.3, 1.95), body);
    deck.position.y = 0.18; deck.castShadow = true; g.add(deck);
    const hump = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.4, 1.3), gloss);   // rear motor hood (low front, high rear)
    hump.position.set(-0.32, 0.5, 0); hump.rotation.z = 0.12; hump.castShadow = true; g.add(hump);
    const humpCap = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.16, 0.8), body);
    humpCap.position.set(-0.5, 0.74, 0); g.add(humpCap);
    for (const sz of [-0.78, 0.78]) {                                     // yellow front corners
      const corner = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.36), yel);
      corner.position.set(0.95, 0.05, sz); corner.castShadow = true; g.add(corner);
    }
    const sideY = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 2.22), yel);   // side waist yellow trim
    sideY.position.set(-0.75, 0.02, 0); g.add(sideY);
    for (let i = 0; i < 9; i++) {                                         // front-edge comb teeth
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.07), dark);
      tooth.position.set(1.18, -0.16, -0.8 + i * 0.2); tooth.castShadow = true; g.add(tooth);
    }
  } else if (name === 'snow') {
    // real Snow Blower low-poly (per snowblower.stp, measured 729 W × 534 L × 744 H):
    // wide-mouth auger housing (transverse spiral auger) + tubular front bumper bar + tall yellow discharge chute (with deflector)
    const body = stdMat(0x16181c, { roughness: 0.6, metalness: 0.15 });
    const rail = stdMat(0x3a3f46, { roughness: 0.5, metalness: 0.3 });
    // auger housing: back wall + two side walls + low-front/high-rear top hood
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.25, 2.3), body);
    back.position.set(-0.5, 0.15, 0); back.castShadow = true; g.add(back);
    for (const sz of [-1.1, 1.1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.2, 0.14), body);
      wall.position.set(0.05, 0.1, sz); wall.castShadow = true; g.add(wall);
      const yside = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.55, 0.16), yel);  // side-wall yellow trim (per photos)
      yside.position.set(0.42, 0.12, sz); g.add(yside);
    }
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 2.3), body);    // top hood (low front, high rear)
    hood.position.set(0.02, 0.72, 0); hood.rotation.z = -0.22; hood.castShadow = true; g.add(hood);
    // transverse spiral auger (axis Z = sideways) + spiral ridges + central gearbox
    const auger = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 2.05, 12), dark);
    auger.rotation.x = Math.PI / 2; auger.position.set(0.42, -0.22, 0); auger.castShadow = true; g.add(auger);
    for (const sz of [-0.7, 0, 0.7]) {
      const sp = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.05, 6, 12), rail);
      sp.position.set(0.42, -0.22, sz); g.add(sp);                        // spiral-ridge hint (perpendicular to auger axis)
    }
    const gearbox = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.34), rail);
    gearbox.position.set(0.55, -0.22, 0); g.add(gearbox);
    // tubular front bumper bar (U-shaped, dark-gray round tube per photos)
    const barF = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.55, 10), rail);
    barF.rotation.x = Math.PI / 2; barF.position.set(1.1, -0.38, 0); barF.castShadow = true; g.add(barF);
    for (const sz of [-1.22, 1.22]) {
      const barS = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.15, 10), rail);
      barS.rotation.z = Math.PI / 2; barS.position.set(0.55, -0.38, sz); g.add(barS);
    }
    // tall discharge chute (yellow, upright and leaning back + yellow deflector) — on the real machine the chute is about half the total height
    const chuteBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.5, 10), yel);
    chuteBase.position.set(-0.35, 0.95, 0.3); chuteBase.castShadow = true; g.add(chuteBase);
    const chute = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 1.15, 10), yel);
    chute.position.set(-0.18, 1.55, 0.3); chute.rotation.z = -0.3; chute.castShadow = true; g.add(chute);
    const deflector = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.3), yel);
    deflector.position.set(0.12, 2.08, 0.3); deflector.rotation.z = -0.55; g.add(deflector);
    g.userData.chuteTip = new THREE.Object3D();
    g.userData.chuteTip.position.set(0.2, 2.15, 0.3);
    g.add(g.userData.chuteTip);
  } else if (name === 'arm') {
    // A1 "Handy" robot arm: appearance remodeled after the physical SO-101 (the same real arm as the teleop console) --
    // white printed links + black servo blocks at each joint (STS3215) + white parallel gripper (black finger pads).
    // skeleton/interface unchanged: J1 yaw / J2 shoulder / J3 elbow / J4 wrist pitch / J5 wrist roll + fingerL/R open-close + tip + lens + armIdle.
    const light = stdMat(0xEDEFF2, { roughness: 0.45, metalness: 0.1 });  // white printed parts
    const blk = stdMat(0x17191d, { roughness: 0.5, metalness: 0.25 });    // black servos
    const Lu = 0.6, Lf = 0.62, Lw = 0.2, Lp = 0.14, Lfin = 0.3;           // upper arm / forearm / wrist / palm / finger (game proportions)
    const beam = (len) => { const b = new THREE.Mesh(new THREE.BoxGeometry(len, 0.18, 0.24), light); b.position.x = len / 2; b.castShadow = true; return b; };
    const servo = (s) => { // black servo block + white servo horn (rotation axis along z, matching the pitch axis)
      const grp = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.3 * s, 0.34 * s, 0.26 * s), blk); box.castShadow = true; grp.add(box);
      const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.09 * s, 0.09 * s, 0.29 * s, 12), light); horn.rotation.x = Math.PI / 2; grp.add(horn);
      return grp;
    };
    // front quick-swap mount structure (eliminates the "floating arm"): yellow quick-swap plate against the front + twin support beams holding the flange + bottom diagonal brace
    // (mounting the arm at front-bumper height is correct: mounted on the roof, the 1.86 reach can't touch the ground -- consistent with the physical arm's front-mount conclusion)
    const mountPlate = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 0.62), yel);
    mountPlate.position.set(-0.76, 0.1, 0); mountPlate.castShadow = true; g.add(mountPlate); // quick-swap plate (against the front face)
    for (const sz of [-0.18, 0.18]) {
      const rail2 = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.14, 0.14), blk);
      rail2.position.set(-0.33, -0.02, sz); rail2.castShadow = true; g.add(rail2);           // twin support beams -> under the flange
    }
    const gusset = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.4), blk);
    gusset.position.set(-0.55, -0.14, 0); gusset.rotation.z = 0.3; gusset.castShadow = true; g.add(gusset); // bottom diagonal brace
    // base: white flange + black J1 servo (vertical) + white servo horn
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.12, 16), light); flange.castShadow = true; g.add(flange);
    const baseServo = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.3), blk); baseServo.position.y = 0.3; baseServo.castShadow = true; g.add(baseServo);
    const baseHorn = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.1, 12), light); baseHorn.position.y = 0.54; g.add(baseHorn);
    // J1 base yaw (about the vertical Y)
    const J1 = new THREE.Group(); J1.position.y = 0.56; g.add(J1);
    // J2 shoulder pitch (about z): black servo + white upper arm
    const J2 = new THREE.Group(); J1.add(J2);
    J2.add(servo(1.15));
    J2.add(beam(Lu));                       // upper arm
    // J3 elbow pitch: black servo + white forearm
    const J3 = new THREE.Group(); J3.position.x = Lu; J2.add(J3);
    J3.add(servo(1.0));
    J3.add(beam(Lf));                       // forearm
    // J4 wrist pitch: black servo + wrist eye-in-hand camera (blue breathing lens)
    const J4 = new THREE.Group(); J4.position.x = Lf; J3.add(J4);
    J4.add(servo(0.85));
    const lensM = new THREE.MeshStandardMaterial({ emissiveIntensity: 1.6 });
    lensM.color = new THREE.Color(0x36c6ff).convertSRGBToLinear(); lensM.emissive = lensM.color.clone();
    const camBox = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.14), blk); camBox.position.set(0.1, 0.16, 0); J4.add(camBox);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 10), lensM); lens.position.set(0.18, 0.16, 0); lens.rotation.z = Math.PI / 2; J4.add(lens);
    g.userData.lens = lensM;
    // J5 wrist roll (about the tool axis = local x): black roll servo + white palm
    const J5 = new THREE.Group(); J5.position.x = Lw; J4.add(J5);
    const rollServo = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 0.22), blk); rollServo.position.x = -0.02; rollServo.castShadow = true; J5.add(rollServo);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(Lp, 0.24, 0.32), light); palm.position.x = Lp / 2 + 0.06; palm.castShadow = true; J5.add(palm);
    // two-finger parallel gripper (white finger bones + converging white fingertips + inward-facing black pads), opening ±open
    const fingers = [];
    for (const sz of [-1, 1]) {
      const f = new THREE.Group(); f.position.set(Lp, 0, sz * 0.16); J5.add(f);
      const bone = new THREE.Mesh(new THREE.BoxGeometry(Lfin * 0.75, 0.15, 0.07), light); bone.position.x = Lfin * 0.375; bone.castShadow = true; f.add(bone);
      const tipSeg = new THREE.Mesh(new THREE.BoxGeometry(Lfin * 0.32, 0.13, 0.06), light);
      tipSeg.position.set(Lfin * 0.86, 0, -sz * 0.035); tipSeg.rotation.y = sz * 0.35; tipSeg.castShadow = true; f.add(tipSeg); // fingertips tuck inward (SO-101 trait)
      const pad = new THREE.Mesh(new THREE.BoxGeometry(Lfin * 0.55, 0.09, 0.025), blk); pad.position.set(Lfin * 0.42, 0, -sz * 0.045); f.add(pad); // black finger pads face inward
      f.userData.open = sz * 0.16;
      fingers.push(f);
    }
    // fingertip anchor (for grasping)
    const tip = new THREE.Object3D(); tip.position.set(Lp + Lfin, 0, 0); J5.add(tip);
    g.userData.joints = { J1, J2, J3, J4, J5, fingerL: fingers[0], fingerR: fingers[1], tip, lens: lensM };
    // stowed/idle pose: folded into a compact "raised" state (not dragging on the ground); the grasp animation starts from here
    J2.rotation.z = 0.55; J3.rotation.z = -1.9; J4.rotation.z = 0.5;
    g.userData.armIdle = { J1: 0, J2: 0.55, J3: -1.9, J4: 0.5, J5: 0, open: 0.16 };
  } else { // blower
    // real Blower low-poly (model file was encrypted and unavailable; rebuilt from official product photos):
    // dark volute fan (transverse) + yellow center cap / intake ring + lower-front blow tube (yellow mouth)
    const body = stdMat(0x16181c, { roughness: 0.55, metalness: 0.2 });
    const rail = stdMat(0x3a3f46, { roughness: 0.5, metalness: 0.3 });
    const volute = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.55, 16), body);
    volute.rotation.x = Math.PI / 2; volute.castShadow = true; g.add(volute);
    const voluteBox = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.75, 0.56), body);  // volute lower expansion
    voluteBox.position.set(0.1, -0.25, 0); voluteBox.castShadow = true; g.add(voluteBox);
    const capY = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.6, 12), yel); // yellow center cap
    capY.rotation.x = Math.PI / 2; g.add(capY);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.05, 8, 16), rail);     // intake ring
    ring.position.z = 0.29; g.add(ring);
    const ring2 = ring.clone(); ring2.position.z = -0.29; g.add(ring2);
    const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.26, 1.05, 10), body); // blow tube (front lower)
    noz.position.set(0.62, -0.42, 0); noz.rotation.z = -1.1; noz.castShadow = true; g.add(noz);
    const nozTip = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.14, 10), yel); // yellow nozzle mouth
    nozTip.position.set(1.04, -0.62, 0); nozTip.rotation.z = -1.1; g.add(nozTip);
  }
  return g;
}
// ==== track rolling: lug blocks travel along the loop belt, phase driven by drive speed (see game_b drive update) ====
const TREAD = []; let treadPhase = 0;
const TREAD_R = 0.36, TREAD_YC = 0.5, TREAD_LS = 1.98, TREAD_N = 30, TREAD_P = 2 * TREAD_LS + 2 * Math.PI * TREAD_R;
function beltPt(s) {            // arc length s -> a point on the belt loop (X-Y plane) + tangent angle (about Z)
  const r = TREAD_R, yc = TREAD_YC, Ls = TREAD_LS, arc = Math.PI * r;
  s = ((s % TREAD_P) + TREAD_P) % TREAD_P;
  let X, Y, Tx, Ty;
  if (s < Ls) { X = -Ls / 2 + s; Y = yc + r; Tx = 1; Ty = 0; }
  else if (s < Ls + arc) { const t = (s - Ls) / r; X = Ls / 2 + r * Math.sin(t); Y = yc + r * Math.cos(t); Tx = Math.cos(t); Ty = -Math.sin(t); }
  else if (s < 2 * Ls + arc) { X = Ls / 2 - (s - Ls - arc); Y = yc - r; Tx = -1; Ty = 0; }
  else { const t = (s - 2 * Ls - arc) / r; X = -Ls / 2 - r * Math.sin(t); Y = yc - r * Math.cos(t); Tx = -Math.cos(t); Ty = Math.sin(t); }
  return { X, Y, ang: Math.atan2(Ty, Tx) };
}
function layTread(p) {
  for (const L of TREAD) { const b = beltPt(L.i / TREAD_N * TREAD_P + p); L.mesh.position.set(b.X, b.Y, L.side * 0.95); L.mesh.rotation.set(0, 0, b.ang); }
}

const robot = new THREE.Group();
const robotState = {
  x: DOCK.x, z: DOCK.z, heading: Math.PI, speed: 0,
  module: 'mower', pitch: 0, roll: 0
};
const moduleMeshes = {};
(function buildYarbo() {
  const yel = stdMat(YARBO_YELLOW, { roughness: 0.45, metalness: 0.1 });
  const dark = stdMat(0x24282d, { roughness: 0.75 });
  // body -- real Yarbo Core low-poly: dark layered chassis + yellow panels on both sides + front stereo cameras (colors per photos)
  const gloss = stdMat(0x101216, { roughness: 0.3, metalness: 0.5 });
  const lensM = stdMat(0x2f76c8, { roughness: 0.2, metalness: 0.7 });
  // reshaped per the core.stp four-view reference: body narrowed to nest between the two beefy tracks (no longer a wide cover over small tracks), wedge-shaped sloped front
  const belly = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.5, 1.24), dark);  // low chassis (nested between the tracks)
  belly.position.y = 0.53; belly.castShadow = true; robot.add(belly);
  const midb = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.42, 1.2), dark);   // mid body
  midb.position.y = 0.95; midb.castShadow = true; robot.add(midb);
  const pod = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.42, 1.06), dark);  // rear electronics bay (-X, antennas mounted on top)
  pod.position.set(-0.62, 1.28, 0); pod.castShadow = true; robot.add(pod);
  const front = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.5, 1.26), gloss);// front sensor shell (+X)
  front.position.set(1.08, 0.92, 0); front.castShadow = true; robot.add(front);
  const hoodSlope = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 1.24), dark); // front sloped hood (wedge per the real machine)
  hoodSlope.position.set(1.02, 1.22, 0); hoodSlope.rotation.z = -0.3; hoodSlope.castShadow = true; robot.add(hoodSlope);
  for (const sz of [-0.65, 0.65]) {                                          // yellow panels on both sides (body-hugging)
    const yb = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.42, 0.1), yel);
    yb.position.set(0.15, 0.62, sz); yb.castShadow = true; robot.add(yb);
  }
  for (const lz of [-0.24, 0.24]) {                                          // front stereo cameras (+X face)
    const ln = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 12), lensM);
    ln.rotation.z = Math.PI / 2; ln.position.set(1.4, 0.92, lz); robot.add(ln);
  }
  const estop = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 12), stdMat(0xcc1a12, { roughness: 0.4 }));
  estop.position.set(-0.5, 1.55, 0.32); robot.add(estop);                    // red e-stop (sits atop the electronics bay)
  const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.14, 14), gloss);
  dome.position.set(-0.78, 1.56, -0.2); robot.add(dome);                     // sensor dome
  // brand plate
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.34), new THREE.MeshBasicMaterial({ map: textTex('YARBO', '#171204', 'rgba(0,0,0,0)', 200, 52, 800), transparent: true }));
  plate.position.set(0, 1.02, 0.71); robot.add(plate);                       // stuck to the outer side of the yellow panel (float fix)
  const plate2 = plate.clone(); plate2.rotation.y = Math.PI; plate2.position.z = -0.71; robot.add(plate2);
  robot.userData.setPlateName = function (name) {
    const tex = textTex(name.slice(0, 8), '#171204', 'rgba(0,0,0,0)', 200, 52, 800);
    plate.material.map = tex; plate.material.needsUpdate = true;
    plate2.material = plate.material;
  };
  // tracks -- loop lugged belts (roll with driving, see layTread): dark belt body + front/rear drive wheels + ring of lug blocks
  for (const side of [-1, 1]) {
    const sz = side * 0.95;
    const base = new THREE.Mesh(new THREE.BoxGeometry(TREAD_LS, 2 * TREAD_R - 0.06, 0.58), stdMat(0x0f1013, { roughness: 0.85 }));
    base.position.set(0, TREAD_YC, sz); base.castShadow = true; robot.add(base);
    for (const wx of [-TREAD_LS / 2, TREAD_LS / 2]) {
      const wh = new THREE.Mesh(new THREE.CylinderGeometry(TREAD_R, TREAD_R, 0.62, 16), stdMat(0x141519));
      wh.rotation.x = Math.PI / 2; wh.position.set(wx, TREAD_YC, sz); wh.castShadow = true; robot.add(wh);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.64, 12), stdMat(0x2a2d33));
      hub.rotation.x = Math.PI / 2; hub.position.set(wx, TREAD_YC, sz); robot.add(hub);
    }
    for (let i = 0; i < TREAD_N; i++) {
      const lug = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.62), stdMat(0x3a3f46, { roughness: 0.7 }));
      lug.castShadow = true; robot.add(lug); TREAD.push({ mesh: lug, side, i });
    }
    const fender = new THREE.Mesh(new THREE.BoxGeometry(TREAD_LS + 0.5, 0.07, 0.66), dark); // track fender (per the real machine)
    fender.position.set(0, TREAD_YC + TREAD_R + 0.16, sz); fender.castShadow = true; robot.add(fender);
  }
  layTread(0);
  // RTK antenna mast (short flexible version, matching the real product)
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.0), dark);
  mast.position.set(-0.8, 1.95, 0.45); robot.add(mast);
  const antHead = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), stdMat(0xf2efe4, { roughness: 0.4 }));
  antHead.position.set(-0.8, 2.5, 0.45); robot.add(antHead);
  const mast2 = mast.clone(); mast2.position.x = -0.8; mast2.position.z = -0.45; robot.add(mast2);
  const antHead2 = antHead.clone(); antHead2.position.z = -0.45; robot.add(antHead2);
  // status LED
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), (function(){const m=new THREE.MeshStandardMaterial({emissiveIntensity:2}); m.color=new THREE.Color(0x51e07c).convertSRGBToLinear(); m.emissive=m.color.clone(); return m;})());
  led.position.set(-0.2, 1.53, 0.45); robot.add(led);
  robot.userData.led = led;
  // headlights
  const hl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.9), (function(){const m=new THREE.MeshStandardMaterial({emissiveIntensity:0.4}); m.color=new THREE.Color(0xfff6d8).convertSRGBToLinear(); m.emissive=new THREE.Color(0xfff1bd).convertSRGBToLinear(); return m;})());
  hl.position.set(1.37, 0.95, 0); robot.add(hl);                             // stuck to the front face (float fix)
  reg(hl.material, 'emissiveIntensity', 'num', { summer: 0.35, autumn: 0.8, winter: 3.0, sunrise: 1.4 });
  const beam = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDiscTex(), color: new THREE.Color(0xfff0c0).convertSRGBToLinear(), transparent: true, opacity: 0, depthWrite: false }));
  beam.scale.set(7, 4, 1); beam.position.set(3.4, 0.8, 0);
  reg(beam.material, 'opacity', 'num', { summer: 0, autumn: 0.05, winter: 0.3, sunrise: 0.1 });
  robot.add(beam);
  // modules (front mounted)
  for (const name of ['mower', 'snow', 'blower', 'arm']) {
    const m = buildModuleMesh(name);
    m.position.set(2.15, name === 'mower' ? 0.35 : name === 'arm' ? 0.55 : 0.62, 0);
    m.visible = false;
    robot.add(m);
    moduleMeshes[name] = m;
  }
  moduleMeshes.mower.visible = true;
  rackModules.mower.visible = false;
  robot.position.set(robotState.x, 0, robotState.z);
  world.add(robot);
})();
const MODULE_INFO = {
  mower: { label: 'M1 Mower', color: 0x8CC26B },
  snow: { label: 'S1 Snow Blower', color: 0x9FC9FF },
  blower: { label: 'B1 Leaf Blower', color: 0xE8913A },
  arm: { label: 'A1 Handy Arm', color: 0x36C6FF },
};
let swapPop = 0;
function setModule(name) {
  if (robotState.module === name) return;
  for (const k of Object.keys(moduleMeshes)) {
    moduleMeshes[k].visible = k === name;
    if (rackModules[k]) rackModules[k].visible = k !== name;
  }
  robotState.module = name;
  swapPop = 1;
  $('modVal').textContent = MODULE_INFO[name].label;
  sfx('swap');
}

/* ---------- work zones (paintable canvases) ---------- */
class WorkZone {
  constructor(cfg) {
    Object.assign(this, cfg); // {minX,maxX,minZ,maxZ, res, maskFn?, drawBase(ctx,W,H,toPx), transparent?}
    if (!this.maskFn) this.maskFn = () => true; // v3: maskFn optional
    this.w = this.maxX - this.minX; this.d = this.maxZ - this.minZ;
    const c = document.createElement('canvas');
    c.width = c.height = this.res;
    this.cv = c; this.ctx = c.getContext('2d');
    this.tex = new THREE.CanvasTexture(c);
    this.tex.encoding = THREE.sRGBEncoding;
    this.tex.anisotropy = 4;
    const seg = Math.max(8, Math.floor(this.w / 4));
    const geo = new THREE.PlaneGeometry(this.w, this.d, seg, Math.max(8, Math.floor(this.d / 4)));
    geo.rotateX(-Math.PI / 2);
    const cx = (this.minX + this.maxX) / 2, cz = (this.minZ + this.maxZ) / 2;
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, groundH(cx + pos.getX(i), cz + pos.getZ(i)) + 0.09);
    geo.computeVertexNormals();
    this.mat = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.95, transparent: !!cfg.transparent });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.position.set(cx, 0, cz);
    this.mesh.receiveShadow = true;
    world.add(this.mesh);
    // coverage grid
    this.cell = 2;
    this.gw = Math.ceil(this.w / this.cell); this.gd = Math.ceil(this.d / this.cell);
    this.grid = new Uint8Array(this.gw * this.gd);
    this.total = 0; this.done = 0;
    for (let gz = 0; gz < this.gd; gz++) for (let gx = 0; gx < this.gw; gx++) {
      const wx = this.minX + (gx + 0.5) * this.cell, wz = this.minZ + (gz + 0.5) * this.cell;
      if (this.maskFn(wx, wz)) { this.grid[gz * this.gw + gx] = 1; this.total++; }
    }
    this.repaintBase();
  }
  toPx(x, z) { return [(x - this.minX) / this.w * this.res, (z - this.minZ) / this.d * this.res]; }
  repaintBase() {
    this.drawBase(this.ctx, this.res, this.res, (x, z) => this.toPx(x, z));
    this.tex.needsUpdate = true;
  }
  contains(x, z) { return x > this.minX && x < this.maxX && z > this.minZ && z < this.maxZ && this.maskFn(x, z); }
  // stamp work at world pos; returns count of newly covered cells
  stamp(x, z, heading, radius, drawFn) {
    const [px, pz] = this.toPx(x, z);
    const pr = radius / this.w * this.res;
    if (this.clip) {
      this.ctx.save(); this.ctx.beginPath();
      this.clip(this.ctx, (wx, wz) => this.toPx(wx, wz));
      this.ctx.clip(this.clipRule || 'nonzero');
      drawFn(this.ctx, px, pz, pr, heading);
      this.ctx.restore();
    } else drawFn(this.ctx, px, pz, pr, heading);
    this.tex.needsUpdate = true;
    let fresh = 0;
    const gr = Math.ceil(radius / this.cell);
    const cgx = Math.floor((x - this.minX) / this.cell), cgz = Math.floor((z - this.minZ) / this.cell);
    for (let dz = -gr; dz <= gr; dz++) for (let dx = -gr; dx <= gr; dx++) {
      const gx = cgx + dx, gz = cgz + dz;
      if (gx < 0 || gz < 0 || gx >= this.gw || gz >= this.gd) continue;
      const wx = this.minX + (gx + 0.5) * this.cell, wz = this.minZ + (gz + 0.5) * this.cell;
      if (Math.hypot(wx - x, wz - z) > radius + this.cell * 0.4) continue;
      const idx = gz * this.gw + gx;
      if (this.grid[idx] === 1) { this.grid[idx] = 2; this.done++; fresh++; }
    }
    return fresh;
  }
  pct() { return this.total ? this.done / this.total : 0; }
  // autopilot gives up on unreachable obstacle cells within the zone (e.g. the garage): removes the cell from the denominator (total--), not counted toward done -- completion = true coverage of the reachable area, no cheating.
  // cap: give up at most 12% cumulatively, to stop autopilot from "clearing" the level too early when it gets stuck (better to TIMEOUT than fake completion).
  skipUnreachable(x, z, r) {
    if (this.total0 === undefined) this.total0 = this.total;
    if (this.skipped === undefined) this.skipped = 0;
    if (this.skipped > this.total0 * 0.12) return 0;
    const gr = Math.ceil(r / this.cell);
    const cgx = Math.floor((x - this.minX) / this.cell), cgz = Math.floor((z - this.minZ) / this.cell);
    let n = 0;
    for (let dz = -gr; dz <= gr; dz++) for (let dx = -gr; dx <= gr; dx++) {
      const gx = cgx + dx, gz = cgz + dz;
      if (gx < 0 || gz < 0 || gx >= this.gw || gz >= this.gd) continue;
      const wx = this.minX + (gx + 0.5) * this.cell, wz = this.minZ + (gz + 0.5) * this.cell;
      if (Math.hypot(wx - x, wz - z) > r) continue;
      const idx = gz * this.gw + gx;
      if (this.grid[idx] === 1) { this.grid[idx] = 0; this.total--; this.skipped++; n++; }
    }
    return n;
  }
  nearestRemaining(x, z, jitter = 0) {
    const top = []; // keep the k nearest
    const k = jitter ? 6 : 1;
    for (let gz = 0; gz < this.gd; gz++) for (let gx = 0; gx < this.gw; gx++) {
      if (this.grid[gz * this.gw + gx] !== 1) continue;
      const wx = this.minX + (gx + 0.5) * this.cell, wz = this.minZ + (gz + 0.5) * this.cell;
      const d = (wx - x) * (wx - x) + (wz - z) * (wz - z);
      if (top.length < k || d < top[top.length - 1].d) {
        top.push({ d, wx, wz });
        top.sort((p, q) => p.d - q.d);
        if (top.length > k) top.pop();
      }
    }
    if (!top.length) return null;
    const pick = top[(Math.random() * top.length) | 0];
    return [pick.wx, pick.wz];
  }
  reset() { for (let i = 0; i < this.grid.length; i++) if (this.grid[i] === 2) this.grid[i] = 1; this.done = 0; this.repaintBase(); }
}

/* grass noise painter */
function paintGrass(ctx, W, H, base = '#699a3f', dark = '#5e8c39') {
  ctx.fillStyle = base; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = dark;
  for (let i = 0; i < W * 2.2; i++) {
    ctx.globalAlpha = rand(0.08, 0.3);
    const x = Math.random() * W, y = Math.random() * H;
    ctx.fillRect(x, y, rand(2, 7), rand(2, 7));
  }
  ctx.globalAlpha = 1;
}

/* Henderson estate mow zone (v3 contract: x[16,104] z[12,60], clip house/porch/garage/driveway/two flower beds) */
const HOUSE_H = { x: 58, z: 44, hw: 8.9, hz: 6.9 };
const GARAGE_H = { x: 84, z: 26, hw: 4.5, hz: 4.5 };
const FLOWER_BEDS = [[40, 38], [84, 60]];
const zoneMow = new WorkZone({
  minX: 16, maxX: 104, minZ: 12, maxZ: 60, res: 1024,
  maskFn(x, z) {
    if (Math.abs(x - HOUSE_H.x) < HOUSE_H.hw + 1 && Math.abs(z - HOUSE_H.z) < HOUSE_H.hz + 1) return false; // house
    if (x > 52.5 && x < 63.5 && z > 34.5 && z < 37.5) return false; // porch (south side)
    if (Math.abs(x - GARAGE_H.x) < GARAGE_H.hw && Math.abs(z - GARAGE_H.z) < GARAGE_H.hz) return false; // garage
    if (x > 61 && x < 68 && z < 38) return false; // driveway
    for (const [fx, fz] of FLOWER_BEDS) if (Math.hypot(x - fx, z - fz) < 3) return false; // flower beds
    return true;
  },
  drawBase(ctx, W, H, toPx) {
    paintGrass(ctx, W, H, '#699a3f', '#5e8c39');
  }
});
zoneMow.clipRule = 'evenodd';
zoneMow.clip = (ctx, toPx) => {
  let [x1, y1] = toPx(zoneMow.minX, zoneMow.minZ), [x2, y2] = toPx(zoneMow.maxX, zoneMow.maxZ);
  ctx.rect(x1, y1, x2 - x1, y2 - y1);
  [x1, y1] = toPx(HOUSE_H.x - HOUSE_H.hw - 1, HOUSE_H.z - HOUSE_H.hz - 1); [x2, y2] = toPx(HOUSE_H.x + HOUSE_H.hw + 1, HOUSE_H.z + HOUSE_H.hz + 1);
  ctx.rect(x1, y1, x2 - x1, y2 - y1);
  [x1, y1] = toPx(52.5, 34.5); [x2, y2] = toPx(63.5, 37.5);
  ctx.rect(x1, y1, x2 - x1, y2 - y1);
  [x1, y1] = toPx(GARAGE_H.x - GARAGE_H.hw, GARAGE_H.z - GARAGE_H.hz); [x2, y2] = toPx(GARAGE_H.x + GARAGE_H.hw, GARAGE_H.z + GARAGE_H.hz);
  ctx.rect(x1, y1, x2 - x1, y2 - y1);
  [x1, y1] = toPx(61, zoneMow.minZ); [x2, y2] = toPx(68, 38);
  ctx.rect(x1, y1, x2 - x1, y2 - y1);
  for (const [fx, fz] of FLOWER_BEDS) {
    const [pcx, pcy] = toPx(fx, fz); const [pex] = toPx(fx + 3, fz);
    ctx.moveTo(pex, pcy); ctx.arc(pcx, pcy, pex - pcx, 0, TAU);
  }
};
reg(zoneMow.mat, 'color', 'color', { summer: ccol(0xffffff), autumn: ccol(0xe2d3ac), winter: ccol(0xf0f4f8), sunrise: ccol(0xfff0dd) });

/* Dave leaf zone (v3 contract: x[-140,-64] z[14,64], clip house/driveway) */
const HOUSE_D = { x: -94, z: 52, hw: 7.9, hz: 5.9 };
const zoneLeaf = new WorkZone({
  minX: -140, maxX: -64, minZ: 14, maxZ: 64, res: 768,
  maskFn(x, z) {
    if (Math.abs(x - HOUSE_D.x) < HOUSE_D.hw + 1 && Math.abs(z - HOUSE_D.z) < HOUSE_D.hz + 1) return false;
    if (x > -89 && x < -82 && z < 46) return false; // driveway
    return true;
  },
  drawBase(ctx, W, H) { paintGrass(ctx, W, H, '#699a3f', '#5e8c39'); }
});
zoneLeaf.clipRule = 'evenodd';
zoneLeaf.clip = (ctx, toPx) => {
  let [x1, y1] = toPx(zoneLeaf.minX, zoneLeaf.minZ), [x2, y2] = toPx(zoneLeaf.maxX, zoneLeaf.maxZ);
  ctx.rect(x1, y1, x2 - x1, y2 - y1);
  [x1, y1] = toPx(HOUSE_D.x - HOUSE_D.hw - 1, HOUSE_D.z - HOUSE_D.hz - 1); [x2, y2] = toPx(HOUSE_D.x + HOUSE_D.hw + 1, HOUSE_D.z + HOUSE_D.hz + 1);
  ctx.rect(x1, y1, x2 - x1, y2 - y1);
  [x1, y1] = toPx(-89, zoneLeaf.minZ); [x2, y2] = toPx(-82, 46);
  ctx.rect(x1, y1, x2 - x1, y2 - y1);
};
reg(zoneLeaf.mat, 'color', 'color', { summer: ccol(0xffffff), autumn: ccol(0xe8d8a8), winter: ccol(0xf0f4f8), sunrise: ccol(0xfff0dd) });
function scatterLeaves() {
  const ctx = zoneLeaf.ctx, R = zoneLeaf.res;
  const cols = ['#c46a24', '#b3491f', '#d29a2b', '#9c6b1e', '#c9812d'];
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * R, y = Math.random() * R;
    const wx = zoneLeaf.minX + x / R * zoneLeaf.w, wz = zoneLeaf.minZ + y / R * zoneLeaf.d;
    if (!zoneLeaf.maskFn(wx, wz)) continue;
    ctx.fillStyle = cols[(Math.random() * cols.length) | 0];
    ctx.globalAlpha = rand(0.55, 0.95);
    ctx.save();
    ctx.translate(x, y); ctx.rotate(rand(0, TAU));
    ctx.beginPath(); ctx.ellipse(0, 0, rand(2.5, 5.5), rand(1.6, 3.2), 0, 0, TAU); ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  zoneLeaf.tex.needsUpdate = true;
}

/* Margaret snow driveway zone — v3: 100m winding polyline capsule (distance-field maskFn) + parking pad
   polyline follows the marDrive spec; the first point extends 6m toward the road to meet the main road; canvas is a 98×98 square to keep pixels isotropic */
const MAR_PTS = [[-70, -6], [-70, -12], [-76, -38], [-96, -58], [-116, -78], [-124, -92]];
const MAR_W = 7;
const MAR_PAD = { x1: -134, x2: -114, z1: -100, z2: -84 };
const MAR_ZONE = { minX: -148, maxX: -50, minZ: -104, maxZ: -6, res: 640 }; // square canvas, isotropic pixels
function distToDrive(x, z) {
  let m = 1e9;
  for (let i = 0; i < MAR_PTS.length - 1; i++) {
    const [ax, az] = MAR_PTS[i], [bx, bz] = MAR_PTS[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    m = Math.min(m, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return m;
}
/* capsule+pad path (shared by clip/fill; expand in meters) */
function marPath(ctx, toPx, expand = 0) {
  let [x1, y1] = toPx(MAR_PAD.x1 - expand, MAR_PAD.z1 - expand), [x2, y2] = toPx(MAR_PAD.x2 + expand, MAR_PAD.z2 + expand);
  ctx.rect(x1, y1, x2 - x1, y2 - y1);
  const rpx = (MAR_W / 2 + expand) / (MAR_ZONE.maxX - MAR_ZONE.minX) * MAR_ZONE.res;
  for (let i = 0; i < MAR_PTS.length - 1; i++) {
    const a = MAR_PTS[i], b = MAR_PTS[i + 1];
    const [ax, ay] = toPx(a[0], a[1]), [bx, by] = toPx(b[0], b[1]);
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L * rpx, ny = dx / L * rpx;
    ctx.moveTo(ax + nx, ay + ny); ctx.lineTo(bx + nx, by + ny); ctx.lineTo(bx - nx, by - ny); ctx.lineTo(ax - nx, ay - ny); ctx.closePath();
  }
  for (const p of MAR_PTS) { const [cx, cy] = toPx(p[0], p[1]); ctx.moveTo(cx + rpx, cy); ctx.arc(cx, cy, rpx, 0, TAU); }
}
const zoneSnow = new WorkZone({
  minX: MAR_ZONE.minX, maxX: MAR_ZONE.maxX, minZ: MAR_ZONE.minZ, maxZ: MAR_ZONE.maxZ, res: MAR_ZONE.res, transparent: true,
  maskFn(x, z) {
    if (x > MAR_PAD.x1 && x < MAR_PAD.x2 && z > MAR_PAD.z1 && z < MAR_PAD.z2) return true;
    return distToDrive(x, z) < MAR_W / 2;
  },
  drawBase(ctx, W, H, toPx) {
    ctx.clearRect(0, 0, W, H);
    ctx.beginPath();
    marPath(ctx, toPx);
    ctx.fillStyle = '#4a505a';
    ctx.fill();
    // asphalt speckle
    ctx.save(); ctx.beginPath(); marPath(ctx, toPx); ctx.clip();
    for (let i = 0; i < 1200; i++) {
      ctx.fillStyle = Math.random() < 0.5 ? '#545a64' : '#41464e';
      ctx.globalAlpha = rand(0.2, 0.5);
      ctx.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    }
    ctx.restore(); ctx.globalAlpha = 1;
    // center dashed line (for the winding-road look)
    ctx.save(); ctx.strokeStyle = 'rgba(217,212,184,0.5)'; ctx.lineWidth = 2; ctx.setLineDash([14, 18]);
    ctx.beginPath();
    MAR_PTS.forEach((p, i) => { const [px, py] = toPx(p[0], p[1]); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.stroke(); ctx.restore();
  }
});
zoneSnow.clip = (ctx, toPx) => { marPath(ctx, toPx); };
/* paint snow over the lawns when winter arrives */
function snowLawns() {
  // no clip: areas under meshes (house/pond/driveway) are hidden anyway
  for (const z of [zoneMow, zoneLeaf]) {
    const ctx = z.ctx, R = z.res;
    ctx.fillStyle = '#eef3f8'; ctx.fillRect(0, 0, R, R);
    ctx.fillStyle = '#dde6ef';
    for (let i = 0; i < 700; i++) { ctx.globalAlpha = rand(0.2, 0.5); ctx.fillRect(Math.random() * R, Math.random() * R, 3, 3); }
    ctx.globalAlpha = 1;
    z.tex.needsUpdate = true;
  }
}
/* spring regrowth for the epilogue */
function springLawns() {
  zoneMow.repaintBase(); zoneLeaf.repaintBase(); zoneSnow.repaintBase();
}
function snowOverZone() { // called when winter arrives
  const ctx = zoneSnow.ctx, W = zoneSnow.res;
  const toPx = (x, z) => zoneSnow.toPx(x, z);
  ctx.save();
  ctx.beginPath();
  marPath(ctx, toPx, 0.6);
  ctx.clip();
  ctx.fillStyle = '#eef3f8'; ctx.fillRect(0, 0, W, W);
  for (let i = 0; i < 800; i++) {
    ctx.fillStyle = '#dde6ef'; ctx.globalAlpha = rand(0.2, 0.5);
    ctx.fillRect(Math.random() * W, Math.random() * W, 3, 3);
  }
  ctx.restore(); ctx.globalAlpha = 1;
  zoneSnow.tex.needsUpdate = true;
}

/* stamp painters */
function mowStamp(ctx, px, pz, pr, heading) {
  ctx.save();
  ctx.translate(px, pz); ctx.rotate(-heading);
  ctx.fillStyle = '#82b556';
  ctx.fillRect(-pr, -pr * 0.92, pr * 2, pr * 1.84);
  // stripe lines (track marks)
  ctx.fillStyle = 'rgba(84,126,54,0.6)';
  ctx.fillRect(-pr, -pr * 0.92, pr * 2, pr * 0.16);
  ctx.fillRect(-pr, pr * 0.76, pr * 2, pr * 0.16);
  ctx.restore();
}
function snowStamp(ctx, px, pz, pr, heading) {
  ctx.save();
  ctx.translate(px, pz); ctx.rotate(-heading);
  ctx.fillStyle = '#4a505a';
  ctx.fillRect(-pr, -pr * 0.95, pr * 2, pr * 1.9);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(-pr, -pr * 0.95, pr * 2, pr * 0.2);
  ctx.restore();
}
function leafStamp(ctx, px, pz, pr, heading) {
  ctx.save();
  ctx.translate(px, pz); ctx.rotate(-heading);
  ctx.fillStyle = '#699a3f';
  ctx.beginPath(); ctx.ellipse(pr * 0.4, 0, pr * 1.5, pr * 1.05, 0, 0, TAU); ctx.fill();
  ctx.restore();
}

/* ---------- trees layout (v3; near swaying trees ≤60, the rest InstancedMesh) ----------
   keep key corridors tree-free: slope run line x[20,70] z[84,120], estate gate x[60,69],
   Margaret driveway capsule ±7m, Gus patrol row x[-336,-244] z[-70,-106], observation-card P7 eight paths */
// Henderson (near)
[[14, 64], [98, 68], [110, 30]].forEach(([x, z]) => tree(x, z, 'oak', rand(0.95, 1.15)));
tree(8, 116, 'pine', 1.15);
// Dave maples ×14 (scattered; 8 near swaying + 6 far)
[[-130, 50], [-112, 40], [-98, 22], [-76, 58], [-70, 26], [-124, 74], [-100, 90], [-140, 100]].forEach(([x, z]) => tree(x, z, 'maple', rand(0.85, 1.15)));
// around Margaret (near)
[[-52, -40], [-46, -84]].forEach(([x, z]) => tree(x, z, 'oak', rand(0.9, 1.1)));
tree(-92, -36, 'pine', 1.1);
// around Priya (near)
[[20, -20], [96, -24], [104, -90]].forEach(([x, z]) => tree(x, z, 'maple', rand(0.85, 1.05)));
// around Gus (near; patrol row left empty)
tree(-240, -28, 'oak', 1.05);
tree(-336, -40, 'pine', 1.2);
// around Player (near)
tree(150, -60, 'oak', 1.1);
tree(230, -30, 'pine', 1.15);
// far / clustered: InstancedMesh
(function treeFields() {
  const list = [];
  const add = (x, z, kind, s) => list.push({ x, z, kind, s });
  // Henderson far
  add(4, 26, 'oak', 1.0); add(116, 52, 'oak', 1.1); add(14, 90, 'oak', 1.05); add(116, 90, 'oak', 1.0);
  add(80, 118, 'pine', 1.2); add(100, 118, 'pine', 1.1); add(118, 112, 'pine', 1.3);
  // Dave far maples (to reach 14)
  add(-48, 40, 'maple', 1.0); add(-36, 80, 'maple', 0.95); add(-64, 100, 'maple', 1.05);
  add(-150, 60, 'maple', 1.0); add(-44, 20, 'maple', 0.9); add(-152, 28, 'maple', 1.1);
  // Margaret far
  add(-142, -40, 'pine', 1.1); add(-148, -108, 'oak', 1.0); add(-64, -116, 'oak', 1.05);
  add(-40, -56, 'pine', 1.0); add(-36, -104, 'oak', 0.95); add(-154, -76, 'pine', 1.2);
  // Priya far
  add(12, -70, 'maple', 1.0); add(40, -110, 'maple', 0.95); add(80, -116, 'maple', 1.05);
  add(118, -60, 'oak', 1.1); add(90, -70, 'maple', 0.9);
  // Gus far
  add(-244, -124, 'oak', 1.05); add(-320, -124, 'pine', 1.2); add(-254, -26, 'oak', 1.0);
  add(-340, -90, 'pine', 1.25); add(-338, -130, 'oak', 1.0);
  // Player far
  add(146, -100, 'oak', 1.0); add(214, -70, 'pine', 1.1); add(240, -90, 'oak', 1.05); add(244, -20, 'pine', 1.0);
  // roadside
  add(-180, 10, 'oak', 1.0); add(-150, -10, 'oak', 0.95); add(-104, 10, 'oak', 1.0);
  add(-208, -12, 'oak', 1.0); add(140, 10, 'oak', 1.05); add(-280, 8, 'pine', 1.1);
  // lakeside
  add(250, -160, 'pine', 1.2); add(270, -250, 'pine', 1.3); add(380, -160, 'pine', 1.1);
  add(360, -280, 'pine', 1.25); add(250, -280, 'pine', 1.15); add(395, -220, 'pine', 1.2);
  // border hill forest (r 432..466)
  for (let i = 0; i < 46; i++) {
    const a = rand(0, TAU), r = rand(432, 466);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.hypot(x - 320, z + 220) < 95) continue; // keep clear of the lake area
    add(x, z, 'pine', rand(1.1, 1.8));
  }
  instTreeField(list);
})();

/* ---------- houses layout (v3, six households; the two north houses use rot=π so doors/porches face the main road) ---------- */
house({ x: 58, z: 44, w: 17, d: 13, hh: 5.2, rot: Math.PI, wall: 0xe4d9c0, roof: 0x6f4a38, porch: true });  // Henderson estate
house({ x: -94, z: 52, w: 15, d: 11, hh: 4.4, rot: Math.PI, wall: 0xb9c4c9, roof: 0x4a545c, dish: true });   // Dave
house({ x: 58, z: -56, w: 15, d: 11, hh: 4.4, wall: 0xe8e2d4, roof: 0x3d4750, porch: true });                // Priya's refined villa
house({ x: -120, z: -98, w: 13, d: 10, hh: 3.9, wall: 0xd8c9a8, roof: 0x8a5a42, porch: true, ramp: true });  // Margaret
house({ x: -300, z: -60, w: 14, d: 10, hh: 4.0, wall: 0xd0bfa0, roof: 0x5c4432, porch: true });              // Gus
house({ x: 168, z: -40, w: 12, d: 9, hh: 3.8, rot: 0.5, wall: 0xccd6bd, roof: 0x5c4a3a });                   // player's

/* garage (Henderson, v3: (84,26) 7×7) */
(function garage() {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(7, 3.2, 7), stdMat(0xd8d2c2, { roughness: 0.9 }));
  base.position.y = 1.6; base.castShadow = base.receiveShadow = true; g.add(base);
  const roof = gableRoof(7, 7, 1.8, 0x6f4a38);
  roof.position.y = 3.2; g.add(roof);
  const rs = gableRoof(7.1, 7.1, 1.85, 0xf2f6fa);
  rs.position.y = 3.3; rs.visible = false; g.add(rs); snowCaps.push(rs);
  const door = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.4, 0.15), stdMat(0x8a8478));
  door.position.set(0, 1.2, 3.55); g.add(door);
  g.position.set(84, groundH(84, 26), 26);
  world.add(g);
  addRectCol(84, 26, 4, 4);
})();

/* ---------- Gus (the traditionalist) equipment museum ---------- */
(function gusShed() { // tool shed (v3: (-252,-36)) research note: the garage can never fit the car
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(5.5, 2.6, 4.2), stdMat(0x8a6f4d, { roughness: 0.95 }));
  base.position.y = 1.3; base.castShadow = base.receiveShadow = true; g.add(base);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(6, 0.18, 4.8), stdMat(0x4a3a2c));
  roof.position.y = 2.75; roof.rotation.z = 0.08; roof.castShadow = true; g.add(roof);
  // inside the open door: rake / shovel / fuel cans
  const rake = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 5), stdMat(0x7a5c3a));
  rake.position.set(-1.6, 0.8, 2.2); rake.rotation.z = 0.2; g.add(rake);
  const shovel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 5), stdMat(0x9a9a9e));
  shovel.position.set(-1.2, 0.75, 2.25); shovel.rotation.z = -0.15; g.add(shovel);
  for (const dx of [0.9, 1.5]) {
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.55, 8), stdMat(0xd23b2a, { roughness: 0.6 }));
    can.position.set(dx, 0.28, 2.1); g.add(can);
  }
  g.position.set(-252, groundH(-252, -36), -36);
  world.add(g);
  addRectCol(-252, -36, 3.2, 2.5);
})();
// riding mower (Gus's 54-inch zero-turn "old buddy", v3 parked at (-262,-100))
const ridingMower = new THREE.Group();
(function buildRider() {
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.35, 1.5), stdMat(0x2e6b34, { roughness: 0.5 }));
  deck.position.y = 0.45; deck.castShadow = true; ridingMower.add(deck);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 1.0), stdMat(0x2e6b34, { roughness: 0.5 }));
  hood.position.set(0.85, 0.95, 0); ridingMower.add(hood);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.5, 0.6), stdMat(0x22252a, { roughness: 0.8 }));
  seat.position.set(-0.45, 1.05, 0); ridingMower.add(seat);
  const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.6, 0.6), stdMat(0x22252a));
  seatBack.position.set(-0.75, 1.35, 0); ridingMower.add(seatBack);
  const wheelG = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10);
  for (const [wx, wz, s] of [[-0.7, 0.68, 1], [-0.7, -0.68, 1], [0.85, 0.6, 0.6], [0.85, -0.6, 0.6]]) {
    const w = new THREE.Mesh(wheelG, stdMat(0x1c1e22));
    w.scale.setScalar(s); w.rotation.x = Math.PI / 2; w.position.set(wx, 0.34 * s, wz);
    ridingMower.add(w);
  }
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 6, 12), stdMat(0x33373d));
  wheel.position.set(0.28, 1.25, 0); wheel.rotation.y = Math.PI / 2; wheel.rotation.x = 0.5;
  ridingMower.add(wheel);
  ridingMower.position.set(-262, groundH(-262, -100), -100);
  world.add(ridingMower);
})();
// gas snow blower (28-inch two-stage, pull-start; v3 winter spawn point (-296,-50))
const gasBlower = new THREE.Group();
(function buildGasBlower() {
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.7, 0.8), stdMat(0xd96b1e, { roughness: 0.55 }));
  body.position.y = 0.65; body.castShadow = true; gasBlower.add(body);
  const auger = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.78, 10), stdMat(0x33373d));
  auger.rotation.z = Math.PI / 2; auger.position.set(0.62, 0.35, 0); gasBlower.add(auger);
  const chute = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.6, 8), stdMat(0x33373d));
  chute.position.set(0.3, 1.2, 0); chute.rotation.z = -0.4; gasBlower.add(chute);
  for (const sz of [-0.3, 0.3]) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.3, 6), stdMat(0x22252a));
    bar.position.set(-0.75, 1.0, sz); bar.rotation.z = 0.8; gasBlower.add(bar);
  }
  gasBlower.position.set(-296, groundH(-296, -50), -50);
  gasBlower.visible = false; // appears in winter
  world.add(gasBlower);
})();

/* ---------- Priya (outsources her yard): striped lawn / flag / door note ---------- */
// professional striped lawn (work of the service crew, v3: 110×100 centered (58,-64))
const priyaLawn = (function () {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = i % 2 ? '#6f9c44' : '#82b556';
    ctx.fillRect(0, i * 16, 256, 16);
  }
  const tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(110, 100), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
  m.rotation.x = -Math.PI / 2; m.position.set(58, 0.08, -64);
  m.receiveShadow = true;
  world.add(m);
  reg(m.material, 'color', 'color', { summer: ccol(0xffffff), autumn: ccol(0xe2d3ac), winter: ccol(0xf0f4f8), sunrise: ccol(0xfff0dd) });
  return m;
})();
// GreenCrew service flag (v3: (30,-36)) + door note (v3: in front of the house (57,-49.4))
(function crewFlag() {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 6), stdMat(0xe8e0cc));
  pole.position.set(30, groundH(30, -36) + 0.55, -36);
  world.add(pole);
  const flagM = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 });
  flagM.color = new THREE.Color(0x2f9e4f).convertSRGBToLinear();
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.35), flagM);
  flag.position.set(30.3, groundH(30, -36) + 0.95, -36);
  world.add(flag);
  const note = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.36), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff8e0).convertSRGBToLinear() }));
  note.position.set(57, 1.5, -49.4); // on the door
  world.add(note);
})();
// service truck (white, shows up on Thursdays)
const crewTruck = new THREE.Group();
(function buildCrewTruck() {
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.9, 2.0), stdMat(0xf0efe8, { roughness: 0.5 }));
  body.position.y = 1.3; body.castShadow = true; crewTruck.add(body);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(4.42, 0.35, 2.02), stdMat(0x2f9e4f, { roughness: 0.5 }));
  stripe.position.y = 1.2; crewTruck.add(stripe);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.3, 1.95), stdMat(0xd8d6cc, { roughness: 0.5 }));
  cab.position.set(2.6, 1.0, 0); crewTruck.add(cab);
  for (const [wx, wz] of [[-1.5, 1.05], [1.5, 1.05], [-1.5, -1.05], [1.5, -1.05], [2.7, 1.05], [2.7, -1.05]]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.3, 10), stdMat(0x23262a));
    w.rotation.x = Math.PI / 2; w.position.set(wx, 0.4, wz);
    crewTruck.add(w);
  }
  crewTruck.visible = false;
  world.add(crewTruck);
})();

/* ---------- small props layout (v3) ---------- */
mailbox(58, 7);      // Henderson
mailbox(-84, 7);     // Dave
mailbox(62, -7);     // Priya
mailbox(-70, -7);    // Margaret
mailbox(-236, -52);  // Gus (beside ROAD B)
mailbox(172, -7);    // Player
[[-320, 6.5], [-260, -6.5], [-190, 6.5], [-120, -6.5], [-50, 6.5], [20, -6.5], [90, 6.5], [160, -6.5]].forEach(([x, z]) => streetlamp(x, z));
flowerBed(40, 38); flowerBed(84, 60);
pumpkin(-89, 45); pumpkin(-88, 46.4, 0.8); pumpkin(-91, 46, 1.1); // pumpkins at Dave's door ×3
const goal = soccerGoal(30, 26);
const ball = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), stdMat(0xf4f1e4, { roughness: 0.55 }));
ball.position.set(32, 0.42, 25); ball.castShadow = true;
world.add(ball);
/* bushes and flower clusters: along wall corners / house bases (purple flowers) */
[[12, 20, 1], [104, 20, 1], [-4, 110, 0], [118, 106, 1], [48, 34, 1], [68, 34, 0],
 [50, 54, 1], [66, 54, 1], [-4, 70, 0], [100, 60, 1], [-88, 46, 1], [-102, 58, 0],
 [-126, -92, 1], [-112, -94, 0], [48, -49, 1], [68, -49, 0], [-296, -54, 1], [176, -34, 0]].forEach(([x, z, p]) => bushCluster(x, z, !!p));
/* rock clusters (rocks in the lawn) */
[[22, 48, 1], [44, 88, 1.2], [96, 100, 0.9], [10, 94, 1], [34, 60, 0.8]].forEach(([x, z, s]) => rockCluster(x, z, s));
finalizeHouseInst();
finalizeMailboxes();
finalizeStreetlamps();
finalizeFlowerBeds();
finalizeShrubs();

/* ---------- fences (Margaret picket, v3: along the lot's west/south edges; InstancedMesh) ---------- */
(function fences() {
  const m = stdMat(0xe6ddc6, { roughness: 0.85 });
  const posts = [];
  function run(x1, z1, x2, z2) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const n = Math.floor(len / 1.4);
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = lerp(x1, x2, t), z = lerp(z1, z2, t);
      posts.push({ x, y: groundH(x, z) + 0.5, z });
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.1, 0.08), m);
    rail.position.set((x1 + x2) / 2, groundH((x1 + x2) / 2, (z1 + z2) / 2) + 0.75, (z1 + z2) / 2);
    rail.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
    world.add(rail);
  }
  run(-160, -12, -160, -124);   // west side
  run(-160, -124, -28, -124);   // south side
  instMesh(new THREE.BoxGeometry(0.14, 1.0, 0.14), m, posts);
})();

/* ---------- gradient sky dome ---------- */
const skyUniforms = {
  top: { value: new THREE.Color(0x4a9fdd).convertSRGBToLinear() },
  bottom: { value: new THREE.Color(0xcfe8f4).convertSRGBToLinear() }
};
(function skyDome() {
  const mat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(normalize(vP).y*1.4+0.12, 0.0, 1.0); gl_FragColor = vec4(mix(bottom, top, pow(h,0.75)), 1.0); }'
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1200, 24, 14), mat); // v3: r1200
  dome.renderOrder = -10;
  scene.add(dome);
})();
reg(skyUniforms.top, 'value', 'color', { summer: ccol(0x3f96d8), autumn: ccol(0xd8975a), winter: ccol(0x101c33), sunrise: ccol(0xe07840) });
reg(skyUniforms.bottom, 'value', 'color', { summer: ccol(0xcfe8f4), autumn: ccol(0xf2d9a8), winter: ccol(0x51637d), sunrise: ccol(0xffd9a0) });

/* ---------- driveway reflector stakes (v3: both sides every 8m along the winding polyline + parking pad; InstancedMesh) ---------- */
const stakes = [];
(function buildStakes() {
  const poleM = stdMat(0xe8e4da, { roughness: 0.6 });
  const capM = (function(){ const m = new THREE.MeshStandardMaterial({ emissiveIntensity: 1.4 }); m.color = new THREE.Color(0xff7b3a).convertSRGBToLinear(); m.emissive = m.color.clone(); return m; })();
  const pts = [];
  const off = MAR_W / 2 + 1;
  for (let i = 1; i < MAR_PTS.length - 1; i++) { // first segment (road-junction extension) gets no stakes
    const [ax, az] = MAR_PTS[i], [bx, bz] = MAR_PTS[i + 1];
    const L = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / L, uz = (bz - az) / L;
    const nx = -uz, nz = ux;
    for (let d2 = 0; d2 <= L; d2 += 8) {
      const px = ax + ux * d2, pz = az + uz * d2;
      pts.push([px + nx * off, pz + nz * off], [px - nx * off, pz - nz * off]);
    }
  }
  // parking pad triangle
  pts.push([MAR_PAD.x1 - 1, MAR_PAD.z1 - 1], [MAR_PAD.x1 - 1, MAR_PAD.z2 + 1], [MAR_PAD.x2 + 1, MAR_PAD.z1 - 1]);
  const tf = pts.map(([x, z]) => ({ x, y: groundH(x, z), z }));
  const poleGeo = new THREE.CylinderGeometry(0.035, 0.035, 1.1); poleGeo.translate(0, 0.55, 0);
  const capGeo = new THREE.SphereGeometry(0.07, 6, 6); capGeo.translate(0, 1.12, 0);
  const poles = instMesh(poleGeo, poleM, tf, { cast: false });
  const caps = instMesh(capGeo, capM, tf, { cast: false });
  poles.visible = caps.visible = false;
  stakes.push(poles, caps);
})();
seasonToggles.push((t, n, prev) => {
  const was = SNOWY[prev], want = SNOWY[n];
  const vis = was === want ? want : (t > 0.5 ? want : was);
  stakes.forEach(s => s.visible = vis);
});

/* ---------- celestial: stars, moon, sun glow ---------- */
const starGeo = new THREE.BufferGeometry();
{
  const n = 420, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a1 = rand(0, TAU), a2 = rand(0.12, 1.35), r = 900; // v3: dome enlarged, star layer pushed outward
    pos[i * 3] = Math.cos(a1) * Math.cos(a2) * r;
    pos[i * 3 + 1] = Math.sin(a2) * r;
    pos[i * 3 + 2] = Math.sin(a1) * Math.cos(a2) * r;
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
}
const starMat = new THREE.PointsMaterial({ size: 1.6, map: softDiscTex(), transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: false, color: new THREE.Color(0xdfe8ff).convertSRGBToLinear() });
starMat.size = 2.2;
const stars = new THREE.Points(starGeo, starMat);
stars.frustumCulled = false;
scene.add(stars);
reg(starMat, 'opacity', 'num', { summer: 0, autumn: 0, winter: 0.85, sunrise: 0.1 });

const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDiscTex(), color: new THREE.Color(0xf4f7ff).convertSRGBToLinear(), transparent: true, opacity: 0, depthWrite: false }));
moon.scale.set(34, 34, 1);
scene.add(moon);
reg(moon.material, 'opacity', 'num', { summer: 0, autumn: 0, winter: 0.95, sunrise: 0.12 });

const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDiscTex(), color: new THREE.Color(0xfff3c8).convertSRGBToLinear(), transparent: true, opacity: 0.55, depthWrite: false }));
sunGlow.scale.set(120, 120, 1);
scene.add(sunGlow);
reg(sunGlow.material, 'opacity', 'num', { summer: 0.55, autumn: 0.7, winter: 0, sunrise: 0.95 });

/* ---------- clouds (v3: scattered across ±420) ---------- */
const clouds = [];
(function buildClouds() {
  for (let i = 0; i < 12; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDiscTex(), color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false }));
    const sc = rand(36, 84);
    s.scale.set(sc, sc * 0.35, 1);
    s.position.set(rand(-420, 420), rand(100, 150), rand(-420, 420));
    s.userData.v = rand(0.6, 1.6);
    world.add(s); clouds.push(s);
    reg(s.material, 'opacity', 'num', { summer: 0.5, autumn: 0.38, winter: 0.16, sunrise: 0.3 });
  }
})();
