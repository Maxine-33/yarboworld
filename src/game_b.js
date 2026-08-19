/* =========================================================
   PART B — characters, particles, missions, camera, loop
   ========================================================= */

/* ---------- v2.0: save system (B2: versioned, sandbox-safe) ---------- */
const SAVE_KEY = 'yarbo_game_save_v1';
let _mem = {};
const store = {
  get() {
    try { return JSON.parse(localStorage.getItem(SAVE_KEY)) || {}; }
    catch (e) { return _mem; }
  },
  set(s) {
    _mem = s;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch (e) { /* sandbox fallback */ }
  }
};
const save = Object.assign({
  ver: 1, name: '', ach: [], events: [], ota: false,
  stats: { runs: 0, acres: 0, snowM: 0, photos: 0, missions: 0, src: new URLSearchParams(location.search).get('src') || 'direct' }
}, store.get());
function persist() { save.rev = (save.rev | 0) + 1; store.set(save); }  // rev: monotonically increasing; cloud save uses it to tell old from new
save.stats.runs++; persist();

/* ---------- v2.0: naming (B1: rewritten/generic name pool, avoids exposing real names) ---------- */
const NAME_POOL = ['TANK', 'SCOUT', 'BUDDY', 'DUKE', 'ATLAS', 'FROSTY', 'TURBO', 'CLOVER', 'BEAST', 'MARV', 'SNOWY', 'RUSTY'];
let ROBOT_NAME = save.name || NAME_POOL[(Math.random() * NAME_POOL.length) | 0];

/* ---------- v2.0: achievements ---------- */
const ACH_DEFS = [
  ['firstJob', 'First Job Done', 'Complete your first neighbor mission'],
  ['allJobs', 'All-Season Caretaker', 'Complete all three neighbor missions'],
  ['deer', 'An Audience Arrives', 'Get watched by a herd of deer for a full session'],
  ['detective', 'Snow-Mound Detective', 'Uncover the shear-pin secret'],
  ['safety', 'Safety First', 'Experience the human-detection emergency stop'],
  ['otaDone', 'Firmware Hunter', 'Complete an OTA and unlock Smooth Turn'],
  ['flagged', 'Famous Last Words', 'The moment right after you remove the snow module…'],
  ['goodNbr', 'Good Neighbor', 'Clear a neighbor\'s sidewalk while you\'re at it'],
  ['shutter', 'Yard Photographer', 'Take a shot in photo mode'],
  ['hill35', '35° Slope King', 'Climb the steepest part of the back hill'],
  ['clearMaster', 'Clutter Master', 'Clear all yard clutter before mowing'],
  ['waterAce', 'Sharpshooter Sailor', 'Revive 8 dry patches'],
  ['weedCombo', 'Weed Combo', 'Pull 10 dandelions in a row'],
  ['notAWeed', 'That\'s Not a Weed!', 'Return the toy dinosaur to the kid'],
  ['ticketTorn', 'Beat-the-Ticket Moment', 'Finish snow-clearing before the ordinance deadline'],
  ['scooper', 'A Community Wish Come True', 'Make your first grab with the arm'],
  ['nightWarden', 'Night-Shift Sheriff', 'Complete your first late-night patrol'],
  ['falseAlarm', 'False Alarm', 'The strange noise turns out to be just a branch'],
  ['bark', 'Two-Way Hail', 'Scare off a night visitor with the dog-bark'],
  ['delivery', 'Delivery Assistant', 'SAM captures proof of a delivery'],
  ['gusStep', 'A Small Step for a Die-Hard', 'Get old Gus to watch a full demo'],
  ['rescue', 'Day-Saver', 'Save the day when the crew no-shows'],
  ['chatty', 'Master Listener', 'Hear out 8 of old Gus\'s life lessons']
];
function unlock(id) {
  if (save.ach.includes(id)) return;
  const d = ACH_DEFS.find(a => a[0] === id);
  if (!d) return;
  save.ach.push(id); persist();
  toast(`🏆 Achievement unlocked: ${d[1]} — ${d[2]}`, 4200);
  sfx('chime');
  window.JUICE && JUICE.reward('ach', id); // P0 game-feel: coin reward for achievements
}

/* ---------- v2.0: robot voice (synthesized chirp + subtitle, zero assets) ---------- */
function speak(line) {
  if (AC && sndOn) {
    const t0 = AC.currentTime;
    [660, 880, 990].forEach((f, i) => {
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = 'square'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t0 + i * 0.07);
      g.gain.linearRampToValueAtTime(0.05, t0 + i * 0.07 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + i * 0.07 + 0.07);
      o.connect(g); g.connect(AC.destination);
      o.start(t0 + i * 0.07); o.stop(t0 + i * 0.07 + 0.1);
    });
  }
  toast(`🤖 ${ROBOT_NAME}: "${line}"`, 3000);
}

/* ---------- v2.0: time scale (realism factor) ---------- */
let TIME_SCALE = 8; // 8× snappy (default) / 1× idle-watch mode


/* ---------- NPC builder ---------- */
function person(cfg) {
  const { skin = 0xe8b48c, shirt = 0x4a6f9c, pants = 0x3a3f46, hair = 0x4a3826, wheelchair = false, scale = 1 } = cfg;
  const g = new THREE.Group();
  const sk = stdMat(skin, { roughness: 0.7 });
  const sh = stdMat(shirt, { roughness: 0.85 });
  const pt = stdMat(pants, { roughness: 0.9 });
  const parts = {};
  if (!wheelchair) {
    for (const sx of [-0.16, 0.16]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.78, 8), pt);
      leg.position.set(sx, 0.39, 0); g.add(leg);
    }
  }
  const torsoY = wheelchair ? 0.95 : 1.15;
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.72, 10), sh);
  torso.position.y = torsoY; torso.castShadow = true; g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), sk);
  head.position.y = torsoY + 0.62; head.castShadow = true; g.add(head);
  const hairM = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 8, 0, TAU, 0, Math.PI * 0.5), stdMat(hair, { roughness: 0.95 }));
  hairM.position.y = torsoY + 0.66; g.add(hairM);
  // arms
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.62, 8), sh);
    arm.position.set(side * 0.36, torsoY + 0.28, 0);
    arm.geometry.translate(0, -0.26, 0);
    g.add(arm);
    if (side === 1) parts.waveArm = arm;
  }
  if (wheelchair) {
    // seated legs
    const lap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.5), pt);
    lap.position.set(0, 0.62, 0.22); g.add(lap);
    for (const sx of [-0.12, 0.12]) {
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.5, 8), pt);
      shin.position.set(sx, 0.36, 0.44); g.add(shin);
    }
    const chairM = stdMat(0x2e3338, { metalness: 0.4, roughness: 0.5 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.08, 0.55), chairM);
    seat.position.set(0, 0.55, 0.08); g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 0.08), chairM);
    back.position.set(0, 0.9, -0.2); g.add(back);
    for (const sx of [-0.34, 0.34]) {
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.045, 8, 18), chairM);
      wheel.rotation.y = Math.PI / 2; wheel.position.set(sx, 0.34, 0.05);
      g.add(wheel);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 8), stdMat(0x9aa0a8, { metalness: 0.6 }));
      hub.rotation.z = Math.PI / 2; hub.position.set(sx, 0.34, 0.05); g.add(hub);
      const caster = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 8), chairM);
      caster.rotation.z = Math.PI / 2; caster.position.set(sx * 0.6, 0.09, 0.42); g.add(caster);
    }
  }
  g.scale.setScalar(scale);
  g.userData.parts = parts;
  return g;
}
/* exclamation marker */
function marker() {
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb800).convertSRGBToLinear() });
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.72, 0.22), m);
  bar.position.y = 0.5;
  const dot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), m);
  dot.position.y = -0.05;
  g.add(bar, dot);
  return g;
}

const NPCS = {
  gus: {
    name: 'GUS KOWALSKI', role: 'Old-school tools · age 62 · "My yard is my gym"', color: '#C97B3C', pos: [-296, 0, -64], face: 0.8,
    build: () => person({ shirt: 0x7a4a2c, pants: 0x3f4a56, skin: 0xd9a678, hair: 0xb8b4ac })
  },
  priya: {
    name: 'PRIYA SHARMA', role: 'Hires a service · always traveling', color: '#5FAE76', pos: [54, 0, -44], face: 1.8,
    build: () => person({ shirt: 0x3a6b8c, pants: 0x2c3036, skin: 0xc98a5e, hair: 0x1f1a14 })
  },
  pat: {
    name: 'OFFICER PAT', role: 'City code officer · Building Inspection', color: '#F2C14E', pos: [150, 0, -6], face: 1.6,
    build: () => person({ shirt: 0xe07820, pants: 0x3a4048, skin: 0xd9a678, hair: 0x3a3430 })
  },
  henderson: {
    name: 'ROBERT HENDERSON', role: 'Estate owner · 3 acres', color: '#8CC26B', pos: [52, 0, 26], face: -0.4,
    build: () => person({ shirt: 0x3f6d4e, pants: 0x8a7a5c, skin: 0xdca77e, hair: 0x5a4632 })
  },
  dave: {
    name: 'DAVE CHEN', role: 'Software engineer · tech geek', color: '#E8913A', pos: [-88, 0, 24], face: 0.9,
    build: () => person({ shirt: 0x37424e, pants: 0x2c3036, skin: 0xe8bc90, hair: 0x1f1a14 })
  },
  margaret: {
    name: 'MARGARET WHITFIELD', role: 'Retired teacher · age 72', color: '#9FC9FF', pos: [-114, 0, -90], face: 2.2,
    build: () => person({ shirt: 0x8c5a74, pants: 0x4a4640, skin: 0xe4b294, hair: 0xd8d4cc, wheelchair: true })
  }
};
for (const key of Object.keys(NPCS)) {
  const n = NPCS[key];
  n.mesh = n.build();
  n.mesh.position.set(n.pos[0], groundH(n.pos[0], n.pos[2]), n.pos[2]);
  n.mesh.rotation.y = n.face;
  world.add(n.mesh);
  n.marker = marker();
  n.marker.position.set(n.pos[0], groundH(n.pos[0], n.pos[2]) + 2.9, n.pos[2]);
  n.marker.visible = false;
  world.add(n.marker);
  addCircleCol(n.pos[0], n.pos[2], 0.9);
}
/* kid appears after Henderson mission */
const kid = person({ shirt: 0xd9503f, pants: 0x39506b, skin: 0xe8bc90, hair: 0x6b4a2c, scale: 0.62 });
kid.position.set(34, 0, 24); kid.visible = false; world.add(kid);

/* ---------- dog ---------- */
const dog = new THREE.Group();
(function buildDog() {
  const fur = stdMat(0xcf9f5a, { roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.85, 10), fur);
  body.rotation.z = Math.PI / 2; body.position.y = 0.52; body.castShadow = true; dog.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), fur);
  head.position.set(0.52, 0.72, 0); dog.add(head);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.14), stdMat(0xb5854a));
  snout.position.set(0.7, 0.66, 0); dog.add(snout);
  for (const [ex, ez] of [[0.45, 0.13], [0.45, -0.13]]) {
    const ear = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.1), stdMat(0xa8763e));
    ear.position.set(ex, 0.9, ez); dog.add(ear);
  }
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.02, 0.42, 6), fur);
  tail.position.set(-0.5, 0.72, 0); tail.rotation.z = 0.7; dog.add(tail);
  dog.userData.tail = tail;
  const legG = new THREE.CylinderGeometry(0.055, 0.05, 0.42, 6);
  dog.userData.legs = [];
  for (const [lx, lz] of [[0.3, 0.15], [0.3, -0.15], [-0.3, 0.15], [-0.3, -0.15]]) {
    const leg = new THREE.Mesh(legG, fur);
    leg.position.set(lx, 0.22, lz); dog.add(leg);
    dog.userData.legs.push(leg);
  }
  dog.position.set(40, groundH(40, 70), 70);
  world.add(dog);
})();
const dogState = { x: 40, z: 70, heading: 0 };

/* ---------- particles ---------- */
function makePointsSystem(count, size, opts = {}) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  for (let i = 0; i < count * 3; i += 3) { pos[i + 1] = -999; col[i] = col[i + 1] = col[i + 2] = 1; }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    size, map: softDiscTex(), transparent: true, depthWrite: false,
    vertexColors: true, opacity: opts.opacity ?? 0.95, sizeAttenuation: true
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  world.add(pts);
  return { geo, mat, pts, pos, col, count };
}
/* weather: snow / leaves */
const weather = makePointsSystem(1400, 1.1);
const weatherState = { mode: 'none', vel: [] };
for (let i = 0; i < 1400; i++) weatherState.vel.push([rand(-1, 1), rand(-1, -0.4), rand(-1, 1)]);
function setWeather(mode) {
  weatherState.mode = mode;
  const { pos, col, count, mat } = weather;
  if (mode === 'none') { for (let i = 0; i < count; i++) pos[i * 3 + 1] = -999; weather.geo.attributes.position.needsUpdate = true; return; }
  mat.size = mode === 'snow' ? 1.45 : 1.35;
  const leafCols = [[0.82, 0.45, 0.16], [0.75, 0.3, 0.13], [0.86, 0.62, 0.19]];
  for (let i = 0; i < count; i++) {
    pos[i * 3] = camTarget.x + rand(-160, 160); pos[i * 3 + 1] = rand(2, 70); pos[i * 3 + 2] = camTarget.z + rand(-160, 160);
    if (mode === 'snow') { col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 1; weatherState.vel[i] = [rand(-2.5, 2.5), rand(-9, -5), rand(-2.5, 2.5)]; }
    else {
      const c = leafCols[(Math.random() * 3) | 0];
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
      weatherState.vel[i] = [rand(-2, 2), rand(-2.2, -1.1), rand(-2, 2)];
    }
  }
  weather.geo.attributes.position.needsUpdate = true;
  weather.geo.attributes.color.needsUpdate = true;
}
function tickWeather(dt) {
  if (weatherState.mode === 'none') return;
  const { pos, count } = weather;
  const t = perfNow * 0.001;
  for (let i = 0; i < count; i++) {
    const v = weatherState.vel[i];
    pos[i * 3] += (v[0] + Math.sin(t * 1.4 + i) * 1.2) * dt;
    pos[i * 3 + 1] += v[1] * dt;
    pos[i * 3 + 2] += (v[2] + Math.cos(t * 1.2 + i * 0.7) * 1.2) * dt;
    if (pos[i * 3 + 1] < 0) {
      const range = weatherState.mode === 'snow' ? 105 : 160;
      pos[i * 3] = camTarget.x + rand(-range, range);
      pos[i * 3 + 1] = rand(40, 65);
      pos[i * 3 + 2] = camTarget.z + rand(-range, range);
    }
  }
  weather.geo.attributes.position.needsUpdate = true;
}
/* work bursts (clippings / snow arc / leaf gust) */
const burst = makePointsSystem(520, 0.85);
const burstData = []; // {i, vel:[x,y,z], life}
let burstHead = 0;
function spawnBurst(x, y, z, color, n, spread, vy, vdir) {
  for (let k = 0; k < n; k++) {
    const i = burstHead = (burstHead + 1) % burst.count;
    burst.pos[i * 3] = x + rand(-0.4, 0.4);
    burst.pos[i * 3 + 1] = y;
    burst.pos[i * 3 + 2] = z + rand(-0.4, 0.4);
    burst.col[i * 3] = color[0]; burst.col[i * 3 + 1] = color[1]; burst.col[i * 3 + 2] = color[2];
    burstData[i] = {
      vel: [vdir[0] + rand(-spread, spread), vy + rand(0, spread * 1.4), vdir[2] + rand(-spread, spread)],
      life: rand(0.5, 1.1)
    };
  }
  burst.geo.attributes.color.needsUpdate = true;
}
function tickBurst(dt) {
  let any = false;
  for (let i = 0; i < burst.count; i++) {
    const d = burstData[i];
    if (!d || d.life <= 0) continue;
    any = true;
    d.life -= dt;
    d.vel[1] -= 14 * dt;
    burst.pos[i * 3] += d.vel[0] * dt;
    burst.pos[i * 3 + 1] += d.vel[1] * dt;
    burst.pos[i * 3 + 2] += d.vel[2] * dt;
    if (d.life <= 0 || burst.pos[i * 3 + 1] < 0.02) { burst.pos[i * 3 + 1] = -999; d.life = 0; }
  }
  if (any) burst.geo.attributes.position.needsUpdate = true;
}

/* ---------- property labels (earth view) ---------- */
const propLabels = [];
function propLabel(text, sub, x, z, y) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(13,17,10,0.78)';
  const rw = 500, rh = 116;
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(6, 6, rw, rh, 18) : ctx.rect(6, 6, rw, rh);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,184,0,0.55)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#FFD34D';
  ctx.font = '700 44px "Avenir Next Condensed","PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(text, 256, 56);
  ctx.fillStyle = '#D8D4C4';
  ctx.font = '500 30px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.fillText(sub, 256, 100);
  const tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(30, 7.5, 1);
  s.position.set(x, y, z);
  s.visible = false;
  world.add(s);
  propLabels.push(s);
}
propLabel('HENDERSON ESTATE', 'High-net-worth owner · 3 acres · 35° slope', 58, 44, 26);
propLabel('DAVE\'S YARD', 'Tech geek · 3-acre maple grove', -94, 52, 24);
propLabel('MARGARET\'S HOME', 'Age 72, wheelchair user · 100 m curved driveway', -120, -98, 22);
propLabel('YOUR BASE', 'Yarbo Dock · RTK base station', 182, -32, 18);
propLabel('GUS\'S EQUIPMENT MUSEUM', 'Old-school tools · ride-on mower + gas snow blower', -300, -60, 22);
propLabel('PRIYA\'S HOME', 'Hires a service · GreenCrew "comes" Thursdays', 58, -56, 22);
propLabel('Maple Hollow Lake', '"When Yarbo mows, I\'m out on the boat"', 320, -220, 20);

/* ---------- zone outline ---------- */
function zoneOutline(zone) {
  const pts = [];
  const N = 26;
  const { minX, maxX, minZ, maxZ } = zone;
  const edge = (x1, z1, x2, z2) => { for (let i = 0; i < N; i++) { const t = i / N; pts.push(new THREE.Vector3(lerp(x1, x2, t), 0, lerp(z1, z2, t))); } };
  edge(minX, minZ, maxX, minZ); edge(maxX, minZ, maxX, maxZ);
  edge(maxX, maxZ, minX, maxZ); edge(minX, maxZ, minX, minZ);
  pts.forEach(p => p.y = groundH(p.x, p.z) + 0.5);
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const line = new THREE.LineLoop(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(0xffb800).convertSRGBToLinear(), transparent: true, opacity: 0.9 }));
  line.visible = false;
  world.add(line);
  return line;
}
const outlines = { mow: zoneOutline(zoneMow), leaf: zoneOutline(zoneLeaf), snow: zoneOutline(zoneSnow) };

/* ---------- audio ---------- */
let AC = null, engineOsc = null, engineGain = null, workGain = null, workFilter = null, sndOn = true;
let lastFreshT = -1e9;
function initAudio() {
  if (AC || !sndOn) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator();
    engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 44;
    const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220;
    engineGain = AC.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(lp); lp.connect(engineGain); engineGain.connect(AC.destination);
    engineOsc.start();
    // work noise: mower hiss / blower whoosh / snow rumble via one filtered noise loop
    const len = AC.sampleRate * 2;
    const buf = AC.createBuffer(1, len, AC.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = AC.createBufferSource();
    noise.buffer = buf; noise.loop = true;
    workFilter = AC.createBiquadFilter(); workFilter.type = 'bandpass'; workFilter.frequency.value = 850; workFilter.Q.value = 0.9;
    workGain = AC.createGain(); workGain.gain.value = 0;
    noise.connect(workFilter); workFilter.connect(workGain); workGain.connect(AC.destination);
    noise.start();
    startMusic();
  } catch (e) { AC = null; }
}
const WORK_FREQ = { mower: 900, blower: 420, snow: 170 };

/* ---------- generative background music (pastoral lo-fi, season-aware, very quiet) ---------- */
const MUSIC = { started: false, master: null, echo: null, next: 0, beat: 0, chordIdx: 0 };
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
// moods: chord roots as midi, pentatonic pool for plucks, note density, beat length
const MOODS = {
  summer:  { chords: [[48,55,64],[43,50,59],[45,52,60],[41,48,57]], pool: [72,74,76,79,81,84], density: 0.42, beat: 0.82, lp: 2400 },
  autumn:  { chords: [[45,52,60],[41,48,57],[48,55,64],[43,50,59]], pool: [69,72,74,76,79,81], density: 0.34, beat: 0.88, lp: 1700 },
  winter:  { chords: [[45,52,60],[40,47,55],[41,48,57],[48,55,64]], pool: [76,79,81,84,88],    density: 0.20, beat: 1.05, lp: 2800 },
  sunrise: { chords: [[41,48,57],[48,55,64],[43,50,59],[45,52,60]], pool: [72,76,79,81,84],    density: 0.38, beat: 0.86, lp: 2600 }
};
function startMusic() {
  if (MUSIC.started || !AC) return;
  MUSIC.started = true;
  MUSIC.master = AC.createGain();
  MUSIC.master.gain.value = 0.055; // deliberately very low — ambience, not foreground
  MUSIC.master.connect(AC.destination);
  // gentle echo bus for plucks
  MUSIC.echo = AC.createDelay(1.2);
  MUSIC.echo.delayTime.value = 0.52;
  const fb = AC.createGain(); fb.gain.value = 0.34;
  const wet = AC.createGain(); wet.gain.value = 0.5;
  MUSIC.echo.connect(fb); fb.connect(MUSIC.echo);
  MUSIC.echo.connect(wet); wet.connect(MUSIC.master);
  MUSIC.next = AC.currentTime + 0.3;
  setInterval(musicTick, 300);
}
function musicNote(freq, t, dur, vol, type, dest) {
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + Math.min(0.35, dur * 0.3));
  g.gain.exponentialRampToValueAtTime(0.0004, t + dur);
  o.connect(g); g.connect(dest || MUSIC.master);
  o.start(t); o.stop(t + dur + 0.1);
}
function musicTick() {
  if (!AC || !MUSIC.started) return;
  MUSIC.master.gain.value = sndOn ? 0.055 : 0;
  if (!sndOn) { // keep the clock moving while muted so it resumes in sync
    while (MUSIC.next < AC.currentTime + 1.2) { MUSIC.next += 0.85; MUSIC.beat++; }
    return;
  }
  const mood = MOODS[seasonName] || MOODS.summer;
  while (MUSIC.next < AC.currentTime + 1.4) {
    const t = MUSIC.next, beatInBar = MUSIC.beat % 8;
    const chord = mood.chords[MUSIC.chordIdx % mood.chords.length];
    if (beatInBar === 0) {
      // pad: soft detuned chord, two bars long
      for (const m of chord) {
        musicNote(mtof(m), t, mood.beat * 8.4, 0.16, 'sine');
        musicNote(mtof(m) * 1.003, t, mood.beat * 8.4, 0.10, 'triangle');
      }
      musicNote(mtof(chord[0] - 12), t, mood.beat * 7.6, 0.2, 'sine'); // bass
      if (MUSIC.beat > 0) MUSIC.chordIdx++;
    }
    // sparse pentatonic pluck with echo
    if (Math.random() < mood.density && beatInBar !== 7) {
      const m = mood.pool[(Math.random() * mood.pool.length) | 0];
      musicNote(mtof(m), t + rand(0, mood.beat * 0.2), rand(0.8, 1.5), 0.22, 'triangle', MUSIC.echo);
      musicNote(mtof(m), t, rand(0.5, 0.9), 0.15, 'triangle');
    }
    // winter sparkle: rare, high, airy
    if (seasonName === 'winter' && Math.random() < 0.08) {
      musicNote(mtof(mood.pool[(Math.random() * mood.pool.length) | 0]) * 2, t, 2.2, 0.05, 'sine', MUSIC.echo);
    }
    MUSIC.next += mood.beat;
    MUSIC.beat++;
  }
}
function sfx(kind) {
  if (!AC || !sndOn) return;
  const t0 = AC.currentTime;
  const play = (freq, dur, type = 'triangle', vol = 0.12, delay = 0) => {
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t0 + delay);
    g.gain.linearRampToValueAtTime(vol, t0 + delay + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + delay + dur);
    o.connect(g); g.connect(AC.destination);
    o.start(t0 + delay); o.stop(t0 + delay + dur + 0.05);
  };
  if (kind === 'chime') { play(659, 0.5); play(831, 0.5, 'triangle', 0.12, 0.13); play(988, 0.9, 'triangle', 0.14, 0.26); }
  else if (kind === 'swap') { play(140, 0.12, 'square', 0.1); play(96, 0.16, 'square', 0.1, 0.09); }
  else if (kind === 'blip') { play(520, 0.07, 'sine', 0.06); }
  else if (kind === 'toast') { play(740, 0.1, 'sine', 0.05); }
  else if (kind === 'accept') { play(494, 0.16, 'triangle', 0.1); play(740, 0.3, 'triangle', 0.11, 0.12); }
  else if (kind === 'rev') { play(880, 0.09, 'square', 0.04); } // reversing "beep" alert tone
}

/* ---------- input ---------- */
const keys = {};
let interactQueued = false;
addEventListener('keydown', e => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  keys[k] = true;
  if (k === 'e' || k === ' ') { interactQueued = true; if (k === ' ') e.preventDefault(); }
  if (k === 'm') toggleEarth();
  if (k === 'f') toggleAuto();
  if (k === 'p') togglePhoto();
  if (k === 'escape') closeModeSel();
  if (k === 'v') toast(`${ROBOT_NAME} · ${GAME_VERSION} — engagement: ① Yard Dex (neighbors / critters / skins / postcards — added on sight, set-completion rewards) ② check-in upgrades (7-day escalating + monthly calendar, no penalty for missed days) ③ coins / crates / upgrade shop / daily tasks (press B for the supply station)`, 6500);
  if (k === '1') trySwap('mower');
  if (k === '2') trySwap('snow');
  if (k === '3') trySwap('blower');
  if (k === '4') trySwap('arm');
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

/* orbit control */
const cam = { yaw: 2.4, pitch: 0.42, dist: 26, tYaw: 2.4, tPitch: 0.42, tDist: 26 };
const camTarget = new THREE.Vector3(robotState.x, 1.2, robotState.z);
let dragging = false, lastPX = 0, lastPY = 0;
canvas.addEventListener('pointerdown', e => {
  if (e.target !== canvas) return;
  dragging = true; lastPX = e.clientX; lastPY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});
addEventListener('pointermove', e => {
  if (!dragging) return;
  const dx = e.clientX - lastPX, dy = e.clientY - lastPY;
  lastPX = e.clientX; lastPY = e.clientY;
  cam.tYaw -= dx * 0.005;
  cam.tPitch = clamp(cam.tPitch + dy * 0.004, 0.12, 1.35);
});
addEventListener('pointerup', () => dragging = false);
addEventListener('wheel', e => {
  cam.tDist = clamp(cam.tDist * (1 + Math.sign(e.deltaY) * 0.11), 9, 500);
}, { passive: true });

/* touch joystick */
const joy = $('joy'), joyKnob = $('joyKnob');
const joyState = { active: false, dx: 0, dy: 0 };
joy.addEventListener('pointerdown', e => { joyState.active = true; joy.setPointerCapture(e.pointerId); e.stopPropagation(); });
joy.addEventListener('pointermove', e => {
  if (!joyState.active) return;
  const r = joy.getBoundingClientRect();
  let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
  let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
  const len = Math.hypot(dx, dy);
  if (len > 1) { dx /= len; dy /= len; }
  joyState.dx = dx; joyState.dy = dy;
  joyKnob.style.transform = `translate(calc(-50% + ${dx * 33}px), calc(-50% + ${dy * 33}px))`;
  e.stopPropagation();
});
const joyEnd = () => { joyState.active = false; joyState.dx = joyState.dy = 0; joyKnob.style.transform = 'translate(-50%,-50%)'; };
joy.addEventListener('pointerup', joyEnd);
joy.addEventListener('pointercancel', joyEnd);
$('actBtn').addEventListener('click', () => { interactQueued = true; });

/* ---------- camera fly-to ---------- */
let flight = null; // {t, dur, from{target,yaw,pitch,dist}, to{...}, then}
function flyTo(to, dur, then) {
  if (REDUCED) dur = Math.min(dur, 0.4);
  flight = {
    t: 0, dur,
    from: { target: camTarget.clone(), yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist },
    to, then
  };
}
let earthMode = false;
function toggleEarth() {
  if (uiLock) return;
  earthMode = !earthMode;
  propLabels.forEach(l => l.visible = earthMode);
  noGoZones.forEach(m => m.visible = earthMode);
  mapIcons.forEach(m => m.visible = earthMode);
  $('mapPanel').classList.toggle('hidden', !earthMode);
  $('missionCard').style.visibility = earthMode ? 'hidden' : 'visible';
  $('earthBtn').textContent = earthMode ? '🤖 Back to Yarbo' : '🗺 Map';
  if (earthMode) {
    flyTo({ target: new THREE.Vector3(-30, 0, -30), yaw: cam.yaw, pitch: 1.15, dist: 380 }, 1.6);
    toast('Satellite view · drag to rotate, scroll to zoom — the "big yard" as Yarbo sees it');
  } else {
    flyTo({ target: new THREE.Vector3(robotState.x, 1.2, robotState.z), yaw: cam.yaw, pitch: 0.42, dist: 26 }, 1.4);
  }
}

/* ---------- HUD helpers ---------- */
let toastTimer = null;
function toast(msg, dur = 3400) {
  const t = $('toast');
  t.textContent = msg;
  t.style.opacity = 1;
  sfx('toast');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.style.opacity = 0, dur);
}
function setMissionCard(phase, title, obj, showBar) {
  $('mcPhase').textContent = phase;
  $('mcTitle').textContent = title;
  $('mcObj').innerHTML = obj;
  $('mcBarWrap').classList.toggle('hidden', !showBar);
  $('mcNums').classList.toggle('hidden', !showBar);
}
function setPrompt(html) {
  const p = $('prompt');
  if (!html) { p.classList.add('hidden'); $('actBtn').classList.add('hidden'); }
  else { p.innerHTML = html; p.classList.remove('hidden'); $('actBtn').classList.remove('hidden'); }
}

/* ---------- dialogue ---------- */
let dlgQueue = null, dlgIdx = 0, dlgTyping = false, dlgOnDone = null, dlgCharT = 0, dlgShown = 0;
let uiLock = false;
function startDialogue(npcKey, lines, onDone) {
  const n = NPCS[npcKey];
  window.JUICE && JUICE.dex && JUICE.dex('neighbor', npcKey); // v3.2 dex: talking records the neighbor
  uiLock = true;
  dlgQueue = lines; dlgIdx = 0; dlgOnDone = onDone || null;
  $('dlg').classList.remove('hidden');
  $('dlgAva').textContent = n.name[0];
  $('dlgAva').style.background = n.color;
  $('dlgName').innerHTML = `${n.name}<span>${n.role}</span>`;
  showDlgLine();
}
function showDlgLine() {
  dlgTyping = true; dlgShown = 0; dlgCharT = 0;
  $('dlgText').textContent = '';
  sfx('blip');
}
function advanceDialogue() {
  if (!dlgQueue) return;
  if (dlgTyping) { dlgShown = dlgQueue[dlgIdx].length; return; } // skip typing
  dlgIdx++;
  if (dlgIdx >= dlgQueue.length) {
    $('dlg').classList.add('hidden');
    dlgQueue = null; uiLock = false;
    const cb = dlgOnDone; dlgOnDone = null;
    if (cb) cb();
  } else showDlgLine();
}
$('dlg').addEventListener('click', advanceDialogue);
function tickDialogue(dt) {
  if (!dlgQueue || !dlgTyping) return;
  dlgCharT += dt;
  const speed = 42; // chars/s
  const target = Math.floor(dlgCharT * speed);
  if (target > dlgShown) dlgShown = target;
  const line = dlgQueue[dlgIdx];
  if (dlgShown >= line.length) { dlgShown = line.length; dlgTyping = false; }
  $('dlgText').textContent = line.slice(0, dlgShown) + (dlgTyping ? '▌' : '');
}

/* ---------- persona overlay ---------- */
function showPersona(html, onClose) {
  uiLock = true;
  $('personaInner').innerHTML = html;
  $('persona').classList.remove('hidden');
  const btn = $('personaInner').querySelector('button');
  btn.addEventListener('click', () => {
    $('persona').classList.add('hidden');
    uiLock = false;
    if (onClose) onClose();
  });
  btn.focus();
}

/* dock guidance marker */
const dockMarker = marker();
dockMarker.position.set(DOCK.x, 3.4, DOCK.z);
dockMarker.visible = false;
world.add(dockMarker);
/* ---------- RTK autopilot ---------- */
function toggleAuto() {
  if (!autoUnlocked || !mission || phase !== 'work' || uiLock) return;
  autoMode = !autoMode;
  if (autoMode) {
    autoNav.target = null; autoNav.row = -1; autoNav.blkN = 0; autoNav.blkAt = null; autoNav.stillT = 0; // reset nav to avoid carryover between missions
    cam.tDist = Math.max(cam.tDist, 42);
    toast('RTK autopilot · centimeter-straight lines, you just sip coffee — press F to take control back');
    $('autoBtn').textContent = '🕹 Take control';
  } else {
    toast('Manual control resumed');
    $('autoBtn').textContent = '🤖 RTK autopilot';
  }
}
/* ---------- missions ---------- */
let freeHours = 0;
function addFreeTime(h) {
  freeHours += h;
  $('ftVal').textContent = `${freeHours} h/wk`;
}
const MILESTONE_CHEERS = {
  mow: ['Henderson: Over halfway! Don\'t forget that 35° slope — show that stuck wheeled junk how it\'s done.', 'Henderson: Almost there! I\'ll go fire up the grill.'],
  leaf: ['Dave: Enough footage for a B-roll already — keep going!', 'Dave: Last patch — the drone\'s in position!'],
  snow: ['Margaret watches the little yellow light from the window, a hot coffee in her hands.', 'Margaret: Almost dawn, dear. Just the last stretch now.']
};
const MISSIONS = [
  {
    id: 'mow', npc: 'henderson', season: 'summer', module: 'mower', zone: zoneMow, outline: 'mow',
    title: 'Henderson Estate · Summer Mowing', hours: 5, acres: 3.0, radius: 2.8,
    wx: '☀ 28°C · June · Saturday morning',
    objEquip: '', // mower is default
    objWork: 'Mow Henderson\'s <b>3 acres</b> of lawn (including the <b>35° back slope</b>). The wheeled competitor is stuck on that slope — feel embarrassed for it.',
    intro: [
      'It\'s you! The owner of that yellow tracked machine? I\'m Robert Henderson — all 3 acres here are mine.',
      'I spend 5 hours a week mowing, plus $200 a month paying people to clear snow and leaves. Last month I bought a wheeled robot — look up the back slope, it\'s been stuck there three days, like an expensive toy.',
      'Worse: the grass is already over 8 inches, a neighbor reported me to the city (real ordinance MGO 27.05), 10-day deadline. Officer Pat taped a notice here yesterday.',
      'I hear yours needs no buried boundary wire? Fine — my son has a soccer game this afternoon. The yard\'s yours; let\'s see what you\'ve got.'
    ],
    outro: [
      'My word — even the 35° back slope is mowed clean. That busted zero-turn\'s a toy; Yarbo\'s the professional tool!',
      'I made the whole soccer game. Saturdays used to belong to the mower; now they belong to my son. Cancelled the service too — pays for itself in 26 months. This machine? Sold.'
    ],
    persona: {
      tag: 'User profile 1 / 3 · High-net-worth estate owner',
      title: '"Weekends belong to family, not the mower"',
      quote: '"Gave me back my summer weekends. Now I boat while Yarbo mows."',
      source: 'Yarbo owner, paraphrased from public reviews',
      stats: [
        ['Time back', 'The reason owners talk about most: getting their weekends back'],
        ['Big yards', 'Covers multi-acre properties on its own'],
        ['35°', 'Tracks climb steep slopes that stall wheeled machines']
      ],
      reward: '⏱ Henderson: +5 hours of free time per week · next neighbor unlocked'
    }
  },
  {
    id: 'leaf', npc: 'dave', season: 'autumn', module: 'blower', zone: zoneLeaf, outline: 'leaf',
    title: 'Dave\'s Yard · Autumn Leaf-Blowing', hours: 3, acres: 1.2, radius: 3.0,
    wx: '🍂 12°C · October · leaf season',
    objEquip: 'Head to your <b>Yarbo Dock</b> (yellow sign, by the base station), get close and press <b>E</b> to fit the <b>B1 leaf-blower module</b>.',
    objWork: 'Clear the maple leaves from Dave\'s <b>1.2 acres</b>. He\'s filming you on his phone — this one\'s going on the forums.',
    intro: [
      'Hey! I\'m Dave. Before buying I watched 27 video reviews and lurked the Yarbo owners\' group for six months — data doesn\'t lie.',
      'I didn\'t buy a mower, I bought a robot platform. Modular, get it? One core unit — mows in summer, blows leaves in fall, clears snow in winter — with monthly OTA firmware.',
      'See my lawn? Nine maples, bare overnight. Go back to your base and fit the B1 leaf-blower — I\'m filming a module-swap video, r/robotics is going to lose it.'
    ],
    outro: [
      'Swapping modules takes one minute — I added sci-fi sound effects to the video: "like hiring a little utility droid for your yard!"',
      'Ten minutes after posting, 300 upvotes. My only reply in the comments: you\'re buying a future platform, not just a mower.'
    ],
    persona: {
      tag: 'User profile 2 / 3 · Tech geek',
      title: '"Buying a future platform, not just a mower"',
      quote: '"Feels like having a little sci-fi droid for my yard. The future is here!"',
      source: 'Yarbo owner, paraphrased from public reviews',
      stats: [
        ['Community', 'Buyers research heavily via video reviews and owner groups'],
        ['All-season', 'One core unit handles mowing, leaves, and snow'],
        ['3-in-1', 'Replaces a shed full of single-purpose machines']
      ],
      reward: '⏱ Dave: +3 hours of free time per week · next neighbor unlocked'
    }
  },
  {
    id: 'snow', npc: 'margaret', season: 'winter', module: 'snow', zone: zoneSnow, outline: 'snow',
    title: 'Margaret\'s Home · Winter Night Snow-Clearing', hours: 4, acres: 0.12, radius: 2.1,
    wx: '❄ -18°C · January · blizzard warning',
    objEquip: 'Head to your <b>Yarbo Dock</b> (yellow sign, by the base station), get close and press <b>E</b> to fit the <b>S1 two-stage snow-blower module</b>.',
    objWork: 'Clear Margaret\'s <b>100 m curved driveway</b> before dawn. Her wheelchair depends on this path.',
    intro: [
      'Come somewhere warm to talk, dear. I\'m Margaret — I taught for forty years. After a stroke three years ago, I\'ve been in a wheelchair.',
      'The doctor says shoveling can trigger a heart attack — but I can\'t even grip a shovel anymore. Every snowfall I wait at the window for a neighbor to have time, like someone… in need of charity.',
      'A blizzard\'s coming tonight, and I have a follow-up at the hospital at eight tomorrow. If the driveway isn\'t cleared, my wheelchair can\'t get down the ramp. Please — let me get out that door on my own tomorrow.'
    ],
    outro: [
      '…I didn\'t sleep all night, just watched that little yellow light go back and forth through the snow. At four in the morning, it cleared the last of it.',
      'This morning I wheeled myself down the ramp and into the car, on my own. This isn\'t snow-clearing, dear — it\'s my declaration of independence.'
    ],
    persona: {
      tag: 'User profile 3 / 3 · Health-limited & cold-climate owners',
      title: '"A wheelchair user\'s declaration of independence"',
      quote: '"As a wheelchair user, Yarbo gave me independence. No more begging for help with the yard."',
      source: 'Yarbo owner, paraphrased from public reviews',
      stats: [
        ['Cold-proof', 'Keeps clearing through deep-winter storms'],
        ['Health & safety', 'Some owners buy specifically to avoid the risks of shoveling'],
        ['On schedule', 'Scheduled clearing — no waiting on a contractor']
      ],
      reward: '⏱ Margaret: +4 hours of free time per week · dignity, priceless'
    }
  }
];
let autoMode = false, autoUnlocked = false, lastMilestone = 0, pendingFinish = null;
const autoNav = { target: null, lastX: 0, lastZ: 0, stillT: 0, recoverT: 0, recoverDir: 1, row: -1, dir: 1, blkAt: null, blkN: 0 };
/* Boustrophedon (Parallel) planning: sweep row by row, cutting real stripes — the first of the wiki's five mow patterns */
function rowTarget(zone, s) {
  const band = 4.6; // row height ≈ cutting width
  const rows = Math.ceil(zone.d / band);
  if (autoNav.row < 0) autoNav.row = clamp(Math.floor((s.z - zone.minZ) / band), 0, rows - 1);
  for (let attempt = 0; attempt < rows + 1; attempt++) {
    const rz0 = zone.minZ + autoNav.row * band, rz1 = rz0 + band;
    // within the row, find the farthest unworked tile (advancing along the current direction)
    let best = null, bd = -Infinity;
    for (let gz = 0; gz < zone.gd; gz++) for (let gx = 0; gx < zone.gw; gx++) {
      if (zone.grid[gz * zone.gw + gx] !== 1) continue;
      const wx = zone.minX + (gx + 0.5) * zone.cell, wz = zone.minZ + (gz + 0.5) * zone.cell;
      if (wz < rz0 || wz >= rz1) continue;
      const score = autoNav.dir * wx;
      if (score > bd) { bd = score; best = [wx, wz]; }
    }
    if (best) {
      // pick the row's "Nearest next tile": travel along the row, heading to the nearest end first
      let nearest = null, nd = Infinity;
      for (let gz = 0; gz < zone.gd; gz++) for (let gx = 0; gx < zone.gw; gx++) {
        if (zone.grid[gz * zone.gw + gx] !== 1) continue;
        const wx = zone.minX + (gx + 0.5) * zone.cell, wz = zone.minZ + (gz + 0.5) * zone.cell;
        if (wz < rz0 || wz >= rz1) continue;
        const d = Math.abs(wx - s.x) + Math.abs(wz - s.z) * 3;
        if (d < nd) { nd = d; nearest = [wx, wz]; }
      }
      return nearest || best;
    }
    autoNav.row++; autoNav.dir *= -1;
    if (autoNav.row >= rows) { autoNav.row = 0; }
    if (attempt === rows) break;
  }
  return zone.nearestRemaining(s.x, s.z, 1); // fallback
}
const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
const _cornerV = new THREE.Vector3();
let snowDeadline = { active: false, left: 0, missed: false }; // MGO 10.28: noon the day after (gamified as a timed challenge)
let missionIdx = -1; // -1 before start
let mission = null;  // active mission object
window.missionActive = false; // integration contract: true while a story mission is running (free play doesn't count)
let phase = 'intro'; // intro | roam | brief | equip | work | done-all
let sunriseQueued = false;

function currentAvailNpc() {
  const next = MISSIONS[missionIdx + 1];
  return next ? next.npc : null;
}
function refreshMarkers() {
  for (const k of Object.keys(NPCS)) NPCS[k].marker.visible = false;
  const avail = currentAvailNpc();
  if (avail && (phase === 'roam')) NPCS[avail].marker.visible = true;
}
function beginGame() {
  phase = 'roam';
  refreshMarkers();
  setMissionCard('Neighbor Showcase · Mission 1/3', 'Go meet your first neighbor', 'Mr. Henderson is waving from in front of his estate — a <b style="color:var(--acc)">!</b> marker over his head. Drive over and press <b>E</b> to talk.', false);
  toast('RTK base locked · centimeter positioning · no boundary wire');
}
function acceptMission(m) {
  mission = m;
  missionIdx = MISSIONS.indexOf(m);
  window.missionActive = true; // story mission begins
  autoMode = false; autoUnlocked = false; lastMilestone = 0;
  refreshMarkers();
  $('wxChip').classList.remove('hidden');
  $('wxVal').textContent = m.wx;
  // season shift
  if (m.season !== seasonName) {
    setSeason(m.season, 3.0);
    if (m.season === 'autumn') { setWeather('leaf'); scatterLeaves(); }
    if (m.season === 'winter') { setWeather('snow'); setTimeout(() => { snowOverZone(); snowLawns(); }, 1400); }
    if (m.season === 'summer') setWeather('none');
  }
  sfx('accept');
  if (m.id === 'snow') {
    snowDeadline = { active: true, left: 300, missed: false }; // 5-minute in-game limit (≈ "noon next day" at 8×)
    $('dlChip').classList.remove('hidden');
    toast('⏰ Real ordinance MGO 10.28: must be cleared by noon the day after snowfall, $124 fine with no warning — gamified here as a timed challenge', 5600);
  }
  const needSwap = robotState.module !== m.module;
  phase = needSwap ? 'equip' : 'work';
  dockMarker.visible = needSwap;
  const ol = outlines[m.outline];
  ol.visible = true;
  setMissionCard(
    `Neighbor Showcase · Mission ${missionIdx + 1}/3`,
    m.title,
    needSwap ? m.objEquip : m.objWork,
    !needSwap
  );
  updateAreaHud();
  // cinematic flyover of the zone
  const cx = (m.zone.minX + m.zone.maxX) / 2, cz = (m.zone.minZ + m.zone.maxZ) / 2;
  uiLock = true; // don't let the player blind-drive during the reveal flight
  flyTo({ target: new THREE.Vector3(cx, 0, cz), yaw: cam.yaw + 0.9, pitch: 0.95, dist: Math.max(m.zone.w, m.zone.d) * 1.15 }, 2.2, () => {
    setTimeout(() => {
      flyTo({ target: new THREE.Vector3(robotState.x, 1.2, robotState.z), yaw: cam.yaw - 0.4, pitch: 0.42, dist: 26 }, 1.8, () => { uiLock = false; });
    }, 900);
  });
}
function trySwap(name) {
  if (phase === 'intro' || uiLock) return;
  const nearDock = Math.hypot(robotState.x - DOCK.x, robotState.z - DOCK.z) < 9;
  if (!nearDock) { toast('You must return to the Yarbo Dock to change modules (east side of the map, yellow sign)'); return; }
  const wasSnow = robotState.module === 'snow';
  setModule(name);
  toast(`${ROBOT_NAME} switched to the ${MODULE_INFO[name].label} module — one core unit, capable all year round`);
  if (name === 'arm' && armMeshReal && !evSeen('armSrc')) {
    evMark('armSrc');
    setTimeout(() => toast('🦾 The A1 mesh comes from the open-source SO-101 arm (13-link real model, decimated to fit) — "a community wish come true"', 5200), 2600);
  }
  if (wasSnow && name !== 'snow' && save.stats.missions >= 3 && !evSeen('e11')) {
    evMark('e11');
    setTimeout(() => {
      setWeather('snow');
      toast('🌨 You just removed the snow module — and it started snowing at once. "I am sorry, Wisconsin."', 5200);
      unlock('flagged');
      setTimeout(() => { if (seasonName !== 'winter') setWeather('none'); }, 9000);
    }, 2500);
  }
  if (mission && phase === 'equip' && robotState.module === mission.module) {
    phase = 'work';
    dockMarker.visible = false;
    setMissionCard(`Neighbor Showcase · Mission ${missionIdx + 1}/3`, mission.title, mission.objWork, true);
  } else if (mission && phase === 'work' && robotState.module !== mission.module) {
    phase = 'equip';
    autoMode = false;
    dockMarker.visible = true;
    setMissionCard(`Neighbor Showcase · Mission ${missionIdx + 1}/3`, mission.title, mission.objEquip, false);
    toast('Wrong module — this mission needs ' + MODULE_INFO[mission.module].label);
  }
}
const REAL_RATE = { mow: 0.2, leaf: 0.5, snow: 0 }; // acre/h; snow uses a fixed 1.2h
function realHours(m, p) { return m.id === 'snow' ? p * 1.2 : (p * m.acres) / (REAL_RATE[m.id] || 0.3); }
function updateAreaHud() {
  if (!mission) return;
  const p = mission.zone.pct();
  if (!autoUnlocked && p >= 0.35 && phase === 'work') {
    autoUnlocked = true;
    $('autoBtn').classList.remove('hidden');
    toast('RTK mapping complete · press F or the top-right button to let Yarbo take over and finish', 5200);
    sfx('accept');
  }
  const ms = Math.floor(p * 10);
  if (ms > lastMilestone && ms < 10) {
    lastMilestone = ms;
    if (AC && sndOn) sfx('blip');
    if (ms === 5) toast(MILESTONE_CHEERS[mission.id][0]);
    if (ms === 9) toast(MILESTONE_CHEERS[mission.id][1]);
  }
  $('mcBar').style.width = (p * 100).toFixed(1) + '%';
  $('mcPct').textContent = (p * 100).toFixed(0) + '% · real basis ≈' + realHours(mission, p).toFixed(1) + 'h';
  $('mcArea').textContent = mission.id === 'snow'
    ? `${Math.round(p * 100)} m of driveway cleared`
    : `${(p * mission.acres).toFixed(2)} / ${mission.acres} acres`;
}
function completeMission() {
  const m = mission;
  if (freeMode) { // free mode: light settle, doesn't touch the story
    freeMode = false;
    outlines[m.outline].visible = false;
    mission = null; phase = 'roam';
    autoMode = false; $('autoBtn').classList.add('hidden');
    sfx('chime');
    window.JUICE && JUICE.reward('mission', m.id); // P0 game-feel: completion reward
    const vcx = (m.zone.minX + m.zone.maxX) / 2, vcz = (m.zone.minZ + m.zone.maxZ) / 2;
    flyTo({ target: new THREE.Vector3(vcx, 0, vcz), yaw: cam.yaw + 0.7, pitch: 1.05, dist: Math.max(m.zone.w, m.zone.d) * 1.15 }, 1.7);
    toast(`🏁 Free mode complete: ${m.title} — use ☰ (top-right) to switch modes, or press P for a photo`, 6000);
    setMissionCard('Free Play', 'Done!', 'Hit <b>☰ Modes</b> (top-right) to start the next one anytime.', false);
    return;
  }
  outlines[m.outline].visible = false;
  phase = 'roam';
  mission = null;
  window.missionActive = false; // story mission complete
  autoMode = false; autoUnlocked = false; lastMilestone = 0;
  $('autoBtn').classList.add('hidden');
  $('autoBtn').textContent = '🤖 RTK autopilot';
  sfx('chime');
  addFreeTime(m.hours);
  save.stats.missions++; persist();
  window.JUICE && JUICE.reward('mission', m.id); // P0 game-feel: completion reward
  if (m.id === 'snow' && snowDeadline.active) {
    snowDeadline.active = false;
    $('dlChip').classList.add('hidden');
    if (!snowDeadline.missed) {
      unlock('ticketTorn');
      setTimeout(() => toast('👮 Pat gives a thumbs-up at the corner: "Full width cleared before the deadline — textbook."'), 2000);
    } else {
      save.stats.fines -= 124; persist();
      setTimeout(() => toast('👮 Pat: "Since the work\'s this good, I\'ll drop the ticket. Next time set it to head out automatically when snow stops — there\'s a schedule in the app."', 1), 2000);
    }
  }
  if (save.stats.missions === 1) unlock('firstJob');
  if (save.stats.missions >= 3) unlock('allJobs');
  // celebratory burst above robot
  const gh = groundH(robotState.x, robotState.z);
  spawnBurst(robotState.x, gh + 2.5, robotState.z, [1, 0.72, 0], 60, 5, 9, [0, 0, 0]);
  // victory flyover: admire the finished yard
  const vcx = (m.zone.minX + m.zone.maxX) / 2, vcz = (m.zone.minZ + m.zone.maxZ) / 2;
  flyTo({ target: new THREE.Vector3(vcx, 0, vcz), yaw: cam.yaw + 0.7, pitch: 1.05, dist: Math.max(m.zone.w, m.zone.d) * 1.15 }, 1.7, () => {
    setTimeout(() => {
      flyTo({ target: new THREE.Vector3(robotState.x, 1.2, robotState.z), yaw: cam.yaw - 0.3, pitch: 0.42, dist: 26 }, 1.5);
    }, 1300);
  });
  const finish = () => {
    startDialogue(m.npc, m.outro, () => {
      const p = m.persona;
      showPersona(`
        <div class="eyebrow">${p.tag}</div>
        <h2>${p.title}</h2>
        <div class="pq">${p.quote}<i>${p.source}</i></div>
        <div class="pgrid">${p.stats.map(s => `<div class="pstat"><b>${s[0]}</b><span>${s[1]}</span></div>`).join('')}</div>
        <div class="preward">${p.reward}</div>
        <button>Continue</button>`, () => {
        if (missionIdx >= MISSIONS.length - 1) return endGame();
        const proceed = () => {
          refreshMarkers();
          const nxt = MISSIONS[missionIdx + 1];
          const nn = NPCS[nxt.npc];
          setMissionCard(`Neighbor Showcase · Mission ${missionIdx + 2}/3`, 'Go meet the next neighbor', `<b>${nn.name}</b> is waiting for you — find the <b style="color:var(--acc)">!</b> marker over their head and press <b>E</b> to talk.`, false);
          toast(`New neighbor unlocked: ${nn.name} · ${nn.role}`);
        };
        if (m.id === 'leaf' && !evSeen('nightwatch')) {
          setMissionCard('SAM Night Shift', 'That night · 2:47 a.m.', 'A strange noise outside the window…', false);
          setTimeout(() => startNightWatch(proceed), 1200);
        } else proceed();
      });
    });
  };
  if (m.id === 'snow') {
    // sunrise moment before the outro
    setSeason('sunrise', 5);
    setWeather('none');
    toast('6:58 a.m. · "Woke up to a cleared driveway – didn\'t touch a shovel!"', 4600);
    $('wxVal').textContent = '🌅 Clear skies after the snow · 6:58 a.m.';
    setMissionCard('Neighbor Showcase', 'Sunrise · Maple Hollow Lane', 'The driveway is spotless. Margaret opens the door…', false);
    pendingFinish = { f: finish, t: setTimeout(() => { pendingFinish = null; finish(); }, REDUCED ? 400 : 5400) };
  } else {
    setTimeout(finish, 2600);
  }
}
function endGame() {
  phase = 'done-all';
  $('achGrid').innerHTML = ACH_DEFS.map(([id, name, desc]) =>
    `<span class="achv${save.ach.includes(id) ? '' : ' locked'}" title="${desc}">🏆 ${name}</span>`).join('');
  $('end').classList.remove('hidden');
  // the street adopts Yarbo — spawn neighbor units
  spawnNeighborYarbos();
  kid.visible = true;
}
$('roamBtn').addEventListener('click', () => {
  $('end').classList.add('hidden');
  setSeason('summer', 4);
  setWeather('none');
  springLawns();
  $('wxVal').textContent = '☀ Spring turns to summer · a new season';
  setMissionCard('Neighbor Showcase · Complete', 'Free Roam · Summer in Maple Hollow', 'The whole street has a Yarbo now. Press <b>M</b> to look down on the neighborhood you changed, or just wander.', false);
  toast('Free Roam · all three neighbors\' Yarbos are working too');
});
$('againBtn').addEventListener('click', () => location.reload());
$('fbBtn').addEventListener('click', () => {
  window.open('https://github.com/Maxine-33/yarboworld/issues', '_blank');
  toast('Opening GitHub Issues — feedback and ideas welcome 🙏');
});
$('copyBtn').addEventListener('click', () => {
  const data = JSON.stringify({ ver: GAME_VERSION, name: ROBOT_NAME, ...save.stats, ach: save.ach.length + '/' + ACH_DEFS.length, ts: TIME_SCALE }, null, 1);
  (navigator.clipboard ? navigator.clipboard.writeText(data) : Promise.reject()).then(
    () => toast('📊 Run stats copied — paste them into a GitHub issue as feedback'),
    () => toast('Copy failed — please screenshot the summary screen'));
});

/* neighbor Yarbo clones (epilogue) */
const clones = [];
function spawnNeighborYarbos() {
  const spots = [[30, 80, 'mower'], [-100, 44, 'blower'], [-96, -56, 'snow']];
  for (const [x, z, mod] of spots) {
    const c = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.85, 1.5), stdMat(YARBO_YELLOW, { roughness: 0.45 }));
    body.position.y = 0.95; body.castShadow = true; c.add(body);
    for (const sz of [-0.95, 0.95]) {
      const tr = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.72, 0.5), stdMat(0x24282d));
      tr.position.set(0, 0.5, sz); c.add(tr);
    }
    const mm = buildModuleMesh(mod);
    mm.position.set(2.15, 0.5, 0); c.add(mm);
    c.position.set(x, groundH(x, z), z);
    c.userData = { cx: x, cz: z, a: rand(0, TAU), r: rand(6, 10) };
    world.add(c);
    clones.push(c);
  }
}

/* ---------- NPC interaction ---------- */
function nearestNpc() {
  let best = null, bd = 7;
  for (const k of Object.keys(NPCS)) {
    const n = NPCS[k];
    const d = Math.hypot(robotState.x - n.pos[0], robotState.z - n.pos[2]);
    if (d < bd) { bd = d; best = k; }
  }
  return best;
}
function nearestYardItem(maxD) {
  let best = null, bd = maxD;
  for (const it of yardItems) {
    if (it.done) continue;
    const d = Math.hypot(robotState.x - it.x, robotState.z - it.z);
    if (d < bd) { bd = d; best = it; }
  }
  return best;
}
/* ---------- Arm5000 true 5-DOF grab animation: idle→aim→reach→lift→stow ----------
   Drives J1 yaw / J2 shoulder / J3 elbow / J4 wrist-pitch / J5 roll + two-finger gripper; the item lerps to the fingertip world position.
   Motion sequence per the "Game Integration Pack_Arm5000" README §2: aim yaw-align + open jaw → reach shoulder-down / elbow-fold / wrist-down → grip close → lift raise → stow return to zero and lie flat. */
const grabSeq = { st: 'idle', t: 0, it: null, fast: 0, yaw1: 0, roll1: 0, from: null, mode: 'cargo', miss: false, noItem: false, itemY0: 0, scale0: 1 };
window.__grabState = 'idle';
const _clawV = new THREE.Vector3(), _cargoV = new THREE.Vector3();
const armJoints = moduleMeshes.arm.userData.joints;
const clawTip = armJoints.tip;                       // fingertip anchor (shared by item-follow + P10 observation)
const ARM_IDLE = { J1: 0, J2: 0.55, J3: -1.9, J4: 0.5, J5: 0 }; // stow/idle (compact raised pose, doesn't drag on the ground)
function setArmPose(P) { armJoints.J1.rotation.y = P.J1; armJoints.J2.rotation.z = P.J2; armJoints.J3.rotation.z = P.J3; armJoints.J4.rotation.z = P.J4; armJoints.J5.rotation.x = P.J5; if (window.ArmBridge) ArmBridge.pose(P); }
function lerpArm(a, b, e) { return { J1: lerp(a.J1, b.J1, e), J2: lerp(a.J2, b.J2, e), J3: lerp(a.J3, b.J3, e), J4: lerp(a.J4, b.J4, e), J5: lerp(a.J5, b.J5, e) }; }
function setJaw(open) { armJoints.fingerL.position.z = -open; armJoints.fingerR.position.z = open; if (window.ArmBridge) ArmBridge.jaw(open); } // closed 0.06 / mid 0.16 / open 0.22
const poseAimed = () => ({ J1: grabSeq.yaw1, J2: 0.55, J3: -1.9, J4: 0.5, J5: grabSeq.roll1 });
const poseReached = () => ({ J1: grabSeq.yaw1, J2: 0.28, J3: -1.5, J4: -0.42, J5: grabSeq.roll1 });  // shoulder slightly up / elbow deep-fold / wrist down: claw tip lands on the ground (no clipping) fwd≈2.6
const poseLifted = () => ({ J1: grabSeq.yaw1, J2: 0.5, J3: -1.3, J4: 0.1, J5: grabSeq.roll1 });      // raised holding the item (claw tip ≈ +0.5)
function grabSet(st) { grabSeq.st = st; grabSeq.t = 0; window.__grabState = st; if (window.ArmBridge) ArmBridge.state(st); }
function grabReset() { setArmPose(ARM_IDLE); setJaw(0.16); grabSeq.it = null; grabSeq.noItem = false; grabSeq.fast = 0; grabSet('idle'); }
/* settle (= the original instant-pickup logic, just moved to be called on an animation keyframe) */
function grabSettle(it) {
  missGrab = false;
  const done = () => { it.done = true; it.mesh.visible = false; persist(); };
  if (it.type === 'weed') {
    weedComboT = perfNow; weedCombo++;
    spawnBurst(it.x, groundH(it.x, it.z) + 0.6, it.z, [1, 1, 1], 14, 2.2, 3.5, [0, 0, 0]);
    if (AC && sndOn) sfx('blip');
    toast(`🌱 Pulled dandelion ×${weedCombo}${weedCombo >= 3 ? ' Combo!' : ''}`);
    if (weedCombo >= 10) unlock('weedCombo');
    done(); return;
  }
  if (it.type === 'poop') {
    spawnBurst(it.x, groundH(it.x, it.z) + 0.5, it.z, [0.95, 0.95, 0.98], 8, 1.5, 3, [0, 0, 0]);
    toast('💩 Picked up and sealed. "folks request a pooper scooper WAY more often than you think" — a community wish come true');
    unlock('scooper');
    cargo.n++; done(); return;
  }
  if (it.type === 'toy') {
    unlock('scooper');
    toast('🦖 Detected: "unknown toy 62%"… studies it for two seconds, drops it in the lost-and-found bin.', 4200);
    setTimeout(() => {
      kid.visible = true;
      kid.position.set(robotState.x + 3, groundH(robotState.x + 3, robotState.z), robotState.z);
      toast('👦 A neighbor kid runs over: "That\'s my dinosaur!!" — returned; he says your robot is "like the ones in the movies"', 5200);
      unlock('notAWeed');
    }, 3500);
    cargo.n++; done(); return;
  }
  if (it.type === 'branch' && it.big) {
    toast('🦾 The big branch is too heavy to lift (a real payload joke) — grip and drag it, unload back at the base', 4200);
    unlock('scooper');
    cargo.dragging = it;
    it.mesh.position.y += 0.15;
    return; // don't done immediately; keep it dragging behind the cart
  }
  toast('🦾 Picked up, dropped in the cart ' + (cargo.n + 1) + '/' + cargo.cap);
  unlock('scooper');
  cargo.n++; done();
  if (cargo.n >= cargo.cap) toast('🧺 The cart is full — return to the Yarbo Dock and press E to dump');
}
/* restore item (invisible after done, but reset to original position/scale so free mode can re-place it) */
function grabRestore(it) {
  it.mesh.scale.setScalar(grabSeq.scale0);
  it.mesh.position.set(it.x, grabSeq.itemY0, it.z);
}
function tickGrab(dt) {
  if (grabSeq.st === 'idle') return;
  const it = grabSeq.it;
  if (robotState.module !== 'arm' || !it) { grabReset(); return; } // module swapped mid-grab or other anomaly: just reset
  grabSeq.t += dt * (1 + grabSeq.fast * 1.6); // tapping E speeds it up; don't force the player to watch the whole thing
  const DUR = { aim: 0.42, reach: 0.55, lift: 0.5, stow: 0.55 };
  const dur = DUR[grabSeq.st] * (grabSeq.mode === 'weed' ? 0.5 : 1); // faster version for weeds, preserves the combo feel
  const p = clamp(grabSeq.t / dur, 0, 1), e = sm01(p);
  if (grabSeq.st === 'aim') { // J1 yaw aims at the item + J5 roll aligns + open the jaw
    setArmPose(lerpArm(ARM_IDLE, poseAimed(), e));
    setJaw(lerp(0.16, 0.22, e));
    if (p >= 1) grabSet('reach');
  } else if (grabSeq.st === 'reach') { // shoulder down / elbow folds back / wrist turns down, bending to reach the ground
    setArmPose(lerpArm(poseAimed(), poseReached(), e));
    if (p >= 1) {
      if (grabSeq.miss) {
        missGrab = true; grabSeq.noItem = true;
        toast('🦾 Missed the grab… (even the real arm hits about 50% — press E to try again)');
        grabSet('stow');
      } else if (grabSeq.mode === 'weed' || grabSeq.mode === 'drag') {
        setJaw(0.06); grabSettle(it);
        if (grabSeq.mode === 'weed') grabRestore(it);
        grabSeq.noItem = true; grabSet('stow');
      } else {
        setJaw(0.06); // gripper closes and clamps
        grabSeq.from = it.mesh.position.clone();
        sfx('blip'); grabSet('lift');
      }
    }
  } else if (grabSeq.st === 'lift') { // J2/J3 lift; item lerps from the ground to the fingertip
    setArmPose(lerpArm(poseReached(), poseLifted(), e));
    clawTip.getWorldPosition(_clawV);
    it.mesh.position.lerpVectors(grabSeq.from, _clawV, e);
    if (p >= 1) grabSet('stow');
  } else if (grabSeq.st === 'stow') { // all joints return to zero and lie flat; item lerps into the back cargo bay and shrinks
    setArmPose(lerpArm(grabSeq.noItem ? poseReached() : poseLifted(), ARM_IDLE, e));
    setJaw(lerp(grabSeq.miss ? 0.22 : 0.06, 0.16, e));
    if (!grabSeq.noItem) {
      clawTip.getWorldPosition(_clawV);
      _cargoV.set(-0.7, 1.6, 0); robot.localToWorld(_cargoV);
      it.mesh.position.lerpVectors(_clawV, _cargoV, e);
      it.mesh.scale.setScalar(grabSeq.scale0 * (1 - 0.85 * e));
    }
    if (p >= 1) {
      if (!grabSeq.noItem) { grabSettle(it); grabRestore(it); }
      grabReset();
    }
  }
}
function armHandle(it) {
  if (grabSeq.st !== 'idle') return;
  const want = Math.atan2(-(it.z - robotState.z), it.x - robotState.x);
  grabSeq.it = it;
  grabSeq.yaw1 = wrapA(want - robotState.heading);          // new arm's fingertip faces +x, so aim directly, no need for a half-turn offset
  grabSeq.roll1 = (it.type === 'branch') ? Math.PI / 2 : 0; // long branch: J5 roll makes the finger line perpendicular to the branch's long axis (the point of the 5th axis)
  grabSeq.fast = 0;
  grabSeq.mode = it.type === 'weed' ? 'weed' : (it.type === 'branch' && it.big) ? 'drag' : 'cargo';
  grabSeq.miss = !missGrab && Math.random() < 0.05 && it.type !== 'weed'; // 5% miss (a nod to the real-world success rate); a retry always succeeds
  grabSeq.itemY0 = it.mesh.position.y;
  grabSeq.scale0 = it.mesh.scale.x;
  grabSet('aim');
  sfx('blip');
}
function handleInteract() {
  if (grabSeq.st !== 'idle') { grabSeq.fast++; return; } // pressing E again during the grab animation: speed up playback
  if (pendingFinish) { clearTimeout(pendingFinish.t); const f = pendingFinish.f; pendingFinish = null; f(); return; }
  if (nightWatchInteract()) return;
  // A1 arm: grab / water
  if (robotState.module === 'arm' && !uiLock) {
    const it = nearestYardItem(3.2);
    if (it) { armHandle(it); return; }
    // water dry patches
    for (const p of DRY_PATCHES) {
      if (!p.done && Math.hypot(robotState.x - p.x, robotState.z - p.z) < 3.2) {
        p.done = true; waterCount++;
        const [px, pz] = zoneMow.toPx(p.x, p.z);
        const ctx = zoneMow.ctx, pr = 2.4 / zoneMow.w * zoneMow.res;
        ctx.save(); ctx.fillStyle = '#6fa04a';
        ctx.beginPath(); ctx.ellipse(px, pz, pr, pr * 0.85, 0, 0, TAU); ctx.fill(); ctx.restore();
        zoneMow.tex.needsUpdate = true;
        spawnBurst(p.x, groundH(p.x, p.z) + 1.2, p.z, [0.5, 0.75, 1], 22, 2.5, 4, [0, 0, 0]);
        speak('Watering');
        toast(`💧 Dry patch revived ${waterCount}/8 — imagine a sprayer module for this!`);
        if (waterCount >= 8) unlock('waterAce');
        return;
      }
    }
    // unload at the dock
    if ((cargo.n > 0 || cargo.dragging) && Math.hypot(robotState.x - DOCK.x, robotState.z - DOCK.z) < 9) {
      if (cargo.dragging) { cargo.dragging.done = true; cargo.dragging.mesh.visible = false; cargo.dragging = null; }
      toast(`🧺 Dumped ${cargo.n} pieces of yard clutter · yard patrol +1`);
      cargo.n = 0;
      const left = yardItems.filter(i => !i.done && i.type !== 'weed').length;
      if (left === 0) unlock('clearMaster');
      return;
    }
  }
  if (evState.pendingE3 && !evSeen('e3')) {
    evState.pendingE3 = false; evMark('e3');
    unlock('detective');
    toast('🔧 Found it! A rock jammed the auger; the shear pin broke by design to protect the motor — there\'s a spare in the parts box. Click, installed!', 5600);
    srcCard('"When it broke, I admired it even more: it was so simple to fix"');
    return;
  }
  if (uiLock) { advanceDialogue(); return; }
  if (mission && phase === 'equip' && Math.hypot(robotState.x - DOCK.x, robotState.z - DOCK.z) < 9) {
    trySwap(mission.module);
    return;
  }
  // E6 firmware OTA (after mission 1, the dock can upgrade)
  if (!save.ota && save.stats.missions >= 1 && Math.hypot(robotState.x - DOCK.x, robotState.z - DOCK.z) < 9) {
    save.ota = true; persist();
    uiLock = true;
    toast('📦 New firmware detected… updating OTA (real community culture: every firmware post runs hundreds of comments deep)', 3600);
    const led = robot.userData.led.material;
    let n = 0;
    const iv = setInterval(() => { led.emissiveIntensity = n % 2 ? 3 : 0.5; if (++n > 10) { clearInterval(iv); led.emissiveIntensity = 2; } }, 300);
    setTimeout(() => {
      uiLock = false;
      unlock('otaDone');
      speak('Update complete');
      toast('✨ Smooth Turn unlocked: three-point turns protect the turf, turn scars are history — "software makes it better over time"', 5600);
    }, 3400);
    return;
  }
  const k = nearestNpc();
  if (!k) return;
  const n = NPCS[k];
  const avail = currentAvailNpc();
  if (phase === 'roam' && k === avail) {
    const m = MISSIONS[missionIdx + 1];
    startDialogue(k, m.intro, () => acceptMission(m));
  } else if (mission && k === mission.npc) {
    const cheers = {
      henderson: ['Good progress! Mind the 35° back slope — show that stuck wheeled junk how it\'s done.'],
      dave: ['Still filming! Do a few more straight passes — looks great from the drone. RTK-straight lines: a perfectionist\'s dream.'],
      margaret: ['Don\'t mind me, dear, I\'m watching from the window. That little yellow light is more comforting than the fireplace.']
    };
    startDialogue(k, cheers[k]);
  } else {
    if (!window.__talkIdx) window.__talkIdx = {};
    // v2.4 side-quest trigger: after two chats, they offer a challenge
    if (k === 'gus' && quest.gus === 'idle' && (window.__talkIdx.gus || 0) >= 2) {
      quest.gus = 'active'; gusDemoOutline.visible = true;
      startDialogue('gus', ['Alright kid, talk is cheap. See that yellow box in my yard? Mow it and show me — scratch my old rig and you pay.']);
      toast('Side quest "A small step for a die-hard": work the yellow box at GUS\'s place to 90%');
      return;
    }
    if (k === 'priya' && quest.priya === 'idle' && ((window.__talkIdx.priya || 0) >= 2 || perfNow < crew.noShowUntil)) {
      quest.priya = 'active'; priyaDemoOutline.visible = true;
      startDialogue('priya', ['Perfect — they blew me off again today. Could you tidy the patch by my door? The yellow box. Just… let me see how it does.']);
      toast('Side quest "Day-saver": work the yellow box at PRIYA\'s place to 90%');
      return;
    }
    const idle = {
      henderson: ['(Henderson is teaching his son to juggle a ball) These days I coach soccer,' + ROBOT_NAME + ' not mow. Kids > Lawn, get it?', 'My wife thinks it\'s loud clearing snow and calls it "Yarbozo." But once the driveway\'s clean, she asks every day whether it\'s working today.'],
      dave: ['Another OTA came through — mapping\'s a lot simpler now. "the game-changer of yard robots" — software makes it smarter over time.'],
      margaret: ['My granddaughter visits next week. This time the driveway\'s clean, the coffee\'s hot, and I\'m at ease.'],
      gus: GUS_TALK,
      priya: PRIYA_TALK,
      pat: [
        'Did you know the city\'s lawn limit is 8 inches (MGO 27.05)? This grass of yours… hmm, a robot mowed it? Can\'t fault it.',
        'The sidewalk must be cleared by noon the day after snowfall — and full width. Clear just a narrow path and you still get a ticket (MGO 10.28).',
        'Don\'t rake leaves into the street: that\'s where 40% of the lake\'s autumn phosphorus comes from. Once the lake turns green, nobody fishes (MGO 10.17).',
        'An old fellow in Florida racked up $500-a-day lawn fines — thirty grand in one summer. Don\'t be him — with this machine you can\'t be.',
        'May is Low Mow May — lawn enforcement pauses, for the pollinators. But I\'m back on June 1st.'
      ]
    };
    const dyn = window.genDialogue && genDialogue(k); // integration hook (C): dynamic lines take priority, falling back to the static pool on failure
    const pool = idle[k] || ['Hello!'];
    const ti = (window.__talkIdx[k] || 0) % pool.length;
    window.__talkIdx[k] = ti + 1;
    if (k === 'gus' && window.__talkIdx[k] >= 8) unlock('chatty');
    startDialogue(k, [dyn || pool[ti]]);
  }
}

/* ---------- robot physics + painting ---------- */
/* v2.4.1 dynamic colliders (creatures/vehicles): P4 run-over fix */
const dynCols = [
  { r: 2.2, get: () => deerGroup.visible ? [deerGroup.position.x, deerGroup.position.z] : null },
  { r: 0.7, get: () => raccoon.visible ? [raccoon.position.x, raccoon.position.z] : null },
  { r: 0.5, get: () => cat1.visible ? [cat1.position.x, cat1.position.z] : null },
  { r: 0.5, get: () => cat2.visible ? [cat2.position.x, cat2.position.z] : null },
  { r: 0.8, get: () => [dogState.x, dogState.z] },
  { r: 0.6, get: () => kid.visible ? [kid.position.x, kid.position.z] : null },
  { r: 1.9, get: () => [ridingMower.position.x, ridingMower.position.z] },
  { r: 1.0, get: () => gasBlower.visible ? [gasBlower.position.x, gasBlower.position.z] : null },
  { r: 2.8, get: () => crewTruck.visible ? [crewTruck.position.x, crewTruck.position.z] : null },
  { r: 0.6, get: () => crewWorkers[0].visible ? [crewWorkers[0].position.x, crewWorkers[0].position.z] : null },
  { r: 0.6, get: () => crewWorkers[1].visible ? [crewWorkers[1].position.x, crewWorkers[1].position.z] : null },
  { r: 0.6, get: () => courier.visible ? [courier.position.x, courier.position.z] : null },
  { r: 2.6, get: () => van.visible ? [van.position.x, van.position.z] : null },
];
function collide(nx, nz) {
  for (const d of dynCols) {
    const p = d.get();
    if (!p) continue;
    const dist = Math.hypot(nx - p[0], nz - p[1]);
    const min = d.r + 1.3;
    if (dist < min && dist > 0.001) {
      nx = p[0] + (nx - p[0]) / dist * min;
      nz = p[1] + (nz - p[1]) / dist * min;
    }
  }
  for (const c of colliders.circles) {
    const d = Math.hypot(nx - c.x, nz - c.z);
    const min = c.r + 1.3;
    if (d < min && d > 0.001) {
      nx = c.x + (nx - c.x) / d * min;
      nz = c.z + (nz - c.z) / d * min;
    }
  }
  for (const r of colliders.rects) {
    const dx = nx - r.x, dz = nz - r.z;
    if (Math.abs(dx) < r.hw + 1.2 && Math.abs(dz) < r.hz + 1.2) {
      const px = r.hw + 1.2 - Math.abs(dx), pz = r.hz + 1.2 - Math.abs(dz);
      if (px < pz) nx = r.x + Math.sign(dx) * (r.hw + 1.2);
      else nz = r.z + Math.sign(dz) * (r.hz + 1.2);
    }
  }
  nx = clamp(nx, -470, 470); nz = clamp(nz, -470, 470);
  return [nx, nz];
}
let workTickT = 0, compToastDone = false;
/* v2.0 battery */
const bat = { v: 100, charging: false, low: false };
let batReturn = false;
function startCharge() {
  batReturn = false; bat.charging = true;
  uiLock = true;
  toast('⚡ Magnetic wireless fast-charge: 20%→80% in about 90 real minutes — coffee time, fast-forward', 4600);
  flyTo({ target: new THREE.Vector3(DOCK.x, 1, DOCK.z), yaw: cam.yaw + Math.PI * 1.6, pitch: 0.7, dist: 34 }, 5.5, () => {
    bat.v = 80; bat.low = false; bat.charging = false; uiLock = false;
    speak('Ready to work');
    toast('🔋 Charged to 80% · the undock threshold also comes from the real default setting');
  });
}
const BAT_DRAIN = { mower: 0.10, snow: 0.15, blower: 0.18 }; // %/game-second while working
/* v2.5 reverse feedback: rear red light + beep timer */
let revBeepT = 0;
const revLight = (function () {
  const m = new THREE.MeshStandardMaterial({ emissiveIntensity: 2 });
  m.color = ccol(0xff4030); m.emissive = m.color.clone();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.13, 0.85), m);
  mesh.position.set(-1.38, 0.95, 0);
  mesh.visible = false;
  robot.add(mesh);
  return mesh;
})();
let detectCd = 0, pauseT = 0, turnMarkT = 0;
function tickRobot(dt) {
  const s = robotState;
  let thr = 0, str = 0;
  if (!uiLock && phase !== 'intro' && grabSeq.st === 'idle') { // lock input during the grab animation (robot brakes to a stop)
    if (keys['w'] || keys['arrowup']) thr += 1;
    if (keys['s'] || keys['arrowdown']) thr -= 1;
    if (keys['a'] || keys['arrowleft']) str += 1;
    if (keys['d'] || keys['arrowright']) str -= 1;
    if (joyState.active) { thr = -joyState.dy; str = -joyState.dx; }
  }
  if (autoMode) {
    if (thr !== 0 || str !== 0) { toggleAuto(); }
    else if (mission && phase === 'work') {
      // stuck detection: commanded forward but barely moving -> back out and re-aim
      if (autoNav.recoverT > 0) {
        autoNav.recoverT -= dt;
        thr = -1; str = autoNav.recoverDir;
        if (autoNav.recoverT <= 0) autoNav.target = null;
      } else {
        if (!autoNav.target || Math.hypot(autoNav.target[0] - s.x, autoNav.target[1] - s.z) < 3.4) {
          autoNav.target = mission.id === 'mow' ? rowTarget(mission.zone, s) : mission.zone.nearestRemaining(s.x, s.z, 1);
        }
        const cell = autoNav.target;
        if (cell) {
          const want = Math.atan2(-(cell[1] - s.z), cell[0] - s.x);
          const dh = wrapA(want - s.heading);
          str = clamp(dh * 2.2, -1, 1);
          thr = Math.abs(dh) < 1.1 ? 1 : 0.15;
        }
        const moved = Math.hypot(s.x - autoNav.lastX, s.z - autoNav.lastZ);
        if (thr > 0.5 && moved < 0.09) {
          autoNav.stillT += dt;
          if (autoNav.stillT > 1.1) {
            autoNav.stillT = 0;
            autoNav.recoverT = 1.0;
            autoNav.recoverDir = Math.random() < 0.5 ? -1 : 1;
            // stuck escalation: repeatedly stuck on the same target = an unreachable obstacle in the zone (e.g. a garage); mark its surroundings as worked and skip, so autopilot doesn't loop forever trying to finish
            const t = autoNav.target;
            if (t && mission.zone.skipUnreachable) {
              if (autoNav.blkAt && Math.hypot(autoNav.blkAt[0] - t[0], autoNav.blkAt[1] - t[1]) < 5) autoNav.blkN++;
              else { autoNav.blkAt = [t[0], t[1]]; autoNav.blkN = 1; }
              if (autoNav.blkN >= 3) {
                mission.zone.skipUnreachable(t[0], t[1], 4.5);
                autoNav.blkN = 0; autoNav.target = null;
                if (mission.id === 'mow') { autoNav.row++; autoNav.dir *= -1; }
              }
            }
          }
        } else autoNav.stillT = 0;
        autoNav.lastX = s.x; autoNav.lastZ = s.z;
      }
    }
  }
  const maxV = (keys['shift'] ? 13 : 9) * (TIME_SCALE === 1 ? 0.13 : 1);
  // v2.0 person-detect emergency stop (realistic behavior: brief, non-disruptive)
  if (pauseT > 0) { pauseT -= dt; thr = 0; str = 0; }
  detectCd -= dt;
  if (mission && phase === 'work' && detectCd <= 0 && Math.abs(s.speed) > 2) {
    const nk = nearestNpc();
    if (nk && Math.hypot(s.x - NPCS[nk].pos[0], s.z - NPCS[nk].pos[2]) < 3.2) {
      pauseT = 1.3; detectCd = 25;
      speak('Person detected');
      robot.userData.led.material.emissive.setHex(0xffb800);
      setTimeout(() => robot.userData.led.material.emissive.setHex(0x51e07c), 1600);
      unlock('safety');
    }
  }
  if (batReturn) { // low-battery return to dock: take over steering (with stuck-recovery, reusing autoNav)
    if (autoNav.recoverT > 0) {
      autoNav.recoverT -= dt; thr = -1; str = autoNav.recoverDir;
    } else {
      const want = Math.atan2(-(DOCK.z - s.z), DOCK.x - s.x);
      const dh = wrapA(want - s.heading);
      str = clamp(dh * 2.2, -1, 1);
      thr = Math.abs(dh) < 1.2 ? 1 : 0.15;
      const moved = Math.hypot(s.x - autoNav.lastX, s.z - autoNav.lastZ);
      if (thr > 0.5 && moved < 0.09) {
        autoNav.stillT += dt;
        if (autoNav.stillT > 1.1) { autoNav.stillT = 0; autoNav.recoverT = 1.0; autoNav.recoverDir = Math.random() < 0.5 ? -1 : 1; }
      } else autoNav.stillT = 0;
      autoNav.lastX = s.x; autoNav.lastZ = s.z;
    }
  }
  // v2.5 real reverse gear: S/↓ backs up from a standstill, reverse speed capped at 55% of forward; autoNav/return-to-dock recovery reversing keeps its own speed unaffected
  const autoRev = (autoMode || batReturn) && autoNav.recoverT > 0;
  const target = thr * ((thr < 0 && !autoRev) ? maxV * 0.55 : maxV);
  s.speed += clamp(target - s.speed, -22 * dt, 22 * dt);
  if (thr === 0) s.speed *= Math.pow(0.02, dt);
  s.heading += str * 2.5 * dt * (s.speed >= -0.15 ? 1 : -1) * clamp(Math.abs(s.speed) / 3 + 0.85, 0, 1.15); // tracked drive: pivot turns; when reversing, steering flips with the speed sign (rear swings, matching real reversing)
  // reverse feedback: rear red light breathes + periodic "beep" sound
  const reversing = s.speed < -0.5;
  revLight.visible = reversing;
  if (reversing) {
    revLight.material.emissiveIntensity = 1.6 + Math.sin(perfNow * 0.02) * 1.2;
    revBeepT -= dt;
    if (revBeepT <= 0) { revBeepT = 0.75; sfx('rev'); }
  } else revBeepT = 0;
  let nx = s.x + Math.cos(s.heading) * s.speed * dt;
  let nz = s.z - Math.sin(s.heading) * s.speed * dt;
  const _px = s.x, _pz = s.z, _wx = nx, _wz = nz;  // original pos / desired pos (for collision detection)
  [nx, nz] = collide(nx, nz);
  // forward probe point (clipping fix): the module head sticks ~3.3 beyond the body center; testing only the center would let the module disc poke into trunks/posts.
  // run the same push-out solve again 2.3 ahead of the body; feed the offset back to the body => the module tip stops/slides first, no longer clipping.
  {
    const _fx0 = nx + Math.cos(s.heading) * 2.3, _fz0 = nz - Math.sin(s.heading) * 2.3;
    const [_fx1, _fz1] = collide(_fx0, _fz0);
    nx += _fx1 - _fx0; nz += _fz1 - _fz0;
  }
  s.x = nx; s.z = nz;
  // collision report (physical plausibility): only report a "Head-on stop" (actual displacement < 35% of intended = blocked), announce + one-frame emergency stop + LED red flash;
  // glancing slides are silent anti-stuck assistance (relied on by the X4 probe), no spamming (X9 subtitle-rate gate ≤6/min). autoMode does not intervene.
  const _intend = Math.hypot(_wx - _px, _wz - _pz);
  const _frontal = _intend > 0.02 && Math.hypot(nx - _px, nz - _pz) < 0.35 * _intend && Math.abs(s.speed) > 1.2;
  if (_frontal && !autoMode) {
    if (!tickRobot._colHold) {
      tickRobot._colHold = true;
      s.speed *= 0.1;                                            // first-contact one-frame emergency stop (stops every time)
      const led = robot.userData.led;                            // LED red flash: flashes on every rising edge (doesn't use a subtitle)
      if (led && !tickRobot._colLed) {
        tickRobot._colLed = true;
        const c0 = led.material.color.clone();
        led.material.color.set(0xff4030).convertSRGBToLinear(); led.material.emissive.copy(led.material.color);
        setTimeout(() => { led.material.color.copy(c0); led.material.emissive.copy(c0); tickRobot._colLed = false; }, 1100);
      }
      if (!tickRobot._colT || perfNow - tickRobot._colT > 60000) { // subtitle announcement throttled to 60s (X9 noise gate ≤6/min; baseline 5.14, budget only 0.86)
        tickRobot._colT = perfNow;
        toast('🛑 SAM: obstacle detected, stopped (further contact shows only an indicator light)', 2600);
      }
    }
  } else if (!_frontal) tickRobot._colHold = false;
  // ground align
  const h = groundH(s.x, s.z);
  const ahead = groundH(s.x + Math.cos(s.heading) * 1.4, s.z - Math.sin(s.heading) * 1.4);
  const behind = groundH(s.x - Math.cos(s.heading) * 1.4, s.z + Math.sin(s.heading) * 1.4);
  const right = groundH(s.x + Math.sin(s.heading) * 0.9, s.z + Math.cos(s.heading) * 0.9);
  const left = groundH(s.x - Math.sin(s.heading) * 0.9, s.z - Math.cos(s.heading) * 0.9);
  const pitch = Math.atan2(ahead - behind, 2.8);
  const roll = Math.atan2(right - left, 1.8);
  s.pitch = lerp(s.pitch, pitch, 10 * dt);
  s.roll = lerp(s.roll, roll, 10 * dt);
  // v2.4.1 pose-aware lift: place by pose first, then compute the real corner penetration and lift the chassis precisely (P1 embedding fix)
  robot.position.set(s.x, h, s.z);
  robot.rotation.set(0, s.heading, 0);
  treadPhase += s.speed * dt; if (typeof layTread === 'function') layTread(treadPhase);  // treads roll with travel
  robot.rotateZ(s.pitch); robot.rotateX(s.roll);
  robot.updateMatrixWorld(true);
  let maxPen = 0;
  for (const [lx, lz] of [[1.35, 0.95], [1.35, -0.95], [-1.35, 0.95], [-1.35, -0.95]]) {
    _cornerV.set(lx, 0.14, lz).applyMatrix4(robot.matrixWorld);
    const pen = groundH(_cornerV.x, _cornerV.z) - _cornerV.y;
    if (pen > maxPen) maxPen = pen;
  }
  if (maxPen > 0.02) robot.position.y = h + maxPen;
  // module swap pop
  if (swapPop > 0) {
    swapPop = Math.max(0, swapPop - dt * 2.2);
    const sc = 1 + Math.sin(swapPop * Math.PI) * 0.25;
    const m = moduleMeshes[s.module];
    m.scale.setScalar(sc);
  }
  // v2.0 zero-turn turf scars (pre-OTA) — firmware narrative: gone after E6
  if (!save.ota && Math.abs(str) > 0.5 && Math.abs(s.speed) < 1.5 && !uiLock) {
    turnMarkT += dt;
    if (turnMarkT > 0.35) {
      turnMarkT = 0;
      for (const z of [zoneMow, zoneLeaf]) {
        if (z.contains(s.x, s.z)) z.stamp(s.x, s.z, s.heading, 1.1, (ctx, px, pz, pr) => {
          ctx.save(); ctx.globalAlpha = 0.5; ctx.fillStyle = '#5d5433';
          ctx.beginPath(); ctx.arc(px, pz, pr, 0, TAU); ctx.fill(); ctx.restore();
        });
      }
    }
  }
  // v2.0 battery
  if (!bat.charging) {
    const working = mission && phase === 'work' && Math.abs(s.speed) > 0.4 && s.module === mission.module;
    let drain = working ? (BAT_DRAIN[s.module] || 0.1) : (Math.abs(s.speed) > 0.5 ? 0.02 : 0.004);
    if (seasonName === 'winter') drain *= 1.3; // cold-weather drain (wiki parameter)
    bat.v = Math.max(0, bat.v - drain * dt);
    if (bat.v <= 20 && !bat.low) {
      bat.low = true;
      speak('Low battery');
      toast(`🔋 Battery 20% · ${ROBOT_NAME} auto-returns to base for a fast charge (recharge threshold from the real default setting)`, 4200);
      if (!autoMode && mission && phase === 'work') { autoUnlocked = true; }
      autoMode = false; autoNav.target = null;
      batReturn = true;
    }
    if (batReturn && Math.hypot(s.x - DOCK.x, s.z - DOCK.z) < 8.5) startCharge();
  }
  const grade = Math.abs(s.pitch) / Math.PI * 180;
  if (grade > 30) unlock('hill35');
  // slope chip
  const chip = $('slopeChip');
  if (grade > 11 && phase !== 'intro') {
    chip.classList.remove('hidden');
    $('slopeVal').textContent = Math.round(grade) + '°'; // honest geometry (hill is a real ~35°)
  } else chip.classList.add('hidden');
  // engine + work audio
  if (engineGain) {
    const v = Math.abs(s.speed) / maxV;
    engineGain.gain.value = sndOn ? v * 0.05 : 0;
    engineOsc.frequency.value = 40 + v * 55;
    if (workGain) {
      const working = sndOn && perfNow - lastFreshT < 300;
      workGain.gain.value += ((working ? (s.module === 'snow' ? 0.09 : 0.055) : 0) - workGain.gain.value) * Math.min(1, 8 * dt);
      workFilter.frequency.value = WORK_FREQ[s.module] || 800;
    }
  }
  // work painting
  if (mission && phase === 'work' && Math.abs(s.speed) > 0.4 && s.module === mission.module) {
    const z = mission.zone;
    const hx = s.x + Math.cos(s.heading) * 1.7, hz = s.z - Math.sin(s.heading) * 1.7;
    if (z.contains(hx, hz)) {
      const painters = { mow: mowStamp, snow: snowStamp, leaf: leafStamp };
      const painter = mission.id === 'mow' ? mowStamp : mission.id === 'snow' ? snowStamp : leafStamp;
      const fresh = z.stamp(hx, hz, s.heading, mission.radius, painter);
      workTickT += dt;
      if (fresh > 0 && workTickT > 0.09) {
        workTickT = 0;
        const gh = h + 0.5;
        if (mission.id === 'mow') {
          spawnBurst(s.x - Math.cos(s.heading) * 1.5, gh, s.z + Math.sin(s.heading) * 1.5, [0.45, 0.62, 0.25], 4, 2.2, 2.5, [0, 0, 0]);
        } else if (mission.id === 'snow') {
          // arc of snow to the right side
          const sx = Math.sin(s.heading), sz = Math.cos(s.heading);
          spawnBurst(s.x + Math.cos(s.heading) * 2.2, gh + 1.2, s.z - Math.sin(s.heading) * 2.2, [0.95, 0.97, 1], 7, 2.6, 7, [sx * 6, 0, sz * 6]);
        } else {
          spawnBurst(s.x + Math.cos(s.heading) * 3.2, gh, s.z - Math.sin(s.heading) * 3.2, [0.8, 0.45, 0.15], 5, 3.4, 3, [Math.cos(s.heading) * 5, 0, -Math.sin(s.heading) * 5]);
        }
      }
      if (fresh > 0) {
        lastFreshT = perfNow; updateAreaHud();
        save.stats.acres += fresh * 4 / 4047; // 4m²/tile → acres
        if (mission.id === 'snow') save.stats.snowM += fresh * 2;
        window.JUICE && JUICE.onFresh(fresh, hx, hz, mission.id); // P0 game-feel: coins / floating text / dropped boxes
      }
      if (z.pct() >= 0.93) completeMission();
    }
  }
  // v2.4 demo side-quest painting (any work module, yellow-box area)
  if ((quest.gus === 'active' || quest.priya === 'active') && Math.abs(s.speed) > 0.4 && s.module !== 'arm') {
    const hx2 = s.x + Math.cos(s.heading) * 1.7, hz2 = s.z - Math.sin(s.heading) * 1.7;
    const defs = [[gusDemoZone, 'gus', gusDemoOutline], [priyaDemoZone, 'priya', priyaDemoOutline]];
    for (const [qz, key, ol] of defs) {
      if (quest[key] !== 'active' || !qz.contains(hx2, hz2)) continue;
      const fr = qz.stamp(hx2, hz2, s.heading, 2.6, mowStamp);
      if (fr > 0) lastFreshT = perfNow;
      if (qz.pct() >= 0.9) {
        quest[key] = 'done'; ol.visible = false;
        if (key === 'gus') {
          unlock('gusStep');
          toast('🧓 GUS stares at the stripes for ten seconds: "…hmph, straight enough. I still love my old rig — but that thing of yours is genuinely quiet."', 6500);
        } else {
          unlock('rescue');
          toast('💼 PRIYA: "Lifesaver! …So what\'s it cost in electricity a year? Actually, don\'t tell me — I don\'t want to be tempted."', 6200);
        }
      }
    }
  }
  // prompts
  if (!uiLock && phase !== 'intro' && phase !== 'done-all') {
    const nk = nearestNpc();
    const nearDock = Math.hypot(s.x - DOCK.x, s.z - DOCK.z) < 9;
    if (nk) {
      const n = NPCS[nk];
      setPrompt(`Press <span class="kbd">E</span> to talk with ${n.name.split(' ')[0]}`);
    } else if (nearDock) {
      setPrompt(`Yarbo Dock · <span class="kbd">1</span>Mow <span class="kbd">2</span>Snow <span class="kbd">3</span>Leaves <span class="kbd">4</span> Arm`);
    } else setPrompt(null);
    // competitor easter egg
    if (!compToastDone && Math.hypot(s.x - 60, s.z - 108) < 10) {
      compToastDone = true;
      toast('A wheeled mower robot spun out on a 30° slope for three days… Tracks: excuse me, coming through.', 4500);
    }
  } else setPrompt(null);
}

/* ---------- ambient animation ---------- */
let perfNow = 0;
function tickAmbient(dt, t) {
  // markers bob
  for (const k of Object.keys(NPCS)) {
    const n = NPCS[k];
    if (n.marker.visible) {
      n.marker.position.y = groundH(n.pos[0], n.pos[2]) + 3.0 + Math.sin(t * 2.6) * 0.25;
      n.marker.rotation.y = t * 1.4;
    }
    // wave when near
    const d = Math.hypot(robotState.x - n.pos[0], robotState.z - n.pos[2]);
    const arm = n.mesh.userData.parts.waveArm;
    if (arm) {
      const targetR = d < 12 ? Math.PI * 0.82 + Math.sin(t * 7) * 0.25 : 0.08;
      arm.rotation.z = lerp(arm.rotation.z, targetR, 6 * dt);
    }
  }
  /* v3: game_life.js fully takes over Gus's four-season schedule (ride-on patrol/leaf-raking/snow blower); this old block is disabled to save CPU; game_life's self-healing layer already covers it. Kept for reference.
  // v2.4 Gus's seasonal labor (always working — that's the persona itself)
  {
    const gm = NPCS.gus.mesh;
    const arm = gm.userData.parts.waveArm;
    if (seasonName === 'summer' || seasonName === 'sunrise') {
      gasBlower.visible = false;
      const rows = [-70, -82, -94, -106], L = 92, sp = 4.5;
      const seg = L / sp, total = seg * rows.length;
      const tp = t % total, ri = Math.floor(tp / seg), u = (tp % seg) / seg;
      const dir = ri % 2 ? -1 : 1;
      const x = dir > 0 ? -336 + u * L : -244 - u * L, z = rows[ri];
      ridingMower.position.set(x, groundH(x, z), z);
      ridingMower.rotation.y = dir > 0 ? 0 : Math.PI;
      gm.position.set(x - dir * 0.45, groundH(x, z) + 0.55, z);
      gm.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2;
      if (arm) arm.rotation.z = 0.15 + Math.sin(t * 3) * 0.05; // holding the steering wheel
    } else if (seasonName === 'winter') {
      ridingMower.position.set(-262, groundH(-262, -100), -100); ridingMower.rotation.y = 0.3;
      gasBlower.visible = true;
      gasBlower.position.set(-296, groundH(-296, -50), -50);
      const cyc = t % 5;
      gm.position.set(-297.6, groundH(-297.6, -50), -50);
      gm.rotation.y = -Math.PI / 2 + 0.2;
      if (arm) arm.rotation.z = cyc < 2.2 ? Math.abs(Math.sin(t * 7)) * 1.1 : -0.1; // three pull-cord tugs → hand on the lower back
      gm.rotation.x = cyc < 2.2 ? 0 : -0.12;
      if (cyc >= 2.2 && cyc < 2.3) gasBlower.rotation.z = 0.04; else gasBlower.rotation.z = 0;
    } else { // autumn: raking leaves
      gasBlower.visible = false;
      ridingMower.position.set(-262, groundH(-262, -100), -100);
      gm.position.set(-280, groundH(-280, -70), -70);
      gm.rotation.y = 1.1; gm.rotation.x = 0.08;
      if (arm) arm.rotation.z = 0.5 + Math.sin(t * 2.2) * 0.45; // raking rhythm
    }
    NPCS.gus.pos[0] = gm.position.x; NPCS.gus.pos[2] = gm.position.z;
  }
  */
  // night watch: raccoon flees / SAM clock / alarm light
  if (nw.fleeT && perfNow - nw.fleeT < 4000) {
    raccoon.position.x += dt * 5.5;
    raccoon.position.z += dt * 2.2;
    raccoon.position.y = groundH(raccoon.position.x, raccoon.position.z);
    raccoon.rotation.y = -0.4;
  }
  if (nw.phase === 'monitor' || nw.phase === 'resolve') {
    const s2 = Math.floor(t) % 60, m2 = Math.floor(t / 60) % 60;
    $('samClock').textContent = `02:${String(47 + m2).padStart(2, '0')}:${String(s2).padStart(2, '0')}`;
    if (samPack.userData.beacon) samPack.userData.beacon.emissiveIntensity = nw.phase === 'resolve' ? (Math.sin(t * 10) > 0 ? 2.5 : 0.2) : 0;
  }
  // tree canopy sways in the wind (visual polish #3)
  for (const tr of TREES) tr.rotation.z = Math.sin(t * 0.7 + tr.userData.swayPhase) * 0.012;
  // boat drift
  boat.position.y = 0.1 + Math.sin(t * 0.9) * 0.12;
  boat.rotation.y = Math.sin(t * 0.22) * 0.4;
  boat.rotation.z = Math.sin(t * 1.1) * 0.03;
  // celestial follow
  {
    const dir = sunOffset.v.clone().normalize();
    sunGlow.position.copy(camTarget).addScaledVector(dir, 480);
    moon.position.set(camTarget.x - 260, camTarget.y + 210, camTarget.z - 300);
    stars.position.set(camTarget.x, 0, camTarget.z);
  }
  // clouds
  for (const c of clouds) {
    c.position.x += c.userData.v * dt;
    if (c.position.x > 420) c.position.x = -420;
  }
  // rtk + robot led pulse
  const led = world.userData.rtk.userData.led;
  led.material.emissiveIntensity = 1.6 + Math.sin(t * 4) * 1.2;
  competitor.userData.led.material.emissiveIntensity = 1.2 + Math.sin(t * 6) * 1.1;
  // outline pulse
  for (const k of Object.keys(outlines)) {
    if (outlines[k].visible) outlines[k].material.opacity = 0.55 + Math.sin(t * 3.2) * 0.35;
  }
  // dog behaviour
  const dd = Math.hypot(robotState.x - dogState.x, robotState.z - dogState.z);
  let tgtX = 40 + Math.sin(t * 0.4) * 9, tgtZ = 70 + Math.cos(t * 0.3) * 8;
  if (dd < 26 && robotState.x > -8 && robotState.z > 12) { // chase within Henderson yard vicinity
    tgtX = robotState.x - Math.cos(robotState.heading) * 4;
    tgtZ = robotState.z + Math.sin(robotState.heading) * 4;
  }
  const ddx = tgtX - dogState.x, ddz = tgtZ - dogState.z;
  const dl = Math.hypot(ddx, ddz);
  if (dl > 1.6) {
    const sp = Math.min(7, dl) * dt;
    dogState.x += ddx / dl * sp * 6.5 / 7;
    dogState.z += ddz / dl * sp * 6.5 / 7;
    dogState.heading = Math.atan2(-ddz, ddx);
    dog.userData.legs.forEach((l, i) => l.rotation.x = Math.sin(t * 14 + i * Math.PI) * 0.6);
  } else dog.userData.legs.forEach(l => l.rotation.x *= 0.8);
  dog.userData.tail.rotation.x = Math.sin(t * 9) * 0.5;
  dog.position.set(dogState.x, groundH(dogState.x, dogState.z), dogState.z);
  dog.rotation.y = dogState.heading;
  // kid + ball after mission 1
  if (kid.visible) {
    const bx = 32 + Math.sin(t * 0.9) * 2.6;
    ball.position.set(bx, 0.42 + Math.abs(Math.sin(t * 3)) * 0.7, 25 + Math.cos(t * 0.9) * 1.6);
    ball.rotation.z = -t * 3;
    kid.rotation.y = Math.atan2(-(ball.position.z - kid.position.z), ball.position.x - kid.position.x);
  }
  // clones wander (epilogue)
  for (const c of clones) {
    const u = c.userData;
    u.a += dt * 0.5;
    const x = u.cx + Math.cos(u.a) * u.r, z = u.cz + Math.sin(u.a) * u.r;
    c.position.set(x, groundH(x, z), z);
    c.rotation.y = -u.a - Math.PI / 2;
  }
  // wheelchair user gentle idle
  NPCS.margaret.mesh.position.y = groundH(NPCS.margaret.pos[0], NPCS.margaret.pos[2]) + Math.sin(t * 1.8) * 0.02;
}

/* ---------- camera ---------- */
function tickCamera(dt) {
  if (flight) {
    flight.t += dt / flight.dur;
    const t = sm01(flight.t);
    camTarget.lerpVectors(flight.from.target, flight.to.target, t);
    cam.yaw = lerp(flight.from.yaw, flight.to.yaw, t);
    cam.pitch = lerp(flight.from.pitch, flight.to.pitch, t);
    cam.dist = lerp(flight.from.dist, flight.to.dist, t);
    cam.tYaw = cam.yaw; cam.tPitch = cam.pitch; cam.tDist = cam.dist;
    if (flight.t >= 1) { const f = flight; flight = null; if (f.then) f.then(); }
  } else {
    cam.yaw = lerp(cam.yaw, cam.tYaw, 1 - Math.pow(0.0001, dt));
    cam.pitch = lerp(cam.pitch, cam.tPitch, 1 - Math.pow(0.0001, dt));
    cam.dist = lerp(cam.dist, cam.tDist, 1 - Math.pow(0.001, dt));
    if (phase === 'intro') {
      cam.tYaw += dt * 0.05;
      camTarget.lerp(new THREE.Vector3(-80, 0, 10), 1 - Math.pow(0.001, dt));
    } else if (earthMode) {
      if (!dragging && !REDUCED) cam.tYaw += dt * 0.03;
    } else {
      const gh = groundH(robotState.x, robotState.z);
      camTarget.lerp(new THREE.Vector3(robotState.x, gh + 1.2, robotState.z), 1 - Math.pow(0.00001, dt));
    }
  }
  const cx = camTarget.x + Math.cos(cam.yaw) * Math.cos(cam.pitch) * cam.dist;
  const cz = camTarget.z + Math.sin(cam.yaw) * Math.cos(cam.pitch) * cam.dist;
  let cy = camTarget.y + Math.sin(cam.pitch) * cam.dist;
  const minY = groundH(cx, cz) + 1.6;
  if (cy < minY) cy = minY;
  // line-of-sight occlusion: terrain behind a slope blocks the robot → raise the camera to see over it (only active when occluded; on flat ground lift=0; recomputed from baseline each frame, no accumulation)
  if (phase !== 'intro' && !earthMode) {
    let lift = 0;
    for (let s = 0.15; s <= 0.85; s += 0.1) {
      const px = cx + (camTarget.x - cx) * s, pz = cz + (camTarget.z - cz) * s;
      const py = cy + (camTarget.y - cy) * s;
      const over = groundH(px, pz) + 0.4 - py;   // 0.4m line-of-sight ground clearance
      if (over > 0) lift = Math.max(lift, over / (1 - s));
    }
    if (lift > 0) cy += Math.min(lift, 8);        // lift capped at 8m to guard against extreme terrain
  }
  // prevent camera clipping into buildings: zooming in close against a house drops the camera point inside it → raise it above the roof (reuses WORLD.lots authoritative footprint)
  if (phase !== 'intro' && !earthMode && typeof WORLD !== 'undefined') {
    for (const k in WORLD.lots) {
      const h = WORLD.lots[k].house;
      if (Math.abs(cx - h.x) < h.w / 2 + 0.5 && Math.abs(cz - h.z) < h.d / 2 + 0.5) {
        const roof = groundH(h.x, h.z) + 7.5;
        if (cy < roof) cy = roof;
        break;
      }
    }
  }
  camera.position.set(cx, cy, cz);
  camera.lookAt(camTarget);
  // keep sun + shadow frustum centered on the action
  sun.target.position.copy(camTarget);
  sun.position.copy(camTarget).add(sunOffset.v);
}

/* ---------- v2.4 two new neighbors: dialogue pools (adapted from real community research; sources in the PRD) ---------- */
const GUS_TALK = [
  'My 54-inch zero-turn cost me $4,800 back in the day. Two hundred a year in upkeep minimum, and the battery dies every spring without fail — that\'s a relationship, understand?',
  'Two acres, ninety minutes, then a beer. That little yellow box of yours? Takes it all afternoon! Ha!',
  'Seven thousand dollars? I could build it a house! (Saw that one on a forum — spoke to my soul.)',
  'My carburetor doesn\'t need WiFi.',
  'Ethanol gas is garbage! Leave it a month and it gums the carburetor into glue — so at season\'s end I drain every last drop. Every. Single. Drop.',
  'See this finger? Half gone. Winter of \'98 the snow chute clogged and I reached right in… don\'t you do that. Now I use a stick — smart, eh?',
  'Shoveling\'s a heart-killer — kills about a hundred folks a year. Me? I\'m 62 and I call it my gym. My doctor disagrees, but what does he know.',
  'A robot? Can it tell my wife\'s tulips from weeds? Old Wilson\'s machine — the gophers chewed through its wire in three days!',
  'My \'74 snow blower has thrown snow for fifty winters and still roars. Your robot? It has a subscription fee.',
  'The repair shop\'s three weeks backed up in spring! So a man learns to fix his own — a carburetor\'s 25 bucks online, and I can swap it blindfolded.',
  'Mowing is my therapy. The engine roars and my troubles vanish — what do you kids call it? Meditation? Right — gasoline meditation.',
  'Fine, fine… that thing of yours is quiet, I\'ll give it that. I said nothing — don\'t write it down.'
];
const GUS_QUIPS = [
  'The smell of gasoline — now that\'s what a Saturday morning smells like!',
  'Steady as a spinning top! Runs like a top!',
  'Things just aren\'t built like they used to be.',
  'The pull cord? Fires on the third yank. The third… okay, the fifth.'
];
function gusAnchor() { return [NPCS.gus.pos[0], NPCS.gus.pos[2]]; }
const PRIYA_TALK = [
  'GreenCrew says Thursday. Which hour on Thursday? Their window is "8 a.m. to 4 p.m." — I suppose that\'s a kind of punctual.',
  'The price-hike letter came again this year: fuel, labor, insurance… a new reason every year. I don\'t dare add up the yearly bill.',
  'Last month a new crew trimmed my hydrangeas like weeds. Not even a note.',
  'Snow days are the worst: the contract says "within 4 hours of snowfall." But I leave for the airport at 7 and the snow stops at 5 — you do the math.',
  'But honestly — I haven\'t touched a mower in ten years. My weekends are mine, my back is mine. That\'s what the money buys, and it\'s worth it.',
  'Their stripes are genuinely professional, and I could never mix the fertilizer myself. Leave the expert work… to the experts, most of the time.',
  'How much is that robot of yours? …Wait, a year of service fees is nearly half of one. Don\'t tell GreenCrew I asked.',
  'Their sales calls never end. The aeration service I cancelled last year texted again this year: "We\'re aerating tomorrow." — zombie service, you can\'t kill it.',
  'A "service completed" slip on the door, but the doorbell cam shows they stayed 9 minutes — I sent support both, side by side.',
  'I still tip the guy $100 at Christmas — good people, bad system.',
  'Speaking of stripes, can a robot do the ballpark pattern the pros do? …What? You pick the pattern? And adjust the angle? …I\'ll be going now.'
];
/* ---------- v2.3 free scenario select · Free Play ---------- */
let freeMode = false;
const FREE_DEFS = [
  { id: 'mow',   icon: '☀️', name: 'Summer Mowing', desc: "Henderson's 3-acre estate · striped rows · 35° back slope" },
  { id: 'leaf',  icon: '🍂', name: 'Fall Leaf-Blowing', desc: "Dave's maple grove · clear a carpet of gold in one pass" },
  { id: 'snow',  icon: '❄️', name: 'Winter Snow', desc: "Margaret's 100-yard driveway · blizzard under the stars" },
  { id: 'night', icon: '🌙', name: 'SAM Night Watch', desc: 'A noise at night · night-vision patrol · two-way hail' },
  { id: 'arm',   icon: '🦾', name: 'Arm Cleanup', desc: 'A1 Handy · pick up clutter / water dry spots / pull dandelions' },
  { id: 'roam',  icon: '🛰', name: 'Free Roam', desc: 'Wander the summer neighborhood · survey · photos' }
];
const FREE_START = { mow: [20, 30, 0], leaf: [-136, 30, 0], snow: [-72, -8, Math.PI / 2], arm: [30, 44, 0.5], roam: [180, -10, 2.4] };
function openModeSel() {
  if (phase === 'intro' || dlgQueue || nw.phase !== 'off' || photoMode) return;
  $('modeGrid').innerHTML = FREE_DEFS.map(d =>
    `<button class="modeCard" data-mode="${d.id}"><span class="mi">${d.icon}</span><b>${d.name}</b><span>${d.desc}</span></button>`).join('');
  $('modeSel').classList.remove('hidden');
  uiLock = true;
}
function closeModeSel() { $('modeSel').classList.add('hidden'); uiLock = false; }
function abandonStoryMission() {
  if (!mission || freeMode) return;
  window.missionActive = false; // story mission paused/abandoned
  outlines[mission.outline].visible = false;
  snowDeadline.active = false; $('dlChip').classList.add('hidden');
  autoMode = false; $('autoBtn').classList.add('hidden');
  missionIdx--; // step back so the neighbor's ! marker reappears; talking again resumes it (zone progress is preserved)
  mission = null; phase = 'roam';
  refreshMarkers();
  toast('Story mission paused (progress saved) — go back to a neighbor to continue');
}
function startFree(id) {
  closeModeSel();
  abandonStoryMission();
  if (freeMode && mission) { outlines[mission.outline].visible = false; mission = null; }
  freeMode = false;
  if (id === 'roam') {
    phase = 'roam'; // fix: when switching from free work (freeMode) to roam, abandonStoryMission returns early without resetting phase, causing environment events to be suppressed by phase!==roam
    setSeason('summer', 2); setWeather('none'); springLawns();
    teleportTo(FREE_START.roam);
    setMissionCard('Free Play', 'Free Roam', 'Press <b>M</b> to survey · <b>P</b> for photos · ☰ Modes (top-right) to switch anytime', false);
    toast('🛰 Free Roam · do whatever you like');
    return;
  }
  if (id === 'night') {
    setSeason('summer', 1); setWeather('none');
    setTimeout(() => startNightWatch(() => toast('🌙 Night shift over · use ☰ (top-right) to play again (the truth is randomized)')), 800);
    return;
  }
  if (id === 'arm') {
    setSeason('summer', 2); setWeather('none');
    setModule('arm');
    // re-place the yard items
    yardItems.forEach(it => { it.done = false; it.mesh.visible = true; });
    for (const p of DRY_PATCHES) p.done = false;
    zoneMow.repaintBase(); setupYardDryRepaint();
    cargo.n = 0; cargo.dragging = null; weedCombo = 0; waterCount = 0;
    teleportTo(FREE_START.arm);
    setMissionCard('Free Play · A1 Handy', 'Arm Cleanup', 'Targets are auto-detected in view; get close and press <b>E</b> to handle them. When the cart is full, return to the dock to unload.', false);
    toast('🦾 Auto-swapped to the A1 arm · yard clutter rearranged');
    return;
  }
  // the three work missions: jump straight in, no dialogue
  const m = MISSIONS.find(x => x.id === id);
  freeMode = true;
  mission = m; phase = 'work';
  m.zone.reset();
  if (m.season !== seasonName) setSeason(m.season, 2.2);
  if (m.season === 'autumn') { setWeather('leaf'); setTimeout(scatterLeaves, 800); }
  else if (m.season === 'winter') { setWeather('snow'); setTimeout(() => { snowOverZone(); snowLawns(); }, 1200); }
  else setWeather('none');
  snowDeadline.active = false; $('dlChip').classList.add('hidden');
  setModule(m.module);
  autoUnlocked = true; autoMode = false; lastMilestone = 0;
  outlines[m.outline].visible = true;
  teleportTo(FREE_START[id]);
  $('wxChip').classList.remove('hidden'); $('wxVal').textContent = m.wx;
  setMissionCard('Free Play', m.title, m.objWork + ' <br>Past 35% you can press <b>F</b> for autopilot.', true);
  updateAreaHud();
  toast(`${FREE_DEFS.find(d => d.id === id).icon} Free mode started · auto-swapped to ${MODULE_INFO[m.module].label}`);
}
function setupYardDryRepaint() { // repaint dry patches (repaintBase wipes them out)
  for (const p of DRY_PATCHES) {
    const [px, pz] = zoneMow.toPx(p.x, p.z);
    const ctx = zoneMow.ctx, pr = 2.2 / zoneMow.w * zoneMow.res;
    ctx.save(); ctx.globalAlpha = 0.85; ctx.fillStyle = '#b9a14e';
    ctx.beginPath(); ctx.ellipse(px, pz, pr, pr * 0.8, 1, 0, TAU); ctx.fill(); ctx.restore();
  }
  zoneMow.tex.needsUpdate = true;
}
function teleportTo([x, z, h]) {
  robotState.x = x; robotState.z = z; robotState.heading = h; robotState.speed = 0;
  flyTo({ target: new THREE.Vector3(x, 1.2, z), yaw: Math.PI - h + 0.4, pitch: 0.42, dist: 26 }, 1.6);
}
$('modeBtn').addEventListener('click', openModeSel);
$('modeClose').addEventListener('click', closeModeSel);
$('modeGrid').addEventListener('click', e => {
  const card = e.target.closest('.modeCard');
  if (card) startFree(card.dataset.mode);
});

/* ---------- v2.4 demo side-quest zones + GreenCrew event ---------- */
const gusDemoZone = new WorkZone({
  minX: -290, maxX: -274, minZ: -100, maxZ: -84, res: 128,
  maskFn: () => true,
  drawBase(ctx, W, H) { paintGrass(ctx, W, H); }
});
const priyaDemoZone = new WorkZone({
  minX: 16, maxX: 32, minZ: -52, maxZ: -36, res: 128,
  maskFn: () => true,
  drawBase(ctx, W, H) { paintGrass(ctx, W, H); }
});
const gusDemoOutline = zoneOutline(gusDemoZone);
const priyaDemoOutline = zoneOutline(priyaDemoZone);
const quest = { gus: 'idle', priya: 'idle' };
/* GreenCrew Thursday service crew */
const crewWorkers = [person({ shirt: 0x2f9e4f, pants: 0x3a3f46, skin: 0xd9a678, hair: 0x2a2420 }),
                     person({ shirt: 0x2f9e4f, pants: 0x3a3f46, skin: 0x8a5a3c, hair: 0x1a1512 })];
crewWorkers.forEach(w => { w.visible = false; world.add(w); });
const crew = { st: 'idle', t: 0, noShowUntil: 0, cd: 0, day: 0, workStart: 0 };
function tickCrew(dt) {
  const TM = window.TIME;
  if (crew.st === 'idle') {
    if (mission || phase !== 'roam' || seasonName === 'winter' || nw.phase !== 'off') return;
    if (!TM) {                                    // no time system attached: keep the old random trigger to avoid regression
      crew.cd -= dt;
      if (crew.cd > 0) return;
      crew.cd = 90;
      if (Math.random() < 0.7) return;
    } else {
      if (crew.day === TM.day) return;            // at most one shift per day
      const m = TM.minutes;
      if (m < 570 || m > 640) return;             // 9:30 arrival window (past 10:40, no-show for the day)
      crew.day = TM.day;
      if (Math.random() < 0.25) {                 // no-show story variant
        toast('📋 GreenCrew text: "Crew\'s fully booked today; your service is pushed to tomorrow." (2nd time this month)', 5600);
        return;
      }
    }
    crew.st = 'arrive'; crew.t = 0;
    crewTruck.visible = true;
    crewTruck.position.set(176, 0, -4);
    crewTruck.rotation.y = Math.PI;
    toast('🚛 GreenCrew arrives — booking window "sometime in the morning," here at 9:30 today');
    return;
  }
  crew.t += dt;
  const nowM = TM ? TM.minutes : 585 + crew.t * 6;      // approximate minute advance when TIME is absent
  if (crew.st === 'arrive') {
    crewTruck.position.x -= dt * 15;
    if (crewTruck.position.x <= 64) {
      crew.st = 'unload'; crew.t = 0; crew.workStart = nowM;
      crewWorkers.forEach((w, i) => { w.visible = true; w.position.set(62 + i * 3, 0, -12 - i * 2); });
      sfx('swap');
      toast('🧰 GreenCrew unloads gear… (they work on the world clock; use ⏱ top-right to fast-forward)');
    }
  } else if (crew.st === 'unload') {                     // unload gear ~15 game minutes
    crewWorkers.forEach((w, i) => {
      w.position.set(62 + i * 3 + Math.sin(crew.t * 1.5 + i) * 1.2, 0, -12 - i * 2 + Math.cos(crew.t * 1.2 + i) * 1.2);
      w.rotation.y = Math.sin(crew.t + i) * 0.8;
    });
    if (nowM >= crew.workStart + 15 || nowM < crew.workStart) crew.st = 'work';
  } else if (crew.st === 'work') {                        // 9:45–10:45 advance steadily across 4 lanes
    const p = clamp((nowM - 585) / 60, 0, 1);
    crewWorkers.forEach((w, i) => {
      const lane = Math.min(3, Math.floor(p * 4));
      const u = (p * 4) % 1;
      const dir = lane % 2 ? -1 : 1;
      const x = dir > 0 ? 24 + u * 56 : 80 - u * 56;
      w.position.set(x + (i ? -3 : 3), 0, -22 - lane * 7 - i * 2);
      w.rotation.y = dir > 0 ? 0.6 : 2.5;
    });
    if (nowM >= 645 || nowM < 570) {                      // 10:45 pack up (fallback across day boundary)
      crew.st = 'leave'; crew.t = 0;
      crewWorkers.forEach(w => w.visible = false);
      toast('📋 GreenCrew: done and packed up, about 1 hour. Note: "Please put away the dog toys next time, thanks."', 5200);
    }
  } else if (crew.st === 'leave') {
    crewTruck.position.x += dt * 16;
    if (crewTruck.position.x > 176) { crewTruck.visible = false; crew.st = 'idle'; crew.cd = 240; }
  }
}
/* ---------- v2.2 night-shift chapter state machine ---------- */
const nw = { phase: 'off', truth: null, savedLight: null, fleeT: 0, spot: [82, 33] };
nw.active = false;   // integration contract: true while night watch is running (the time module yields lighting control based on this)
window.nw = nw;      // top-level const isn't on window; explicitly expose a read-only reference
function nightDim(on) {
  if (on) {
    nw.savedLight = { sun: sun.intensity, hemi: hemi.intensity, star: starMat.opacity, moon: moon.material.opacity };
    sun.intensity *= 0.22; hemi.intensity *= 0.45;
    starMat.opacity = 0.85; moon.material.opacity = 0.95;
    $('nightOv').classList.remove('hidden');
  } else if (nw.savedLight) {
    sun.intensity = nw.savedLight.sun; hemi.intensity = nw.savedLight.hemi;
    starMat.opacity = nw.savedLight.star; moon.material.opacity = nw.savedLight.moon;
    $('nightOv').classList.add('hidden');
  }
}
function startNightWatch(onDone) {
  nw.phase = 'bedroom'; nw.onDone = onDone;
  nw.active = true;
  uiLock = true;
  document.querySelectorAll('.nwName').forEach(e => e.textContent = ROBOT_NAME);
  $('bedroom').classList.remove('hidden');
  sfx('swap'); // "CLANG"
  setTimeout(() => sfx('swap'), 400);
}
$('phone').addEventListener('click', () => {
  if (nw.phase !== 'bedroom') return;
  nw.phase = 'monitor';
  $('phone').style.transform = 'scale(6)';
  $('phone').style.boxShadow = '0 0 200px rgba(80,160,255,.8)';
  setTimeout(() => {
    $('bedroom').classList.add('hidden');
    $('phone').style.transform = '';
    // enter SAM monitoring
    nightDim(true);
    canvas.classList.add('nv');
    $('samUI').classList.remove('hidden');
    $('hud').style.visibility = 'hidden';
    samPack.visible = true;
    uiLock = false;
    // robot sets out from the dock; set up the ground truth
    robotState.x = DOCK.x - 4; robotState.z = DOCK.z; robotState.heading = Math.PI * 0.75; robotState.speed = 0;
    const roll = Math.random();
    nw.truth = roll < 0.4 ? 'raccoon' : roll < 0.7 ? 'cats' : 'branch';
    if (nw.truth === 'raccoon') {
      trashcan.rotation.z = Math.PI / 2 - 0.2;
      trashcan.position.y = groundH(84, 30) + 0.35;
      raccoon.position.set(82, groundH(82, 33), 33);
      raccoon.rotation.y = -0.8; raccoon.visible = true;
      window.JUICE && JUICE.dex && (JUICE.dex('animal', 'raccoon'), JUICE.dex('postcard', 'nightwatch')); // v3.2 dex
      nw.spot = [82, 33];
    } else if (nw.truth === 'cats') {
      cat1.position.set(123.5, groundH(123.5, 70) + 0.95, 70); cat1.rotation.y = Math.PI; cat1.visible = true;
      cat2.position.set(123.5, groundH(123.5, 72) + 0.95, 72); cat2.visible = true;
      window.JUICE && JUICE.dex && (JUICE.dex('animal', 'cat'), JUICE.dex('postcard', 'nightwatch')); // v3.2 dex
      nw.spot = [122, 71];
    } else {
      nw.spot = [46, 40]; // a branch under Henderson's side window (reuse an existing branch prop slot? spawn one)
      addYardItem('branch', 46, 40);
    }
    speak('Night patrol');
    toast('🌙 SAM night patrol begins — the sound is coming from ' + (nw.truth === 'cats' ? 'the east wall' : 'the garage') + ', drive over to check (green = night vision)', 5600);
  }, 600);
});
function nightWatchInteract() {
  if (nw.phase !== 'monitor') return false;
  const d = Math.hypot(robotState.x - nw.spot[0], robotState.z - nw.spot[1]);
  if (d > 7) return false;
  // hail: random human voice / dog bark
  const useBark = Math.random() < 0.5;
  speak(useBark ? 'Woof! Woof!' : 'Hey!');
  if (useBark) unlock('bark');
  nw.phase = 'resolve';
  if (nw.truth === 'raccoon') {
    toast('🦝 A raccoon freezes for two seconds clutching an apple core… then drags its prize off. Trash can: down.', 5200);
    nw.fleeT = perfNow;
  } else if (nw.truth === 'cats') {
    toast('🐈 Two cats vanish over the wall in an instant, as if they were never there.', 4600);
    cat1.visible = cat2.visible = false;
    spawnBurst(123.5, groundH(123.5, 71) + 1.2, 71, [0.8, 0.8, 0.85], 10, 2, 3, [0, 0, 0]);
  } else {
    toast('🌿 It\'s a branch scraping the wall. It doesn\'t respond to the hail, because it\'s a branch.', 5200);
    unlock('falseAlarm');
  }
  setTimeout(endNightWatch, nw.truth === 'raccoon' ? 4200 : 3000);
  return true;
}
function endNightWatch() {
  nw.phase = 'off';
  nw.active = false;
  nwNavDispose(); // fully remove compass/arrow/beacon
  canvas.classList.remove('nv');
  $('samUI').classList.add('hidden');
  nightDim(false);
  $('hud').style.visibility = 'visible';
  raccoon.visible = false;
  trashcan.rotation.z = 0; trashcan.position.y = groundH(84, 30);
  unlock('nightWarden');
  evMark('nightwatch'); persist();
  toast('📱 Yard secure · recording saved — you roll over and go back to sleep.', 5200);
  if (nw.onDone) { const f = nw.onDone; nw.onDone = null; setTimeout(f, 2500); }
}

/* ---------- v2.5 SAM night-watch direction guidance: compass strip + target beacon + screen-edge arrow ----------
   All exist only while nw is active (monitor/resolve) and are fully removed on exiting night watch; does not touch the nw state machine or truths. */
const nwNav = { wrap: null, canvas: null, ctx: null, arrow: null, glyph: null, distEl: null, beacon: null, pillarMat: null, ringMat: null, ring: null, hintTxt: '' };
const NW_OCT = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
function nwNavBuild() {
  if (nwNav.wrap) return;
  const w = document.createElement('div');
  w.id = 'nwNav';
  w.style.cssText = 'position:fixed;inset:0;z-index:22;pointer-events:none';
  // compass strip (night-vision green, matching samUI's dark palette)
  const c = document.createElement('canvas');
  c.id = 'nwCompass';
  c.width = 480; c.height = 46;
  c.style.cssText = 'position:absolute;top:42px;left:50%;transform:translateX(-50%);width:336px;height:32px;background:rgba(6,14,9,.72);border:1px solid rgba(120,255,160,.35);border-radius:8px';
  w.appendChild(c);
  // screen-edge arrow (points the way when the target is off-screen)
  const a = document.createElement('div');
  a.id = 'nwArrow';
  a.style.cssText = 'position:absolute;left:0;top:0;display:none;font-family:var(--mono);font-size:13px;color:#8ef0a8;background:rgba(6,14,9,.78);border:1px solid rgba(120,255,160,.45);border-radius:8px;padding:4px 10px;white-space:nowrap';
  a.innerHTML = '<span id="nwArrowGlyph" style="display:inline-block">▶</span> <b id="nwArrowDist" style="font-weight:600;font-family:var(--mono)"></b>';
  w.appendChild(a);
  document.body.appendChild(w);
  nwNav.wrap = w; nwNav.canvas = c; nwNav.ctx = c.getContext('2d');
  nwNav.arrow = a; nwNav.glyph = a.querySelector('#nwArrowGlyph'); nwNav.distEl = a.querySelector('#nwArrowDist');
}
function nwBeaconBuild() {
  if (nwNav.beacon) return;
  const g = new THREE.Group();
  const pm = new THREE.MeshBasicMaterial({ color: ccol(0x7fffa0), transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.85, 15, 12, 1, true), pm);
  pillar.position.y = 7.5;
  g.add(pillar);
  const rm = new THREE.MeshBasicMaterial({ color: ccol(0x8ef0a8), transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.7, 24), rm);
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.15;
  g.add(ring);
  g.visible = false;
  world.add(g);
  nwNav.beacon = g; nwNav.pillarMat = pm; nwNav.ringMat = rm; nwNav.ring = ring;
}
function nwNavDispose() {
  if (nwNav.wrap) { nwNav.wrap.remove(); nwNav.wrap = null; nwNav.canvas = null; nwNav.ctx = null; nwNav.arrow = null; }
  if (nwNav.beacon) nwNav.beacon.visible = false;
  nwNav.hintTxt = '';
}
const _nvV = new THREE.Vector3();
function tickNightNav() {
  const on = nw.phase === 'monitor' || nw.phase === 'resolve';
  if (!on) { if (nwNav.wrap) nwNavDispose(); return; }
  if (!nwNav.wrap) { nwNavBuild(); nwBeaconBuild(); }
  const t = perfNow * 0.001;
  const [tx, tz] = nw.spot;
  const d = Math.hypot(robotState.x - tx, robotState.z - tz);
  // —— compass strip: N/NE/E… ticks slide with heading, yellow pointer at center, target bearing ◆ —— (north=-z, east=+x)
  const hdg = (Math.atan2(Math.cos(robotState.heading), Math.sin(robotState.heading)) * 180 / Math.PI + 360) % 360;
  const tb = (Math.atan2(tx - robotState.x, -(tz - robotState.z)) * 180 / Math.PI + 360) % 360;
  const ctx = nwNav.ctx, W = nwNav.canvas.width, H = nwNav.canvas.height;
  const pxPerDeg = W / 130; // window is about ±65°
  ctx.clearRect(0, 0, W, H);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let a2 = 0; a2 < 360; a2 += 15) { // minor ticks
    const rel = ((a2 - hdg + 540) % 360) - 180;
    if (Math.abs(rel) > 62 || a2 % 45 === 0) continue;
    ctx.fillStyle = 'rgba(142,240,168,.28)';
    ctx.fillRect(W / 2 + rel * pxPerDeg - 1, H - 11, 2, 7);
  }
  const DIRS = [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SW', 225], ['W', 270], ['NW', 315]];
  for (const [label, ang] of DIRS) {
    const rel = ((ang - hdg + 540) % 360) - 180;
    if (Math.abs(rel) > 62) continue;
    const x = W / 2 + rel * pxPerDeg;
    ctx.fillStyle = label.length === 1 ? 'rgba(142,240,168,.95)' : 'rgba(142,240,168,.6)';
    ctx.font = (label.length === 1 ? '700 19px' : '600 14px') + ' Menlo,Consolas,monospace';
    ctx.fillText(label, x, H * 0.42);
    ctx.fillRect(x - 1, H - 12, 2, 8);
  }
  const trel = ((tb - hdg + 540) % 360) - 180;
  if (Math.abs(trel) <= 60) { // target bearing marker (yellow ◆)
    const x = W / 2 + trel * pxPerDeg;
    ctx.fillStyle = '#ffd34d';
    ctx.font = '700 15px Menlo,monospace';
    ctx.fillText('◆', x, H - 12);
  }
  ctx.fillStyle = '#ffd34d'; // center pointer
  ctx.beginPath(); ctx.moveTo(W / 2, 3); ctx.lineTo(W / 2 - 6, 13); ctx.lineTo(W / 2 + 6, 13); ctx.closePath(); ctx.fill();
  // samHint live bearing (fixes the original static "N" text)
  const hint = 'Signal bearing:' + NW_OCT[Math.round(tb / 45) % 8] + ' · ' + Math.round(d) + 'm · get close and press E to hail';
  if (hint !== nwNav.hintTxt) { nwNav.hintTxt = hint; const el = $('samHint'); if (el) el.textContent = hint; }
  // —— target beacon: breathing animation, auto-hides when distance < 8m ——
  const bg = nwNav.beacon;
  bg.position.set(tx, groundH(tx, tz), tz);
  const breathe = 0.5 + Math.sin(t * 2.2) * 0.5;
  nwNav.pillarMat.opacity = 0.1 + breathe * 0.1;
  nwNav.ringMat.opacity = 0.22 + breathe * 0.3;
  nwNav.ring.scale.setScalar(1 + breathe * 0.3);
  bg.visible = d >= 8;
  // —— screen-edge arrow: when the target is off-screen, project 3D to the screen edge + live distance ——
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  _nvV.set(tx, groundH(tx, tz) + 2, tz).applyMatrix4(camera.matrixWorldInverse); // view space
  const vx = _nvV.x, vy = _nvV.y, vz = _nvV.z;
  const behind = vz > -0.1; // camera looks along -z
  let inView = false;
  if (!behind) {
    _nvV.applyMatrix4(camera.projectionMatrix); // perspective divide gives NDC
    inView = Math.abs(_nvV.x) < 0.93 && Math.abs(_nvV.y) < 0.88;
  }
  let arrowOn = false, ang = 0;
  if (!inView) {
    arrowOn = true;
    let dx = vx, dy = -vy; // screen space: +x right, +y down
    const len = Math.hypot(dx, dy);
    if (len < 0.001) { dx = 0; dy = 1; } else { dx /= len; dy /= len; }
    ang = Math.atan2(dy, dx);
    const iw = window.innerWidth, ih = window.innerHeight, cx = iw / 2, cy = ih / 2, m = 46;
    const k = Math.min((cx - m) / Math.max(0.001, Math.abs(dx)), (cy - m) / Math.max(0.001, Math.abs(dy)));
    const px = cx + dx * k, py = cy + dy * k;
    nwNav.arrow.style.display = 'block';
    nwNav.arrow.style.transform = `translate(${px.toFixed(0)}px, ${py.toFixed(0)}px) translate(-50%,-50%)`;
    nwNav.glyph.style.transform = `rotate(${(ang * 180 / Math.PI).toFixed(0)}deg)`;
    nwNav.distEl.textContent = Math.round(d) + 'm';
  } else {
    nwNav.arrow.style.display = 'none';
  }
  window.__nwNavDbg = { hdg: +hdg.toFixed(1), tb: +tb.toFixed(1), trel: +trel.toFixed(1), d: +d.toFixed(1), arrowOn, ang: +ang.toFixed(3), beaconOn: bg.visible };
}

/* ---------- v2.2 SAM night-shift mode: props and animals ---------- */
const samPack = new THREE.Group();
(function buildSamPack() { // rear SAM unit: rebuilt from the real sam.stp model (266 wide × 135 deep × 324 tall) —— L-shaped bracket + rounded-panel head + dark top visor
  const sBody = stdMat(0x16181c, { roughness: 0.55, metalness: 0.2 });
  const sGloss = stdMat(0x0c0e11, { roughness: 0.25, metalness: 0.55 });
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.36), sBody);
  foot.position.y = 0.05; samPack.add(foot);                                      // mounting foot
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.5, 0.26), sBody);
  spine.position.set(0.12, 0.3, 0); spine.castShadow = true; samPack.add(spine);  // L-bracket upright
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.72, 0.86), sBody);
  head.position.set(0, 0.72, 0); head.castShadow = true; samPack.add(head);       // head panel body
  const face = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.6), sGloss);
  face.position.set(-0.2, 0.68, 0); samPack.add(face);                            // recessed screen/lens window (faces the rear)
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.87), stdMat(YARBO_YELLOW, { roughness: 0.5 }));
  band.position.set(0, 0.99, 0); samPack.add(band);                               // yellow accent band
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.16, 0.9), sGloss);
  visor.position.set(-0.04, 1.1, 0); visor.castShadow = true; samPack.add(visor); // dark top visor (juts forward)
  const lensM = new THREE.MeshStandardMaterial({ emissiveIntensity: 1.2 });
  lensM.color = new THREE.Color(0x36c6ff).convertSRGBToLinear(); lensM.emissive = lensM.color.clone();
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 10), lensM);
  lens.rotation.z = Math.PI / 2; lens.position.set(-0.3, 1.1, 0); samPack.add(lens); // night-vision lens (faces the rear)
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 8),
    (function(){ const m = new THREE.MeshStandardMaterial({ emissiveIntensity: 0 }); m.color = new THREE.Color(0xff4030).convertSRGBToLinear(); m.emissive = m.color.clone(); return m; })());
  beacon.position.y = 1.24; samPack.add(beacon);
  samPack.userData.beacon = beacon.material;
  samPack.position.set(-1.15, 1.35, 0);
  samPack.visible = false;
  robot.add(samPack);
})();
/* trash can (can be knocked over) */
const trashcan = new THREE.Group();
(function buildTrash() {
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.38, 1.1, 10), stdMat(0x3f6d4e, { roughness: 0.7 }));
  body.position.y = 0.55; body.castShadow = true; trashcan.add(body);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.1, 10), stdMat(0x355942));
  lid.position.y = 1.12; trashcan.add(lid);
  trashcan.position.set(84, groundH(84, 30), 30);
  world.add(trashcan);
})();
/* raccoon */
const raccoon = new THREE.Group();
(function buildRaccoon() {
  const fur = stdMat(0x8a8a8e, { roughness: 0.95 });
  const dark = stdMat(0x3a3a40, { roughness: 0.95 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), fur);
  body.scale.set(1.4, 0.9, 0.9); body.position.y = 0.32; body.castShadow = true; raccoon.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), fur);
  head.position.set(0.4, 0.48, 0); raccoon.add(head);
  const mask = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.09, 0.3), dark);
  mask.position.set(0.5, 0.5, 0); raccoon.add(mask);
  for (const sz of [-0.08, 0.08]) { const ear = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.09, 5), dark); ear.position.set(0.35, 0.64, sz); raccoon.add(ear); }
  // ringed tail
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Mesh(new THREE.SphereGeometry(0.09 - i * 0.012, 7, 5), i % 2 ? dark : fur);
    seg.position.set(-0.42 - i * 0.13, 0.4 + i * 0.06, 0); raccoon.add(seg);
  }
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 5), stdMat(0xd9503f));
  core.position.set(0.52, 0.28, 0.12); raccoon.add(core); // the apple core it's holding
  raccoon.visible = false;
  world.add(raccoon);
})();
/* cats ×2 */
function makeCat(color) {
  const g = new THREE.Group();
  const fur = stdMat(color, { roughness: 0.95 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), fur);
  body.scale.set(1.5, 0.9, 0.8); body.position.y = 0.2; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), fur);
  head.position.set(0.25, 0.32, 0); g.add(head);
  for (const sz of [-0.05, 0.05]) { const ear = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.07, 4), fur); ear.position.set(0.24, 0.42, sz); g.add(ear); }
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.35, 5), fur);
  tail.position.set(-0.3, 0.32, 0); tail.rotation.z = 0.9; g.add(tail);
  g.visible = false;
  world.add(g);
  return g;
}
const cat1 = makeCat(0x2e2a28), cat2 = makeCat(0xc9863c);
/* delivery van + courier + parcel */
const van = new THREE.Group();
(function buildVan() {
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.0, 1.9), stdMat(0x8a5f3c, { roughness: 0.6 }));
  body.position.y = 1.35; body.castShadow = true; van.add(body);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.4, 1.85), stdMat(0x7a5233, { roughness: 0.5 }));
  cab.position.set(2.5, 1.05, 0); van.add(cab);
  const ws = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.7, 1.5), stdMat(0x9fc4d8, { roughness: 0.2 }));
  ws.position.set(3.1, 1.35, 0); van.add(ws);
  for (const [wx, wz] of [[-1.4, 1], [1.4, 1], [-1.4, -1], [1.4, -1], [2.6, 1], [2.6, -1]]) {
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 10), stdMat(0x23262a));
    wh.rotation.x = Math.PI / 2; wh.position.set(wx, 0.42, wz); van.add(wh);
  }
  van.visible = false;
  world.add(van);
})();
const courier = person({ shirt: 0x6a4a8c, pants: 0x3a3f46, skin: 0xc98a5e, hair: 0x2a2420 });
courier.visible = false; world.add(courier);
const parcel = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.5), stdMat(0xb08956, { roughness: 0.8 }));
parcel.castShadow = true; parcel.visible = false; world.add(parcel);

/* ---------- arm mesh loading ---------- */
// v3.3 retired: the single SO-101 mesh was replaced by the procedural 5-DOF "Arm5000" articulated arm (see buildModuleMesh('arm') + ARM5000_SPEC.md),
// no longer fetching/replacing the arm mount group (doing so would wipe the joint hierarchy). armMeshReal is always false.
let armMeshReal = false;
(async function loadArmMesh() {
  return; // retired; kept as an empty shell to avoid touching too many references
  try {
    const r = await fetch('yarbo_arm_mesh.json');
    if (!r.ok) return;
    const d = await r.json();
    const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    const q = new Int16Array(b64(d.verts).buffer);
    const pos = new Float32Array(d.nv * 3);
    for (let i = 0; i < d.nv * 3; i++) {
      const axis = i % 3;
      pos[i] = ((q[i] + 32768) / 65535) * d.size[axis] + d.min[axis];
    }
    const col = new Uint8Array(b64(d.cols).buffer);
    const idx = new Uint32Array(b64(d.idx).buffer);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.08 });
    function realArm(scale) {
      const g = new THREE.Group();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.scale.setScalar(scale);
      g.add(mesh);
      // wrist lens light (keeps the breathing-light design language, mounted at the arm tip)
      const lensM = new THREE.MeshStandardMaterial({ emissiveIntensity: 1.6 });
      lensM.color = new THREE.Color(0x36c6ff).convertSRGBToLinear();
      lensM.emissive = lensM.color.clone();
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), lensM);
      lens.position.set(1.32 * scale, 0.5 * scale, 0);
      g.add(lens);
      g.userData.lens = lensM;
      return g;
    }
    // replace the robot-mounted version
    const mount = moduleMeshes.arm;
    mount.children.slice().forEach(c => mount.remove(c));
    const r1 = realArm(1.1);
    r1.position.set(-0.55, 0.28, 0);
    r1.rotation.z = -0.38; // sits on the head, leaning forward to reach the ground
    mount.add(r1);
    mount.userData.lens = r1.userData.lens;
    // replace the rack version
    const rack = rackModules.arm;
    if (rack) {
      rack.children.slice().forEach(c => rack.remove(c));
      const r2 = realArm(0.9);
      r2.position.set(-0.55, -0.15, 0);
      rack.add(r2);
    }
    armMeshReal = true;
    console.log('A1 real mesh loaded:', d.nf, 'faces');
  } catch (e) { /* file:// or offline: keep the procedurally-generated fallback */ }
})();

/* ---------- v2.1 A1 Handy: yard item system (clutter/dandelions/dry patches) ---------- */
const yardItems = []; // {mesh, labelSpr, type, label, conf, x, z, big, done}
function makeLabelSprite(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(10,16,24,0.82)';
  ctx.strokeStyle = 'rgba(54,198,255,0.9)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(4, 4, 248, 56, 10); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#8ee3ff';
  ctx.font = '700 26px "Avenir Next Condensed","PingFang SC",sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 34);
  const tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(5.2, 1.3, 1);
  s.visible = false;
  return s;
}
function addYardItem(type, x, z, big = false) {
  const g = new THREE.Group();
  const h = groundH(x, z);
  let label;
  if (type === 'branch') {
    label = big ? 'Big branch 91%' : 'Branch 87%';
    const len = big ? 3.2 : 1.4;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(big ? 0.13 : 0.07, big ? 0.16 : 0.09, len, 6), stdMat(0x6e5138));
    m.rotation.z = Math.PI / 2 + rand(-0.3, 0.3); m.position.y = 0.12; m.castShadow = true; g.add(m);
    if (big) { const m2 = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.4, 5), stdMat(0x6e5138)); m2.rotation.set(0.3, 0, 1.9); m2.position.set(0.6, 0.18, 0.3); g.add(m2); }
  } else if (type === 'poop') {
    label = 'Dog mess 98%';
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), stdMat(0x5d4a30));
    m.scale.y = 0.55; m.position.y = 0.08; g.add(m);
  } else if (type === 'toy') {
    label = 'Unknown toy 62%';
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.3, 0.6), stdMat(0x51b06a, { roughness: 0.6 }));
    body.position.y = 0.2; body.castShadow = true; g.add(body);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.24), stdMat(0x51b06a, { roughness: 0.6 }));
    head.position.set(0, 0.42, 0.32); g.add(head);
    for (const sx of [-0.1, 0.02, 0.14]) { const spike = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 4), stdMat(0x3a8050)); spike.position.set(sx, 0.4, -0.05); g.add(spike); }
  } else if (type === 'ball') {
    label = 'Baseball 88%';
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), stdMat(0xf2efe4));
    m.position.y = 0.13; g.add(m);
  } else if (type === 'weed') {
    label = 'Dandelion 95%';
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.4, 5), stdMat(0x4e8c31));
    stem.position.y = 0.2; g.add(stem);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), stdMat(0xf2e14c, { roughness: 0.6 }));
    head.position.y = 0.45; g.add(head);
  }
  const spr = makeLabelSprite(label);
  spr.position.set(0, 1.5, 0);
  g.add(spr);
  g.position.set(x, h, z);
  world.add(g);
  const it = { mesh: g, labelSpr: spr, type, x, z, big, done: false };
  yardItems.push(it);
  return it;
}
/* initial layout: clutter + dandelions on Henderson's lawn; dry patches painted on the turf canvas */
const DRY_PATCHES = [];
function setupYardItems() {
  // clutter (clearing-patrol targets)
  addYardItem('branch', 24, 20); addYardItem('branch', 76, 52, true);
  addYardItem('poop', 36, 54); addYardItem('poop', 92, 38);
  addYardItem('toy', 20, 56);   // dinosaur! special story beat
  addYardItem('ball', 96, 20);
  // dandelions (weed-pull combo)
  const spots = [[18,44],[26,32],[34,44],[44,26],[70,20],[78,34],[92,28],[96,48],[72,56],[46,56],[30,52],[88,52]];
  for (const [x, z] of spots) if (zoneMow.maskFn(x, z)) addYardItem('weed', x, z);
  // dry patches (watering targets): yellow spots on the canvas
  const dry = [[20,28],[28,44],[42,52],[54,24],[74,44],[90,44],[98,56],[68,54]];
  for (const [x, z] of dry) {
    if (!zoneMow.maskFn(x, z)) continue;
    DRY_PATCHES.push({ x, z, done: false });
    const [px, pz] = zoneMow.toPx(x, z);
    const ctx = zoneMow.ctx, pr = 2.2 / zoneMow.w * zoneMow.res;
    ctx.save(); ctx.globalAlpha = 0.85; ctx.fillStyle = '#b9a14e';
    ctx.beginPath(); ctx.ellipse(px, pz, pr, pr * 0.8, rand(0, 3), 0, TAU); ctx.fill(); ctx.restore();
  }
  zoneMow.tex.needsUpdate = true;
}
setupYardItems();
const cargo = { n: 0, cap: 6, dragging: null };
let weedCombo = 0, weedComboT = 0, waterCount = 0, missGrab = false;

/* ---------- v2.0 events (real community events, lightweight and non-disruptive) ---------- */
const evState = { cd: {}, idleT: 0, pendingE3: false };
function evSeen(id) { return save.events.includes(id); }
function evMark(id) { if (!evSeen(id)) { save.events.push(id); persist(); } }
function srcCard(txt) { setTimeout(() => toast(`💬 ${txt} — adapted from a real community story`, 4200), 4400); }

/* deer herd */
const deerGroup = new THREE.Group();
(function buildDeer() {
  for (let i = 0; i < 3; i++) {
    const d = new THREE.Group();
    const fur = stdMat(0x8a6a4a, { roughness: 0.9 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 1.1, 8), fur);
    body.rotation.z = Math.PI / 2; body.position.y = 1.0; body.castShadow = true; d.add(body);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.7, 6), fur);
    neck.position.set(0.62, 1.5, 0); neck.rotation.z = -0.5; d.add(neck);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.2), fur);
    head.position.set(0.85, 1.8, 0); d.add(head);
    for (const [lx, lz] of [[0.4, 0.18], [0.4, -0.18], [-0.4, 0.18], [-0.4, -0.18]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 1.0, 6), fur);
      leg.position.set(lx, 0.5, lz); d.add(leg);
    }
    if (i === 0) for (const sz of [-0.08, 0.08]) {
      const antler = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.5, 5), stdMat(0x6b5334));
      antler.position.set(0.82, 2.15, sz); antler.rotation.x = sz * 4; d.add(antler);
    }
    d.position.set(i * 2.2 - 2, 0, i * 1.4 - 1);
    d.scale.setScalar(i === 2 ? 0.7 : 1);
    deerGroup.add(d);
  }
  deerGroup.visible = false;
  world.add(deerGroup);
})();
let deerT = -1;
/* delivery event timeline */
const dlv = { st: 'idle', t: 0 };
function tickDelivery(dt) {
  if (dlv.st === 'idle') {
    if (!evSeen('delivery1') && save.stats.missions >= 1 && !mission && phase === 'roam' && seasonName !== 'winter' && (!window.TIME || (TIME.hour >= 10 && TIME.hour < 17)) && Math.random() < 0.002) {
      dlv.st = 'arrive'; dlv.t = 0;
      van.visible = true;
      van.position.set(-330, 0, -4);
      van.rotation.y = 0;
      toast('🚚 A delivery truck pulls into Maple Hollow Lane…');
    }
    return;
  }
  dlv.t += dt;
  if (dlv.st === 'arrive') {
    van.position.x += dt * 14;
    if (van.position.x >= 66) {
      dlv.st = 'walk'; dlv.t = 0;
      courier.visible = true;
      courier.position.set(58, 0, 2);
      parcel.visible = true;
      if (typeof appearPop === 'function') { appearPop(courier); appearPop(parcel); } // gets out of the van; appears via pop-in, not out of thin air
    }
  } else if (dlv.st === 'walk') {
    const p = Math.min(1, dlv.t / 4);
    courier.position.set(lerp(58, 58, p), 0, lerp(2, 37, p));
    courier.rotation.y = -Math.PI / 2;
    parcel.position.set(courier.position.x + 0.3, 1.1, courier.position.z + 0.3);
    if (p >= 1) {
      dlv.st = 'drop'; dlv.t = 0;
      parcel.position.set(59, 0.2, 38);
      speak('Visitor detected');
      toast('📸 SAM: "Visitor detected · front door" — photo saved · 📦 package delivered', 5200);
      unlock('delivery');
      evMark('delivery1');
    }
  } else if (dlv.st === 'drop') {
    // the courier notices the robot watching and waves
    const d = Math.hypot(robotState.x - courier.position.x, robotState.z - courier.position.z);
    const arm = courier.userData.parts.waveArm;
    if (arm) arm.rotation.z = d < 14 ? Math.PI * 0.8 + Math.sin(perfNow * 0.007) * 0.3 : 0.08;
    if (dlv.t > 3.5) { dlv.st = 'leave'; dlv.t = 0; courier.rotation.y = Math.PI / 2; }
  } else if (dlv.st === 'leave') {
    const p = Math.min(1, dlv.t / 3.5);
    courier.position.z = lerp(36, 2, p);
    if (p >= 1) {
      courier.visible = false;
      van.position.x += dt * 16;
      if (van.position.x > 176) { van.visible = false; dlv.st = 'done'; }
    }
  }
}
let gusQuipCd = 0;
function tickEvents(dt, t) {
  tickDelivery(dt);
  tickCrew(dt);
  // Gus shouts across the yard (chatterbox passive skill)
  gusQuipCd -= dt;
  if (gusQuipCd <= 0 && !uiLock && nw.phase === 'off') {
    const gp = gusAnchor();
    if (Math.hypot(robotState.x - gp[0], robotState.z - gp[1]) < 15) {
      gusQuipCd = 35;
      toast('🧓 GUS:' + GUS_QUIPS[(Math.random() * GUS_QUIPS.length) | 0]);
    }
  }
  // E1 deer herd watches (summer mowing 25%-75%)
  if (!evSeen('deer') && mission && mission.id === 'mow' && phase === 'work') {
    const p = mission.zone.pct();
    const hr = window.TIME ? TIME.hour : 7;
    const wild = (hr >= 5 && hr < 9) || (hr >= 17 && hr < 21);   // wildlife is active at dawn and dusk
    if (p > 0.25 && p < 0.8 && deerT < 0 && (wild || p > 0.6 || Math.random() < 0.004)) {
      deerT = 0;
      deerGroup.position.set(robotState.x + 16, 0, clamp(robotState.z + 10, 20, 105));
      deerGroup.position.y = groundH(deerGroup.position.x, deerGroup.position.z);
      deerGroup.visible = true;
      window.JUICE && JUICE.dex && JUICE.dex('animal', 'deer'); // v3.2 dex
      toast('🦌 A herd of deer stops to watch ' + ROBOT_NAME + ' at work…');
    }
  }
  if (deerT >= 0) {
    deerT += dt;
    deerGroup.children.forEach((d, i) => { d.position.y = Math.abs(Math.sin(t * 2 + i)) * 0.02; });
    if (deerT > 8 && deerT < 14) deerGroup.position.x += dt * 3.5; // ambles off unhurried
    if (deerT >= 14) {
      deerGroup.visible = false; deerT = -999;
      evMark('deer'); unlock('deer');
      srcCard('"The deer watched the show for two minutes, then ambled off"');
    }
  }
  // E3 snow-mound detective (winter mission >50%)
  if (!evSeen('e3') && mission && mission.id === 'snow' && phase === 'work' && mission.zone.pct() > 0.5 && !evState.pendingE3) {
    evState.pendingE3 = true;
    pauseT = 2.5;
    speak('Auger anomaly');
    toast('❄ A row of eerily symmetric little snow mounds appears on the driveway… and the auger sounds off. Get close and press E to inspect', 6000);
  }
  // E18 anti-freeze routine (winter idle)
  if ((seasonName === 'winter') && Math.abs(robotState.speed) < 0.3 && !uiLock && phase !== 'intro') {
    evState.idleT += dt;
    if (evState.idleT > 18 && (evState.cd.e18 || 0) < t) {
      evState.cd.e18 = t + 90;
      const m = moduleMeshes[robotState.module];
      const s0 = m.scale.x;
      let wig = 0;
      const iv = setInterval(() => {
        wig += 0.14;
        m.rotation.z = Math.sin(wig * 9) * 0.12;
        if (wig > 1.4) { clearInterval(iv); m.rotation.z = 0; }
      }, 33);
      toast('🧊 Anti-freeze mode:' + ROBOT_NAME + ' cycled the chute and auger to keep them from freezing (real feature: once every 30 min at ≤0°C)');
      if (!evSeen('e18')) { evMark('e18'); }
    }
  } else evState.idleT = 0;
  // snow mission deadline countdown
  if (snowDeadline.active && mission && mission.id === 'snow') {
    snowDeadline.left -= dt;
    const mm = Math.max(0, Math.floor(snowDeadline.left / 60)), ss = Math.max(0, Math.floor(snowDeadline.left % 60));
    $('dlVal').textContent = mm + ':' + String(ss).padStart(2, '0');
    if (snowDeadline.left <= 60 && !snowDeadline.warn60) { snowDeadline.warn60 = true; toast('⏰ One minute to the deadline! Officer Pat is already at the corner checking his watch'); }
    if (snowDeadline.left <= 0 && !snowDeadline.missed) {
      snowDeadline.missed = true;
      save.stats.fines = (save.stats.fines || 0) + 124; persist();
      toast('📋 Past the ordinance deadline: $124 fine (the real amount) — finish clearing and Pat might cut you some slack', 5600);
    }
  }
  // A1 scan field of view: show/hide labels (cone approximation: distance + facing)
  if (robotState.module === 'arm') {
    const hx = Math.cos(robotState.heading), hz = -Math.sin(robotState.heading);
    for (const it of yardItems) {
      if (it.done) { it.labelSpr.visible = false; continue; }
      const dx = it.x - robotState.x, dz = it.z - robotState.z;
      const d = Math.hypot(dx, dz);
      const facing = d > 0.1 ? (dx * hx + dz * hz) / d : 1;
      const vis = d < 11 && facing > 0.35;
      it.labelSpr.visible = vis;
      if (vis) it.labelSpr.position.y = 1.5 + Math.sin(t * 3 + it.x) * 0.12;
    }
    const lens = moduleMeshes.arm.userData.lens;
    if (lens) lens.emissiveIntensity = 1.2 + Math.sin(t * 2.5) * 0.7;
  } else {
    for (const it of yardItems) it.labelSpr.visible = false;
  }
  // dragging the big branch
  if (cargo.dragging) {
    const m = cargo.dragging.mesh;
    const tx = robotState.x - Math.cos(robotState.heading) * 2.6;
    const tz = robotState.z + Math.sin(robotState.heading) * 2.6;
    m.position.x += (tx - m.position.x) * 0.15;
    m.position.z += (tz - m.position.z) * 0.15;
    m.position.y = groundH(m.position.x, m.position.z) + 0.15;
    m.rotation.y = robotState.heading;
  }
  // weed-pull combo timeout (8s)
  if (weedCombo > 0 && perfNow - weedComboT > 8000) weedCombo = 0;
  // E15 good neighbor (after the winter mission, near the neighbor's doorway across the street)
  if (!evSeen('e15') && save.stats.missions >= 3 && robotState.module === 'snow' && Math.hypot(robotState.x + 60, robotState.z + 8) < 5) {
    evMark('e15'); unlock('goodNbr');
    toast('🏠 Cleared the neighbor\'s doorway across the street too, while you were at it. "Everyone was very appreciative."', 4600);
    srcCard('"Looks like it ran away from home — really it went to help a neighbor"');
  }
}
/* E3's E-key handling is hooked into handleInteract */
/* ---------- v2.0 photo mode ---------- */
let photoMode = false;
function togglePhoto() {
  if (phase === 'intro' || dlgQueue) return;
  photoMode = !photoMode;
  uiLock = photoMode;
  $('hud').style.visibility = photoMode ? 'hidden' : 'visible';
  $('photoOv').classList.toggle('hidden', !photoMode);
  if (photoMode) toast('');
}
function takeSnap() {
  renderer.render(scene, camera);
  const src = renderer.domElement;
  const c = document.createElement('canvas');
  c.width = 1600; c.height = 900;
  const ctx = c.getContext('2d');
  ctx.drawImage(src, 0, 0, src.width, src.height, 0, 0, 1600, 900);
  // watermark bar
  ctx.fillStyle = 'rgba(13,17,10,0.72)';
  ctx.fillRect(0, 900 - 64, 1600, 64);
  ctx.fillStyle = '#FFD34D';
  ctx.font = '700 26px "Avenir Next Condensed","Arial Narrow",sans-serif';
  ctx.fillText(ROBOT_NAME + "'S BIG YARD", 28, 900 - 25);
  ctx.fillStyle = '#F4F1E4';
  ctx.font = '600 20px "Avenir Next Condensed","Arial Narrow",sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('YOUR BIG YARD. YOUR FREE TIME. · YARBO', 1600 - 28, 900 - 25);
  ctx.textAlign = 'left';
  const url = c.toDataURL('image/png');
  $('snapImg').src = url;
  $('snapSave').href = url;
  $('snapResult').classList.remove('hidden');
  save.stats.photos++; persist();
  unlock('shutter');
}
$('photoBtn').addEventListener('click', togglePhoto);
$('photoExit').addEventListener('click', togglePhoto);
$('snapBtn').addEventListener('click', takeSnap);
$('snapClose').addEventListener('click', () => $('snapResult').classList.add('hidden'));

/* ---------- UI wiring ---------- */
/* v2.0 intro wiring: name pool + quote */
(function initIntroExtras() {
  const pool = [...NAME_POOL].sort(() => Math.random() - 0.5).slice(0, 6);
  $('namePool').innerHTML = pool.map(n => `<span class="kbd" style="cursor:pointer;padding:4px 9px" data-n="${n}">${n}</span>`).join('');
  $('namePool').addEventListener('click', e => {
    const n = e.target.dataset.n;
    if (n) { $('nameInput').value = n; }
  });
  $('nameInput').value = ROBOT_NAME;
  if (save.name && save.stats.runs > 1) {
    $('welcomeBack').classList.remove('hidden');
    $('welcomeBack').textContent = `Welcome back, ${save.name}'s owner — visit #${save.stats.runs} · achievements ${save.ach.length}/${ACH_DEFS.length}`;
  }
  $('nameInput').addEventListener('keydown', e => e.stopPropagation());
  const QUOTES = [
    ['"That is why we have robots — so the robots can do the things that we don\'t want to do."', '— real owner review'],
    ['"Lying in bed while the driveway gets cleared is just so hard to beat."', '— one-year long-term owner'],
    ['"It not only worked, it absolutely blew me away — pun intended."', '— snow-clearing test'],
    ['"He\'s not going to complain. He\'s going to shovel."', '— owner review'],
    ['"A freaking robot mows my lawn. How cool is that?"', '— viral review, 1M+ views'],
    ['"Best part? Standing there with your coffee, waving at the neighbor who\'s still out shoveling."', '— community owner']
  ];
  const q = QUOTES[(Math.random() * QUOTES.length) | 0];
  $('introQuote').textContent = q[0] + '  ' + q[1];
})();
$('tsBtn').addEventListener('click', () => {
  TIME_SCALE = TIME_SCALE === 8 ? 1 : 8;
  $('tsBtn').textContent = TIME_SCALE === 8 ? '⏱ 8×' : '🐢 1×';
  toast(TIME_SCALE === 8 ? 'Time speed 8×: real specs, time sped up' : 'Idle mode 1×: true speed 0.3–0.65 m/s — grab a coffee and watch');
});
function launchGame(freeEntry) {
  const nv = $('nameInput').value.trim().toUpperCase().slice(0, 10);
  if (nv) ROBOT_NAME = nv;
  save.name = ROBOT_NAME; persist();
  $('verTag').textContent = ROBOT_NAME + ' · ' + GAME_VERSION;
  if (robot.userData.setPlateName) robot.userData.setPlateName(ROBOT_NAME);
  initAudio();
  $('intro').style.transition = 'opacity .8s';
  $('intro').style.opacity = 0;
  setTimeout(() => $('intro').remove(), 850);
  $('hud').classList.remove('hidden');
  flyTo({ target: new THREE.Vector3(robotState.x, 1.2, robotState.z), yaw: 2.4, pitch: 0.42, dist: 26 }, REDUCED ? 0.4 : (freeEntry ? 2.0 : 3.2), () => {
    beginGame();
    speak('Ready to work');
    if (freeEntry) {
      setMissionCard('Free Play', 'Pick a mode to start', 'Switch anytime via <b>☰ Modes</b> (top-right). For the three neighbors\' stories, find the people marked with a <b style="color:var(--acc)">!</b> overhead.', false);
      openModeSel();
    }
  });
}
$('startBtn').addEventListener('click', () => launchGame(false));
$('freeBtn').addEventListener('click', () => launchGame(true));
$('earthBtn').addEventListener('click', toggleEarth);
$('map2d').addEventListener('click', () => { cam.tPitch = 1.5; cam.tDist = 380; $('map2d').style.background = 'var(--acc)'; $('map2d').style.color = '#171204'; $('map3d').style.background = ''; $('map3d').style.color = ''; });
$('map3d').addEventListener('click', () => { cam.tPitch = 0.9; cam.tDist = 320; $('map3d').style.background = 'var(--acc)'; $('map3d').style.color = '#171204'; $('map2d').style.background = ''; $('map2d').style.color = ''; });
$('mapStart').addEventListener('click', () => {
  toggleEarth();
  if (mission && phase === 'work') { if (!autoMode && autoUnlocked) toggleAuto(); toast('▶ Mission resumed · ' + ROBOT_NAME + ' in position'); }
  else toast('▶ No active mission — find a neighbor with a ! over their head');
});
setInterval(() => {
  if (!earthMode) return;
  const z = mission ? mission.zone : zoneMow;
  const total = Math.round(z.total * 4), done = Math.round(z.done * 4);
  $('mapArea').textContent = total.toLocaleString() + ' m²';
  $('mapMowed').textContent = done.toLocaleString() + ' m²';
  $('mapPct').textContent = Math.round(z.pct() * 100) + '%';
}, 600);
$('autoBtn').addEventListener('click', toggleAuto);
$('sndBtn').addEventListener('click', () => {
  sndOn = !sndOn;
  if (sndOn) initAudio();
  $('sndBtn').textContent = sndOn ? '♪ Sound' : '✕ Mute';
});
/* ---------- "Sync physical arm" toggle: game motion → desktop physical SO-101 (via arm_bridge_client.js) ---------- */
function armSyncRender(s) {
  const el = $('armSyncBtn'); if (!el || !s) return;
  if (!s.enabled)      { el.textContent = '🦾 Arm Sync · Off';   el.style.borderColor = ''; el.style.color = ''; el.style.opacity = .7; }
  else if (!s.online)  { el.textContent = '🦾 Arm · Offline';   el.style.borderColor = 'var(--bad)'; el.style.color = 'var(--bad)'; el.style.opacity = 1; }
  else if (s.live)     { el.textContent = '🦾 Arm · LIVE'; el.style.borderColor = 'var(--bad)'; el.style.color = 'var(--bad)'; el.style.opacity = 1; }
  else                 { el.textContent = '🦾 Arm · Dry-run';     el.style.borderColor = 'var(--acc)'; el.style.color = 'var(--acc-hi)'; el.style.opacity = 1; }
}
if (window.ArmBridge) {
  ArmBridge.onchange = armSyncRender;
  armSyncRender(ArmBridge.status());          // restore the toggle state remembered in localStorage
  $('armSyncBtn').addEventListener('click', () => {
    const on = !ArmBridge.status().enabled;
    ArmBridge.setEnabled(on);
    armSyncRender(ArmBridge.status());
    toast(on ? '🦾 Arm Sync on — when the bridge is online, grabs/dandelion-pulls drive the physical arm (clear the area before LIVE)'
             : '🦾 Physical arm sync off — no longer forwarding any motion to the bridge');
  });
} else {
  $('armSyncBtn').style.display = 'none';     // hide when the client isn't compiled into the build (the game still plays normally)
}
addEventListener('pointerdown', () => initAudio(), { once: true });

const GAME_VERSION = "v3.3.1";
window.__ver = GAME_VERSION;
document.getElementById('verTag').textContent = ROBOT_NAME + ' · ' + GAME_VERSION;
/* ---------- main loop ---------- */
let lastT = performance.now();
function frame(dt, now, render = true) {
  perfNow = now;
  const t = now * 0.001;
  if (interactQueued) { interactQueued = false; if (phase !== 'intro') handleInteract(); }
  tickSeason(dt);
  tickRobot(dt);
  tickGrab(dt); // v2.5 arm grab state machine
  /* integration hooks (global contract): time/life modules are called behind guards, dt=real seconds; frame is the only tick channel, no duplicate calls */
  window.tickTime && tickTime(dt);
  window.tickLife && tickLife(dt);
  window.tickJuice && tickJuice(dt);
  tickAmbient(dt, t);
  tickEvents(dt, t);
  { const bv = Math.round(bat.v);
    const el = $('batVal');
    if (el.textContent !== bv + '%') { el.textContent = bv + '%'; el.style.color = bv <= 20 ? 'var(--bad)' : bv <= 45 ? 'var(--acc-hi)' : ''; } }
  tickWeather(dt);
  tickBurst(dt);
  tickDialogue(dt);
  tickCamera(dt);
  tickNightNav(); // v2.5 night-watch guidance (needs the final camera position, so after tickCamera and before render)
  if (render) renderer.render(scene, camera);
}
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  frame(dt, now);
}
requestAnimationFrame(loop);
/* headless test helper: advance the simulation without RAF */
let __simT = 0;
window.__step = function (ms, stepMs = 33) {
  if (!__simT) __simT = performance.now();
  const n = Math.max(1, Math.round(ms / stepMs));
  for (let i = 0; i < n; i++) { __simT += stepMs; frame(stepMs / 1000, __simT, i === n - 1); }
  lastT = performance.now();
  return { phase, dist: Math.round(cam.dist), pct: mission ? +(mission.zone.pct() * 100).toFixed(1) : null };
};

/* intro camera boot position */
camTarget.set(-80, 0, 10);
cam.yaw = 0.6; cam.tYaw = 0.6; cam.pitch = 0.5; cam.tPitch = 0.5; cam.dist = 380; cam.tDist = 380;
