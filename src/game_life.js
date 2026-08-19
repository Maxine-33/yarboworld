'use strict';
/* =========================================================
   game_life.js — Agent C · NPC daily schedules + dynamic dialogue generation (v3.0)
   - New file only; does not modify any existing file. Load order: head → three → game_a(_v3) → game_b → game_time → game_life
   - Public contract: window.tickLife(dt), window.genDialogue(npcKey)
   - Fault tolerance: when window.WORLD / window.TIME are missing, fall back to v2 automatically (built-in slow fake clock, for testing only)
   - See INTEGRATION_C.md for integration notes (including how to yield to game_b tickAmbient's old Gus animation block)
   ========================================================= */
(function () {
  if (window.__lifeLoaded) return; window.__lifeLoaded = true;

  const LIFE = window.LIFE = {
    ok: false, err: null, inited: false,
    npcs: {},                                   // per-NPC runtime state (readable for testing/debugging)
    opt: { detailR: 150, farTick: 0.5, walkSpeed: 1.2, socialR: 4.2, busEnabled: true, firefliesEnabled: true },
    time: { day: 1, minutes: 8 * 60, scale: 10 }, // fallback fake clock: 1 real second = scale game minutes (only when TIME is absent)
    social: { count: 0, pairCd: {} },
    spawn: {},                                  // spawn-point snapshot (captured at parse time, to avoid the old ambient rewrite)
    world3: false
  };

  /* ================= Small helpers (zero per-frame allocation) ================= */
  const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
  const lerpAngle = (a, b, k) => a + wrapA(b - a) * (k > 1 ? 1 : k);
  const chLen = s => { let n = 0; for (const _ of s) n++; return n; };
  const hyp = Math.hypot;
  function segHitRect(x1, z1, x2, z2, r) {
    if (Math.max(x1, x2) < r.x0 || Math.min(x1, x2) > r.x1 || Math.max(z1, z2) < r.z0 || Math.min(z1, z2) > r.z1) return false;
    const n = Math.ceil(hyp(x2 - x1, z2 - z1) / 1.5) + 1;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = x1 + (x2 - x1) * t, z = z1 + (z2 - z1) * t;
      if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return true;
    }
    return false;
  }
  /* When a straight path hits a house rectangle, route around the corner (1-2 waypoints) */
  function routeTo(fx, fz, tx, tz, hr) {
    const pts = [];
    if (hr && segHitRect(fx, fz, tx, tz, hr)) {
      const cs = [[hr.x0 - 0.4, hr.z0 - 0.4], [hr.x1 + 0.4, hr.z0 - 0.4], [hr.x1 + 0.4, hr.z1 + 0.4], [hr.x0 - 0.4, hr.z1 + 0.4]];
      let best = null, bl = 1e9;
      for (const c of cs) {
        if (!segHitRect(fx, fz, c[0], c[1], hr) && !segHitRect(c[0], c[1], tx, tz, hr)) {
          const L = hyp(c[0] - fx, c[1] - fz) + hyp(tx - c[0], tz - c[1]);
          if (L < bl) { bl = L; best = c; }
        }
      }
      if (best) pts.push([best[0], best[1]]);
      else {
        for (let i = 0; i < 4; i++) {
          const a = cs[i], b = cs[(i + 1) % 4];
          if (!segHitRect(fx, fz, a[0], a[1], hr) && !segHitRect(a[0], a[1], b[0], b[1], hr) && !segHitRect(b[0], b[1], tx, tz, hr)) { pts.push([a[0], a[1]], [b[0], b[1]]); break; }
        }
      }
    }
    pts.push([tx, tz]);
    return pts;
  }
  const pick = arr => arr[(Math.random() * arr.length) | 0];

  /* ================= Time (TIME contract + fallback) ================= */
  function T() {
    const t = window.TIME;
    if (t && typeof t.minutes === 'number') return t;
    return LIFE.time; // fake clock
  }
  function hourNow() { const t = T(); return (t.minutes % 1440) / 60; }
  function dayNow() { return T().day || 1; }
  function worldScale() { const t = T(); return t.worldScale || (t === LIFE.time ? LIFE.time.scale : 1); }
  function curSeason() {
    const t = window.TIME;
    if (t && t.season) return t.season === 'sunrise' ? 'winter' : t.season;
    const s = (typeof seasonName !== 'undefined') ? seasonName : 'summer';
    return s === 'sunrise' ? 'winter' : s;
  }
  function inWin(h, f, t) { return f < t ? (h >= f && h < t) : (h >= f || h < t); }
  /* Scale NPC walk speed up moderately with the world clock (so they aren't perpetually in transit at high time-scales) */
  function speedBoost(cap) { const b = worldScale(); return Math.min(cap || 4, Math.max(1, b)); }

  /* ================= Waypoints (WORLD contract + v2 fallback) ================= */
  let WP = null, HR = null; // HR[k] = house avoidance rectangle {x0,x1,z0,z1}
  function lotWp(lot, key, fb) { return (lot && lot[key]) ? [lot[key][0], lot[key][1]] : fb; }
  function buildWaypoints() {
    const W = window.WORLD;
    if (W && W.lots) {
      LIFE.world3 = true;
      const L = W.lots;
      const houseHR = h => h ? { x0: h.x - h.w / 2 - 1.6, x1: h.x + h.w / 2 + 1.6, z0: h.z - h.d / 2 - 1.6, z1: h.z + h.d / 2 + 1.6 } : null;
      HR = {
        henderson: houseHR(L.henderson && L.henderson.house), dave: houseHR(L.dave && L.dave.house),
        margaret: houseHR(L.margaret && L.margaret.house), gus: houseHR(L.gus && L.gus.house),
        priya: houseHR(L.priya && L.priya.house), pat: null
      };
      const marDrive = (W.marDrive && W.marDrive.pts) ? W.marDrive.pts.slice().reverse() : [[-124, -92], [-116, -78], [-96, -58], [-76, -38], [-70, -12]];
      WP = {
        henderson: {
          home: [52, 26], porch: lotWp(L.henderson, 'porch', [58, 37]), door: lotWp(L.henderson, 'door', [58, 38.5]),
          mailbox: lotWp(L.henderson, 'mailbox', [58, 7]), flower: [40, 38], soccer: [27, 27], garage: [78, 31],
          jog: [[8, 20], [100, 22], [112, 80], [60, 90], [10, 80]],
          yardwalk: [[30, 60], [80, 64], [90, 86], [40, 78]]
        },
        dave: {
          home: [-88, 24], porch: lotWp(L.dave, 'porch', [-94, 45.5]), door: lotWp(L.dave, 'door', [-94, 46.5]),
          mailbox: lotWp(L.dave, 'mailbox', [-84, 7]), antenna: [-103, 50], rake: [-120, 40], pumpkin: [-87, 43],
          walk: [[-150, 30], [-45, 35], [-55, 100], [-150, 95]]
        },
        margaret: {
          home: [-114, -90], porch: lotWp(L.margaret, 'porch', [-114, -92]), door: lotWp(L.margaret, 'door', [-115, -93]),
          mailbox: lotWp(L.margaret, 'mailbox', [-70, -7]), flower: [-110, -86],
          driveOut: marDrive, stroll: [[-122, -78], [-104, -72], [-98, -88], [-108, -82]]
        },
        gus: {
          home: [-296, -64], porch: lotWp(L.gus, 'porch', [-298, -54]), door: lotWp(L.gus, 'door', [-300, -54]),
          mailbox: lotWp(L.gus, 'mailbox', [-236, -52]), shed: [-255, -40], fence: [-236, -70],
          blower: [-294, -48], rakeSpot: [-280, -70], park: [-262, -100],
          rows: { z: [-70, -82, -94, -106], x0: -336, x1: -244 }
        },
        priya: {
          home: [54, -44], porch: lotWp(L.priya, 'porch', [58, -49]), door: lotWp(L.priya, 'door', [57, -49.4]),
          mailbox: lotWp(L.priya, 'mailbox', [62, -7]), pace: [[50, -46], [64, -46]],
          crew: [[20, -24], [96, -24], [96, -46], [20, -46]], stroll: [[30, -30], [80, -28], [90, -60]]
        },
        pat: {
          home: [150, -6], corner: [150, -6], roadEnd: [176, 0],
          roadWalk: [[160, 2.8], [-330, 2.8]],
          inspect: [[58, 4], [62, -4], [-70, -4], [-84, 4], [-230, -4]]
        },
        busStop: [64.5, -2.5], busX0: -338, busX1: 176, busZ: -2.5,
        fireflies: [258, -176]
      };
    } else {
      LIFE.world3 = false;
      HR = { // v2 houses (center / half-width, half-depth, incl. 1.6m margin)
        henderson: { x0: 34 - 10.1, x1: 34 + 10.1, z0: 46 - 8.1, z1: 46 + 8.1 },
        dave: { x0: -96 - 9.1, x1: -96 + 9.1, z0: 54 - 7.1, z1: 54 + 7.1 },
        margaret: { x0: -48 - 8.1, x1: -48 + 8.1, z0: -76 - 6.6, z1: -76 + 6.6 },
        gus: { x0: -108 - 8.6, x1: -108 + 8.6, z0: -40 - 6.6, z1: -40 + 6.6 },
        priya: { x0: 22 - 9.1, x1: 22 + 9.1, z0: -52 - 7.1, z1: -52 + 7.1 },
        pat: null
      };
      WP = {
        henderson: {
          home: [24, 28], porch: [30, 54.6], door: [34, 54.4], mailbox: [34, 2.2],
          flower: [18, 40], soccer: [13, 29], garage: [34, 36.5],
          jog: [[8, 20], [52, 22], [58, 84], [30, 100], [-16, 90], [-18, 44]],
          yardwalk: [[10, 64], [44, 70], [52, 92], [20, 96]]
        },
        dave: {
          home: [-88, 26], porch: [-93, 61], door: [-96, 60.6], mailbox: [-79.5, 2.2],
          antenna: [-105.5, 57], rake: [-112, 40], pumpkin: [-90, 44],
          walk: [[-120, 32], [-66, 36], [-70, 72], [-124, 70]]
        },
        margaret: {
          home: [-42.5, -68], porch: [-51, -69.4], door: [-48, -70.1], mailbox: [-48, -2.2],
          flower: [-42, -64], driveOut: [[-48, -60], [-48, -8]],
          stroll: [[-42, -62], [-38, -48], [-50, -44], [-56, -60]]
        },
        gus: {
          home: [-104, -44], porch: [-102, -33.2], door: [-108, -33.3], mailbox: [-108, -2.2],
          shed: [-125, -24.5], fence: [-88, -42], blower: [-100, -12], rakeSpot: [-116, -30], park: [-112, -46],
          rows: { z: [-30, -38, -46, -54], x0: -132, x1: -92 }
        },
        priya: {
          home: [18, -44], porch: [25, -45.2], door: [22, -45.7], mailbox: [22, -2.2],
          pace: [[15, -44], [29, -44]], crew: [[6, -38], [14, -60], [34, -60], [36, -38]],
          stroll: [[10, -30], [34, -28], [40, -56]]
        },
        pat: {
          home: [31, 0], corner: [31, 0], roadEnd: [148, 2.5],
          roadWalk: [[120, 2.8], [-120, 2.8]],
          inspect: [[34, -2.4], [22, -2.4], [-46, -2.4], [-79, 2.4], [-108, -2.4]]
        },
        busStop: [34, -2], busX0: -150, busX1: 150, busZ: -2,
        fireflies: [88, -72]
      };
    }
  }
  function wp(k, name) { // get waypoint; when missing, fall back to near the spawn point
    const t = WP[k] && WP[k][name];
    if (t) return t;
    const s = LIFE.spawn[k] || [0, 0];
    return [s[0] + 2, s[1] + 2];
  }

  /* ================= Schedule table (data-driven; optional season filter, first match wins) ================= */
  const SCHED = {
    henderson: [
      { f: 21.5, t: 6.2, type: 'indoor', label: 'Sleeping' },
      { f: 6.2, t: 7.2, type: 'route', path: 'jog', loop: true, speed: 2.6, label: 'Morning jog' },
      { f: 7.2, t: 8.6, type: 'at', place: 'porch', anim: 'coffee', label: 'Porch coffee' },
      { f: 8.6, t: 9.4, type: 'at', place: 'mailbox', anim: 'read', label: 'Mail & paper' },
      { f: 9.4, t: 10.8, type: 'at', place: 'flower', anim: 'water', label: 'Watering beds' },
      { f: 10.8, t: 11.8, type: 'route', path: 'yardwalk', loop: true, label: 'Yard stroll' },
      { f: 11.8, t: 13.2, type: 'indoor', label: 'Lunch' },
      { f: 13.2, t: 15.0, type: 'at', place: 'soccer', anim: 'kick', label: 'Soccer with kid' },
      { f: 15.0, t: 16.6, type: 'at', place: 'garage', anim: 'wrench', label: 'Tinkering in garage' },
      { f: 16.6, t: 18.0, type: 'at', place: 'porch', anim: 'drink', label: 'Porch drink' },
      { f: 18.0, t: 19.6, type: 'indoor', label: 'Dinner' },
      { f: 19.6, t: 21.5, type: 'at', place: 'porch', anim: 'rock', label: 'Evening on the porch' }
    ],
    dave: [
      { f: 22.5, t: 7.4, type: 'indoor', label: 'Sleeping' },
      { f: 7.4, t: 8.8, type: 'at', place: 'porch', anim: 'laptop', label: 'Coding on the stoop' },
      { f: 8.8, t: 10.6, type: 'at', place: 'antenna', anim: 'wrench', label: 'Fiddling with antenna' },
      { f: 10.6, t: 12.0, type: 'route', path: 'walk', loop: true, carry: 'phone', label: 'Signal survey' },
      { f: 12.0, t: 13.2, type: 'indoor', label: 'Lunch' },
      { f: 13.2, t: 15.2, season: 'autumn', type: 'at', place: 'rake', anim: 'rake', label: 'Raking leaves' },
      { f: 13.2, t: 15.2, type: 'at', place: 'porch', anim: 'laptop', label: 'Editing review video' },
      { f: 15.2, t: 16.4, season: 'autumn', type: 'at', place: 'pumpkin', anim: 'peer', label: 'Checking pumpkins' },
      { f: 15.2, t: 16.4, type: 'route', path: 'walk', loop: true, carry: 'phone', label: 'Testing RTK bounds' },
      { f: 16.4, t: 17.4, type: 'at', place: 'mailbox', anim: 'read', label: 'Getting mail' },
      { f: 17.4, t: 19.0, type: 'indoor', label: 'Dinner' },
      { f: 19.0, t: 20.7, type: 'at', place: 'antenna', anim: 'peer', label: 'Tuning night signal' },
      { f: 20.7, t: 22.5, type: 'at', place: 'porch', anim: 'laptop', label: 'Posting at night' }
    ],
    margaret: [
      { f: 20.8, t: 7.6, type: 'indoor', label: 'Sleeping' },
      { f: 7.6, t: 8.6, type: 'at', place: 'porch', anim: 'rock', label: 'Rocking-chair morning' },
      { f: 8.6, t: 9.3, type: 'at', place: 'flower', anim: 'water', label: 'Watering flowers' },
      { f: 9.3, t: 12.6, type: 'at', place: 'mailbox', anim: 'read', via: 'driveOut', label: 'Slow walk for mail' },
      { f: 12.6, t: 14.6, type: 'indoor', label: 'Afternoon nap' },
      { f: 14.6, t: 16.0, type: 'at', place: 'porch', anim: 'knit', label: 'Knitting' },
      { f: 16.0, t: 17.1, type: 'route', path: 'stroll', loop: true, label: 'Slow yard walk' },
      { f: 17.1, t: 18.9, type: 'indoor', label: 'Dinner' },
      { f: 18.9, t: 20.8, type: 'at', place: 'porch', anim: 'rock', label: 'Evening rocking chair' }
    ],
    gus: [
      { f: 21.2, t: 6.4, type: 'indoor', label: 'Sleeping' },
      { f: 6.4, t: 8.0, type: 'at', place: 'shed', anim: 'hammer', label: 'Puttering in the shed' },
      { f: 8.0, t: 11.0, season: 'summer', type: 'patrol', label: 'Riding the mower' },
      { f: 8.0, t: 11.0, season: 'autumn', type: 'at', place: 'rakeSpot', anim: 'rake', label: 'Raking into piles' },
      { f: 8.0, t: 11.0, season: 'winter', type: 'at', place: 'blower', anim: 'pull', label: 'Wrestling the snow blower' },
      { f: 8.0, t: 11.0, type: 'patrol', label: 'Riding the mower' },
      { f: 11.0, t: 12.1, type: 'at', place: 'fence', anim: 'peer', label: 'Peering over the fence' },
      { f: 12.1, t: 13.4, type: 'indoor', label: 'Lunch' },
      { f: 13.4, t: 15.3, season: 'summer', type: 'patrol', label: 'Afternoon rounds' },
      { f: 13.4, t: 15.3, type: 'at', place: 'shed', anim: 'hammer', label: 'Puttering in the shed' },
      { f: 15.3, t: 16.8, type: 'at', place: 'mowerSide', anim: 'wrench', label: 'Servicing his old rig' },
      { f: 16.8, t: 17.7, type: 'at', place: 'mailbox', anim: 'read', label: 'Cursing the bills' },
      { f: 17.7, t: 19.4, type: 'indoor', label: 'Dinner' },
      { f: 19.4, t: 21.2, type: 'at', place: 'porch', anim: 'drink', label: 'Porch beer' }
    ],
    priya: [
      { f: 21.8, t: 6.8, type: 'indoor', label: 'Sleeping' },
      { f: 6.8, t: 8.3, type: 'route', path: 'pace', loop: true, carry: 'phone', label: 'Pacing on a call' },
      { f: 8.3, t: 9.0, type: 'at', place: 'mailbox', anim: 'read', label: 'Getting mail' },
      { f: 9.0, t: 12.4, type: 'indoor', label: 'Remote meeting' },
      { f: 12.4, t: 13.4, type: 'at', place: 'porch', anim: 'coffee', label: 'Coffee break' },
      { f: 13.4, t: 15.1, type: 'route', path: 'crew', loop: true, label: 'Inspecting the lawn' },
      { f: 15.1, t: 17.9, type: 'indoor', label: 'Afternoon meeting' },
      { f: 17.9, t: 19.1, type: 'route', path: 'stroll', loop: true, label: 'Evening walk' },
      { f: 19.1, t: 20.3, type: 'at', place: 'porch', anim: 'phone', label: 'Evening call' },
      { f: 20.3, t: 21.8, type: 'indoor', label: 'Checking email' }
    ],
    pat: [
      { f: 19.2, t: 6.6, type: 'indoor', label: 'Heading home' }, // door=roadEnd, walks off the map's east exit
      { f: 6.6, t: 8.4, type: 'route', path: 'roadWalk', loop: true, dog: true, label: 'Morning dog walk' },
      { f: 8.4, t: 9.5, type: 'at', place: 'corner', anim: 'clipboard', label: 'On duty at the corner' },
      { f: 9.5, t: 11.4, type: 'route', path: 'inspect', loop: true, dwell: 6, label: 'Patrolling for violations' },
      { f: 11.4, t: 12.4, type: 'at', place: 'corner', anim: 'coffee', label: 'Curbside lunch' },
      { f: 12.4, t: 14.4, type: 'route', path: 'roadWalk', loop: true, label: 'Patrol' },
      { f: 14.4, t: 16.3, type: 'at', place: 'corner', anim: 'clipboard', label: 'Standing watch' },
      { f: 16.3, t: 17.5, type: 'route', path: 'inspect', loop: true, dwell: 6, label: 'Second patrol' },
      { f: 17.5, t: 19.2, type: 'route', path: 'roadWalk', loop: true, dog: true, label: 'Evening dog walk' }
    ]
  };
  function resolveEntry(k, h) {
    const list = SCHED[k];
    if (!list) return null;
    const s = curSeason();
    for (const e of list) {
      if (!inWin(h, e.f, e.t)) continue;
      if (e.season && e.season !== s) continue;
      return e;
    }
    return null;
  }

  /* ================= Spawn-point snapshot (captured immediately at parse time) ================= */
  try {
    if (typeof NPCS !== 'undefined') {
      for (const k of Object.keys(NPCS)) LIFE.spawn[k] = [NPCS[k].pos[0], NPCS[k].pos[2]];
    }
  } catch (e) { /* standalone */ }

  /* ================= Subtitle / speech-bubble sprite ================= */
  function makeTextSprite() {
    const c = document.createElement('canvas'); c.width = 320; c.height = 76;
    const ctx = c.getContext('2d');
    const tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    s.scale.set(6.6, 1.57, 1); s.visible = false;
    s.userData.draw = txt => {
      ctx.clearRect(0, 0, 320, 76);
      ctx.fillStyle = 'rgba(20,24,18,0.82)';
      ctx.strokeStyle = 'rgba(255,211,77,0.85)'; ctx.lineWidth = 3;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(4, 4, 312, 60, 14); else ctx.rect(4, 4, 312, 60);
      ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(150, 63); ctx.lineTo(170, 63); ctx.lineTo(160, 75); ctx.closePath();
      ctx.fillStyle = 'rgba(20,24,18,0.82)'; ctx.fill();
      ctx.fillStyle = '#F4F1E4';
      ctx.font = '600 25px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(txt.slice(0, 16), 160, 35);
      tex.needsUpdate = true;
    };
    world.add(s);
    return s;
  }
  function makeChatIcon() {
    const c = document.createElement('canvas'); c.width = 96; c.height = 96;
    const ctx = c.getContext('2d');
    ctx.font = '78px "Apple Color Emoji","Segoe UI Emoji",sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('💬', 48, 54);
    const tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    s.scale.set(1.5, 1.5, 1); s.visible = false;
    world.add(s);
    return s;
  }

  /* ================= NPC runtime ================= */
  const FAR = 10000; // sentinel value for NPCS[k].pos while indoors (naturally disables interaction / e-stop / markers)
  function initNpc(k) {
    const n = NPCS[k];
    const mesh = n.mesh;
    const p = {
      key: k, n, mesh,
      x: n.pos[0], z: n.pos[2], heading: n.face || 0, tHeading: n.face || 0,
      legs: [], arms: [], armR: (mesh.userData.parts || {}).waveArm || null,
      wheelchair: false,
      cur: null, phase: 'idle', path: null, seg: 0, anim: null, carry: null,
      hidden: false, forced: false, talk: false, hold: null,
      walkPhase: 0, speedNow: 0, baseSpeed: (k === 'margaret') ? 0.6 : 1.2, boostCap: (k === 'margaret') ? 2 : 4,
      dwellT: 0, farT: 0, socialT: 0, socialWith: null,
      visited: [], _visSet: {}, pathLen: 0, stillMin: 0, maxStillMin: 0,
      bubble: null, chatIcon: null, bubbleT: 0,
      patrol: null, label: ''
    };
    // Part identification + re-pivot the legs (hip swing); guard against re-rigging
    const rigged = mesh.userData.__lifeRigged;
    for (const c of mesh.children) {
      const g = c.geometry;
      if (!g || !g.parameters) continue;
      if (g.parameters.height === 0.78) {
        if (!rigged) { g.translate(0, -0.39, 0); c.position.y = 0.78; }
        p.legs.push(c);
      } else if (g.parameters.height === 0.62) p.arms.push(c);
    }
    mesh.userData.__lifeRigged = true;
    if (!p.legs.length) p.wheelchair = true;
    // Remove the static collision circle at the spawn point (switch to dynamic collision)
    try {
      const s = LIFE.spawn[k];
      if (s && typeof colliders !== 'undefined') {
        for (let i = colliders.circles.length - 1; i >= 0; i--) {
          const c = colliders.circles[i];
          if (c.r === 0.9 && Math.abs(c.x - s[0]) < 0.01 && Math.abs(c.z - s[1]) < 0.01) { colliders.circles.splice(i, 1); break; }
        }
      }
      if (typeof dynCols !== 'undefined') {
        dynCols.push({ r: 0.75, get: () => p.hidden ? null : [p.x, p.z] });
      }
    } catch (e) { /* ok */ }
    LIFE.npcs[k] = p;
    return p;
  }
  function markVisited(p, name) {
    if (!name || p._visSet[name]) return;
    p._visSet[name] = 1; p.visited.push(name);
  }
  function setPublicPos(p) { // sync NPCS[k].pos (interaction / e-stop / markers / call-out all read it)
    if (p.hidden) { p.n.pos[0] = FAR; p.n.pos[2] = FAR; }
    else { p.n.pos[0] = p.x; p.n.pos[2] = p.z; }
  }
  function hideNpc(p, hide) {
    p.hidden = hide;
    p.mesh.visible = !hide;
    setPublicPos(p);
  }

  /* ---------- Walking / heading / ground-snapping ---------- */
  function faceTo(p, tx, tz) { p.tHeading = Math.atan2(tx - p.x, tz - p.z); }
  function stepAlong(p, dt) { // returns true = reached the end of the current path
    if (!p.path || p.seg >= p.path.length) { p.speedNow = 0; return true; }
    const tgt = p.path[p.seg];
    const dx = tgt[0] - p.x, dz = tgt[1] - p.z;
    const d = hyp(dx, dz);
    const sp = (p.cur && p.cur.speed ? p.cur.speed : p.baseSpeed) * speedBoost(p.boostCap);
    if (d < 0.25) {
      p.seg++;
      if (p.dwellNeed) { p.dwellT = p.dwellNeed; }
      if (p.seg >= p.path.length) {
        if (p.loopPath) { p.seg = 0; return false; }
        p.speedNow = 0; return true;
      }
      return false;
    }
    faceTo(p, tgt[0], tgt[1]);
    // Smooth the heading; if the facing difference is too large, turn in place first
    p.heading = lerpAngle(p.heading, p.tHeading, 8 * dt);
    const turn = Math.abs(wrapA(p.tHeading - p.heading));
    const mv = turn > 1.2 ? 0 : Math.min(d, sp * dt);
    p.x += Math.sin(p.heading) * mv;
    p.z += Math.cos(p.heading) * mv;
    p.speedNow = mv / (dt || 1e-6);
    p.pathLen += mv;
    return false;
  }
  function buildPathTo(p, tx, tz, via) {
    const pts = [];
    if (via) {
      // Follow a given polyline (e.g. Margaret's curved driveway): start from the polyline point nearest to self
      let si = 0, bd = 1e9;
      for (let i = 0; i < via.length; i++) { const d = hyp(via[i][0] - p.x, via[i][1] - p.z); if (d < bd) { bd = d; si = i; } }
      const de = hyp(via[via.length - 1][0] - tx, via[via.length - 1][1] - tz);
      const ds = hyp(via[0][0] - tx, via[0][1] - tz);
      if (de <= ds) { for (let i = si; i < via.length; i++) pts.push(via[i]); }
      else { for (let i = si; i >= 0; i--) pts.push(via[i]); }
      pts.push([tx, tz]);
    } else {
      const hr = HR && HR[p.key];
      const r = routeTo(p.x, p.z, tx, tz, hr);
      for (const q of r) pts.push(q);
    }
    p.path = pts; p.seg = 0; p.loopPath = false;
  }

  /* ---------- Activity switching ---------- */
  function beginEntry(p, e) {
    p.cur = e; p.anim = null; p.carry = e.carry || null; p.label = e.label || '';
    p.loopPath = false; p.dwellNeed = 0; p.dwellT = 0; p.patrol = null;
    if (p.hidden && e.type !== 'indoor') { // coming out of the house: appear at the door
      const d = p.key === 'pat' ? wp('pat', 'roadEnd') : wp(p.key, 'door');
      p.x = d[0]; p.z = d[1];
      hideNpc(p, false);
    }
    if (e.type === 'indoor') {
      if (p.hidden) { p.phase = 'inside'; return; }
      const d = p.key === 'pat' ? wp('pat', 'roadEnd') : wp(p.key, 'door');
      buildPathTo(p, d[0], d[1]);
      p.phase = 'toDoor';
    } else if (e.type === 'at') {
      let t;
      if (e.place === 'mowerSide') t = [mowerSt.x + 1.6, mowerSt.z + 1.2];
      else t = wp(p.key, e.place);
      buildPathTo(p, t[0], t[1], e.via ? wp2(p.key, e.via) : null);
      p.phase = 'walk';
      p.after = () => { p.phase = 'idle'; p.anim = e.anim || null; markVisited(p, e.place); };
    } else if (e.type === 'route') {
      const raw = wp2(p.key, e.path) || [];
      // Walk to the nearest point on the route first, then enter the loop
      let si = 0, bd = 1e9;
      for (let i = 0; i < raw.length; i++) { const d = hyp(raw[i][0] - p.x, raw[i][1] - p.z); if (d < bd) { bd = d; si = i; } }
      const pts = [];
      for (let i = 0; i < raw.length; i++) pts.push(raw[(si + i) % raw.length]);
      p.path = pts; p.seg = 0; p.loopPath = !!e.loop;
      p.dwellNeed = e.dwell || 0;
      p.phase = 'walk';
      p.after = () => { p.phase = 'idle'; p.anim = e.anim || null; };
      markVisited(p, e.path);
    } else if (e.type === 'patrol') {
      p.phase = 'patrol';
      p.patrol = { st: 'toMower' };
      buildPathTo(p, mowerSt.x + 1.4, mowerSt.z + 1.2);
      markVisited(p, 'patrol');
    }
  }
  function wp2(k, name) { const v = WP[k] && WP[k][name]; return Array.isArray(v) && Array.isArray(v[0]) ? v : null; }

  /* ---------- Riding-mower yard patrol (Gus) ---------- */
  const mowerSt = { x: -112, z: -46, heading: 0, riding: false };
  function tickPatrol(p, dt) {
    const P = p.patrol;
    const rows = WP.gus.rows;
    const sp = 4.2 * speedBoost(3);
    if (P.st === 'toMower') {
      if (stepAlong(p, dt)) { P.st = 'ride'; P.row = 0; P.dir = 1; mowerSt.riding = true; }
      return;
    }
    if (P.st === 'ride') {
      const zr = rows.z[P.row];
      const txx = P.dir > 0 ? rows.x1 : rows.x0;
      // Drive toward the row's z (ease in smoothly)
      mowerSt.z += (zr - mowerSt.z) * Math.min(1, 3 * dt);
      const dx = txx - mowerSt.x;
      const mv = Math.sign(dx) * Math.min(Math.abs(dx), sp * dt);
      mowerSt.x += mv;
      mowerSt.heading = lerpAngle(mowerSt.heading, P.dir > 0 ? 0 : Math.PI, 4 * dt);
      if (Math.abs(dx) < 0.4) {
        P.row++;
        P.dir *= -1;
        if (P.row >= rows.z.length) { P.row = 0; }
      }
      // Gus sits on the mower
      p.x = mowerSt.x - Math.cos(mowerSt.heading) * 0.45;
      p.z = mowerSt.z;
      p.heading = mowerSt.heading + Math.PI / 2;
      p.tHeading = p.heading;
      p.speedNow = sp;
      p.pathLen += sp * dt;
      return;
    }
  }
  function applyMowerTransform() { // force every frame (overrides game_b's old Gus seasonal animation block)
    if (typeof ridingMower === 'undefined') return;
    ridingMower.position.set(mowerSt.x, groundH(mowerSt.x, mowerSt.z), mowerSt.z);
    ridingMower.rotation.y = mowerSt.heading;
    if (typeof gasBlower !== 'undefined') {
      const winter = curSeason() === 'winter';
      gasBlower.visible = winter;
      if (winter) {
        const b = WP.gus.blower;
        gasBlower.position.set(b[0] + 1.4, groundH(b[0] + 1.4, b[1]), b[1]);
        gasBlower.rotation.z = 0;
      }
    }
  }

  /* ---------- Small idle-action animations (read parts, gentle sway) ---------- */
  function applyIdleAnim(p, t) {
    const a = p.armR;
    switch (p.anim) {
      case 'coffee': case 'drink': if (a) a.rotation.z = 0.85 + Math.sin(t * 1.1) * 0.22; break;
      case 'phone': if (a) { a.rotation.z = 1.25; a.rotation.x = 0.15; } p.mesh.rotation.y = p.heading + Math.sin(t * 0.5) * 0.35; break;
      case 'water': if (a) { a.rotation.z = 0.55; a.rotation.x = 0.3 + Math.sin(t * 1.6) * 0.2; } break;
      case 'read': case 'clipboard': if (a) { a.rotation.z = 0.95; a.rotation.x = 0.35; } break;
      case 'rock': p.mesh.rotation.x = Math.sin(t * 1.5) * 0.055; break;
      case 'knit': if (a) { a.rotation.z = 0.75 + Math.sin(t * 5) * 0.1; } break;
      case 'hammer': if (a) a.rotation.z = Math.abs(Math.sin(t * 5.4)) * 0.95; p.mesh.rotation.x = 0.1; break;
      case 'wrench': if (a) a.rotation.z = 0.4 + Math.abs(Math.sin(t * 3.2)) * 0.5; p.mesh.rotation.x = 0.14; break;
      case 'pull': if (a) a.rotation.z = (t % 4) < 1.6 ? Math.abs(Math.sin(t * 6.5)) * 1.05 : -0.08; p.mesh.rotation.x = (t % 4) < 1.6 ? 0 : -0.1; break;
      case 'rake': if (a) a.rotation.z = 0.5 + Math.sin(t * 2.2) * 0.45; p.mesh.rotation.x = 0.08; break;
      case 'peer': p.mesh.rotation.y = p.heading + Math.sin(t * 0.7) * 0.5; if (a) a.rotation.z = 1.35; break;
      case 'laptop': if (a) { a.rotation.z = 0.7; a.rotation.x = 0.3 + Math.sin(t * 7) * 0.05; } break;
      case 'kick': {
        const leg = p.legs[0];
        if (leg) leg.rotation.x = -0.15 + Math.max(0, Math.sin(t * 2.6)) * 0.85;
        if (a) a.rotation.z = Math.max(0, Math.sin(t * 2.6 - 0.5)) * 0.4;
        break;
      }
      default: break;
    }
  }
  function applyWalkPose(p, dt) {
    p.walkPhase += (p.speedNow > 0.05 ? p.speedNow : 0) * dt * 4.4;
    const s = Math.sin(p.walkPhase);
    if (p.legs.length >= 2 && p.phase !== 'patrol') {
      p.legs[0].rotation.x = s * 0.55;
      p.legs[1].rotation.x = -s * 0.55;
      for (let i = 0; i < p.arms.length; i++) p.arms[i].rotation.x = (i ? s : -s) * 0.3;
    } else if (p.wheelchair) {
      for (let i = 0; i < p.arms.length; i++) p.arms[i].rotation.x = -0.35 + s * 0.28; // pushing the wheel rims
    }
    if (p.carry === 'phone' && p.armR) { p.armR.rotation.z = 1.25; p.armR.rotation.x = 0.15; }
  }
  function clearPose(p) {
    for (const l of p.legs) l.rotation.x = 0;
    for (const a of p.arms) a.rotation.x = 0;
    p.mesh.rotation.x = 0;
  }
  function applyTransform(p, dt) {
    const m = p.mesh;
    m.position.x = p.x;
    m.position.z = p.z;
    const bobAmp = p.wheelchair ? 0.015 : 0.05;
    const bob = p.speedNow > 0.05 ? Math.abs(Math.sin(p.walkPhase)) * bobAmp : 0;
    m.position.y = groundH(p.x, p.z) + bob + (p.phase === 'patrol' && p.patrol && p.patrol.st === 'ride' ? 0.55 : 0);
    if (p.speedNow <= 0.05) p.heading = lerpAngle(p.heading, p.tHeading, 8 * dt); // smooth turning while standing too
    if (p.anim !== 'phone' && p.anim !== 'peer') m.rotation.y = p.heading;
    if (p.speedNow > 0.05 && !p.wheelchair && p.phase !== 'patrol') m.rotation.x = 0.05;
    else if (!p.anim || 'rock|hammer|wrench|pull|rake'.indexOf(p.anim) < 0) m.rotation.x = 0;
  }

  /* ---------- socialize (two NPCs meet) ---------- */
  const PAIR_TALK = {
    'gus|priya': [['Your crew show up today?', 'Don\'t ask — pushed again.'], ['Robot\'s pretty sweet, huh?', 'Shh — my contract\'s not up yet.']],
    'gus|dave': [['Can firmware fix a fence?', 'No, but it maps one.'], ['My 54-incher, though…', 'I measured the decibels.']],
    'margaret|pat': [['Coffee, dear?', 'On duty — rain check.'], ['The driveway owes it one.', 'Compliant. No faults to write up.']],
    'henderson|pat': [['Grass under 8 inches?', 'Machine-cut. Exempt.'], ['Ball game Saturday.', 'I\'ll watch the corner for you.']],
    'henderson|dave': [['Filming again?', 'Enough footage for three videos.'], ['It climbs the slope too.', '35 degrees — data\'s right here.']],
    'margaret|henderson': [['Granddaughter\'s coming next week.', 'Let the kids kick a ball together.'], ['Yard\'s looking sharp.', 'All the machine\'s doing.']]
  };
  const PAIR_GENERIC = [['Morning, neighbor.', 'Morning — out for a walk?'], ['Nice-looking yard.', 'Thank the robot for that.'], ['Rain tonight?', 'Clouds say no.'], ['Where\'s the little yellow robot?', 'Hard at work — never quits.']];
  function tryStartSocial(a, b, now) {
    const key = a.key < b.key ? a.key + '|' + b.key : b.key + '|' + a.key;
    if ((LIFE.social.pairCd[key] || 0) > now) return;
    LIFE.social.pairCd[key] = now + 95;
    const dur = 3 + Math.random() * 2;
    a.socialT = b.socialT = dur;
    a.socialWith = b.key; b.socialWith = a.key;
    faceTo(a, b.x, b.z); faceTo(b, a.x, a.z);
    const lines = PAIR_TALK[key] ? pick(PAIR_TALK[key]) : pick(PAIR_GENERIC);
    showBubble(a, lines[0], 2.6);
    setTimeout(() => { if (b.socialT > 0) showBubble(b, lines[1], 2.6); }, 1100);
    if (!a.chatIcon) a.chatIcon = makeChatIcon();
    if (!b.chatIcon) b.chatIcon = makeChatIcon();
    LIFE.social.count++;
  }
  function showBubble(p, txt, dur) {
    if (!p.bubble) p.bubble = makeTextSprite();
    p.bubble.userData.draw(txt);
    p.bubble.visible = true;
    p.bubbleT = dur;
  }
  let socialScanT = 0;
  const SOCIAL_KEYS = ['henderson', 'dave', 'margaret', 'gus', 'priya', 'pat'];
  function tickSocialScan(now) {
    for (let i = 0; i < SOCIAL_KEYS.length; i++) {
      const a = LIFE.npcs[SOCIAL_KEYS[i]];
      if (!a || a.hidden || a.talk || a.hold || a.socialT > 0 || a.phase === 'patrol') continue;
      for (let j = i + 1; j < SOCIAL_KEYS.length; j++) {
        const b = LIFE.npcs[SOCIAL_KEYS[j]];
        if (!b || b.hidden || b.talk || b.hold || b.socialT > 0 || b.phase === 'patrol') continue;
        if (hyp(a.x - b.x, a.z - b.z) < LIFE.opt.socialR) tryStartSocial(a, b, now);
      }
    }
  }

  /* ---------- School bus (passes on school days at 8:00 / 15:30, pick-up/drop-off at Henderson's door) ---------- */
  const bus = { g: null, kid: null, st: 'off', t: 0, x: 0, lastDayAM: 0, lastDayPM: 0 };
  function buildBus() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(6.2, 2.2, 2.2), stdMat(0xf2b21b, { roughness: 0.55 }));
    body.position.y = 1.6; body.castShadow = true; g.add(body);
    const winStrip = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.62, 2.26), stdMat(0x27303a, { roughness: 0.3 }));
    winStrip.position.y = 2.1; g.add(winStrip);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(6.24, 0.16, 2.24), stdMat(0x1c1c1c));
    stripe.position.y = 1.35; g.add(stripe);
    for (const [wx, wz] of [[-2.1, 1.05], [2.1, 1.05], [-2.1, -1.05], [2.1, -1.05]]) {
      const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.32, 10), stdMat(0x1e2126));
      wh.rotation.x = Math.PI / 2; wh.position.set(wx, 0.48, wz); g.add(wh);
    }
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.5), stdMat(0xd23b2a, { emissive: 0x992015, emissiveIntensity: 0.7 }));
    sign.position.set(-3.18, 1.9, 0); g.add(sign);
    g.visible = false;
    world.add(g);
    bus.g = g;
    bus.kid = person({ shirt: 0x3f7fd9, pants: 0x3a4048, skin: 0xe8bc90, hair: 0x4a3220, scale: 0.62 });
    bus.kid.visible = false;
    world.add(bus.kid);
    try { if (typeof dynCols !== 'undefined') dynCols.push({ r: 2.8, get: () => bus.g.visible ? [bus.g.position.x, bus.g.position.z] : null }); } catch (e) { }
  }
  function tickBus(dt) {
    if (!LIFE.opt.busEnabled) return;
    if (!bus.g) buildBus();
    const h = hourNow(), d = dayNow();
    const schoolDay = (d % 7) !== 0 && (d % 7) !== 6;
    if (bus.st === 'off') {
      if (!schoolDay) return;
      if (h >= 7.95 && h < 8.4 && bus.lastDayAM !== d) { bus.lastDayAM = d; bus.st = 'inAM'; bus.x = WP.busX0; }
      else if (h >= 15.45 && h < 15.9 && bus.lastDayPM !== d) { bus.lastDayPM = d; bus.st = 'inPM'; bus.x = WP.busX0; }
      else return;
      bus.g.visible = true;
      bus.t = 0;
      if (bus.st === 'inAM') { // the kid waits at the curb first
        bus.kid.visible = true;
        bus.kid.position.set(WP.busStop[0] + 1.5, groundH(WP.busStop[0] + 1.5, WP.busZ + 2.5), WP.busZ + 2.5);
        if (typeof appearPop === 'function') appearPop(bus.kid);
      }
    }
    const stopX = WP.busStop[0];
    if (bus.st === 'inAM' || bus.st === 'inPM') {
      bus.x += dt * 11;
      if (bus.x >= stopX) { bus.x = stopX; bus.st = bus.st === 'inAM' ? 'stopAM' : 'stopPM'; bus.t = 0; }
    } else if (bus.st === 'stopAM') {
      bus.t += dt;
      // the kid walks to the bus door
      const k = bus.kid;
      k.position.x += (stopX - k.position.x) * Math.min(1, 2.2 * dt);
      k.position.z += (WP.busZ + 1.4 - k.position.z) * Math.min(1, 2.2 * dt);
      if (bus.t > 3.4) { k.visible = false; bus.st = 'out'; }
    } else if (bus.st === 'stopPM') {
      bus.t += dt;
      if (bus.t > 1.2 && !bus.kid.visible) {
        bus.kid.visible = true;
        bus.kid.position.set(stopX, groundH(stopX, WP.busZ + 1.6), WP.busZ + 1.6);
        if (typeof appearPop === 'function') appearPop(bus.kid);   // getting off = emerging from the door, fade in so it isn't jarring
      }
      if (bus.kid.visible) {
        bus.kid.position.z += dt * 1.6;
        bus.kid.rotation.y = 0;
      }
      if (bus.t > 3.6) { bus.st = 'out'; }
    } else if (bus.st === 'out') {
      bus.x += dt * 11;
      if (bus.kid.visible) { // the kid heading home from school walks toward the door, hide once far enough
        bus.kid.position.z += dt * 1.5;
        if (bus.kid.position.z > WP.busZ + 26) bus.kid.visible = false;
      }
      if (bus.x > WP.busX1) { bus.g.visible = false; bus.st = 'off'; }
    }
    if (bus.g.visible) {
      bus.g.position.set(bus.x, groundH(bus.x, WP.busZ), WP.busZ);
      bus.g.rotation.y = 0; // the body geometry is already built along +x; the previous extra 90° rotation made it drive sideways (physical-plausibility fix)
    }
  }

  /* ---------- Summer-night fireflies (by the lake) ---------- */
  const ff = { sys: null, on: false, seeds: null };
  function tickFireflies(t) {
    if (!LIFE.opt.firefliesEnabled || typeof makePointsSystem === 'undefined') return;
    const h = hourNow();
    const want = curSeason() === 'summer' && (h >= 20.3 || h < 4.2);
    if (want && !ff.sys) {
      ff.sys = makePointsSystem(46, 0.55, { opacity: 0.9 });
      ff.seeds = new Float32Array(46 * 3);
      for (let i = 0; i < 46; i++) {
        ff.seeds[i * 3] = WP.fireflies[0] + (Math.random() - 0.5) * 34;
        ff.seeds[i * 3 + 1] = WP.fireflies[1] + (Math.random() - 0.5) * 26;
        ff.seeds[i * 3 + 2] = Math.random() * TAU;
        ff.sys.col[i * 3] = 0.72; ff.sys.col[i * 3 + 1] = 1.0; ff.sys.col[i * 3 + 2] = 0.36;
      }
      ff.sys.geo.attributes.color.needsUpdate = true;
    }
    if (!ff.sys) return;
    const pos = ff.sys.pos;
    if (want) {
      ff.on = true;
      for (let i = 0; i < 46; i++) {
        const bx = ff.seeds[i * 3], bz = ff.seeds[i * 3 + 1], ph = ff.seeds[i * 3 + 2];
        const x = bx + Math.sin(t * 0.35 + ph * 3) * 3.2;
        const z = bz + Math.cos(t * 0.3 + ph * 2) * 3.2;
        pos[i * 3] = x;
        pos[i * 3 + 1] = groundH(x, z) + 1.1 + Math.sin(t * 1.1 + ph * 5) * 0.7;
        pos[i * 3 + 2] = z;
      }
      ff.sys.geo.attributes.position.needsUpdate = true;
    } else if (ff.on) {
      ff.on = false;
      for (let i = 0; i < 46; i++) pos[i * 3 + 1] = -999;
      ff.sys.geo.attributes.position.needsUpdate = true;
    }
  }

  /* ---------- Pat's dog ---------- */
  const patDog = { g: null, x: 0, z: 0, heading: 0, phase: 0 };
  function buildPatDog() {
    const g = new THREE.Group();
    const fur = stdMat(0x6f7d88, { roughness: 0.9 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.72, 8), fur);
    body.rotation.z = Math.PI / 2; body.position.y = 0.46; body.castShadow = true; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), fur);
    head.position.set(0.44, 0.62, 0); g.add(head);
    for (const ez of [0.1, -0.1]) { const ear = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 4), fur); ear.position.set(0.4, 0.78, ez); g.add(ear); }
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.015, 0.36, 5), fur);
    tail.position.set(-0.42, 0.62, 0); tail.rotation.z = 0.8; g.add(tail);
    g.userData.legs = [];
    for (const [lx, lz] of [[0.24, 0.12], [0.24, -0.12], [-0.24, 0.12], [-0.24, -0.12]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.36, 5), fur);
      leg.position.set(lx, 0.18, lz); g.add(leg);
      g.userData.legs.push(leg);
    }
    g.visible = false;
    world.add(g);
    patDog.g = g;
    try { if (typeof dynCols !== 'undefined') dynCols.push({ r: 0.55, get: () => patDog.g.visible ? [patDog.x, patDog.z] : null }); } catch (e) { }
  }
  function tickPatDog(dt, t) {
    const p = LIFE.npcs.pat;
    if (!p) return;
    const want = !!(p.cur && p.cur.dog) && !p.hidden;
    if (!patDog.g) { if (!want) return; buildPatDog(); }
    if (want && !patDog.g.visible && typeof appearPop === 'function') { patDog.g.visible = true; appearPop(patDog.g); }
    else patDog.g.visible = want;
    if (!want) return;
    const tx = p.x - Math.sin(p.heading) * 1.5 + Math.sin(t * 0.9) * 0.4;
    const tz = p.z - Math.cos(p.heading) * 1.5 + Math.cos(t * 0.8) * 0.4;
    const dx = tx - patDog.x, dz = tz - patDog.z, d = hyp(dx, dz);
    if (d > 12) { patDog.x = tx; patDog.z = tz; if (typeof appearPop === 'function') appearPop(patDog.g); } // fade in when teleporting to catch up over a long distance, rather than popping in out of nowhere
    else if (d > 0.3) {
      const sp = Math.min(d, 3.4) * dt * 2.2;
      patDog.x += dx / d * sp; patDog.z += dz / d * sp;
      patDog.heading = Math.atan2(-dz, dx);
      patDog.phase += dt * 11;
      patDog.g.userData.legs.forEach((l, i) => l.rotation.x = Math.sin(patDog.phase + i * Math.PI) * 0.55);
    } else patDog.g.userData.legs.forEach(l => l.rotation.x *= 0.8);
    patDog.g.position.set(patDog.x, groundH(patDog.x, patDog.z), patDog.z);
    patDog.g.rotation.y = patDog.heading;
  }

  /* ================= Story compatibility (hold rules) ================= */
  function storyHold(k) {
    try {
      const n = NPCS[k];
      if (n.marker && n.marker.visible) return true; // the next story neighbor: stays home
      const act = (typeof window.missionActive !== 'undefined') ? !!window.missionActive : !!(typeof mission !== 'undefined' && mission);
      if (act && typeof mission !== 'undefined' && mission && mission.npc === k) return true;
    } catch (e) { }
    return false;
  }
  function dialogueOpen() {
    try { return typeof dlgQueue !== 'undefined' && dlgQueue !== null; } catch (e) { return false; }
  }
  function uiPaused() {
    try { return (typeof uiLock !== 'undefined' && uiLock) || (typeof nw !== 'undefined' && nw.phase !== 'off'); } catch (e) { return false; }
  }
  // When in dialogue with the robot: pause movement + face the robot
  try {
    if (typeof window.startDialogue === 'function' && !window.__lifeDlgPatch) {
      window.__lifeDlgPatch = true;
      const orig = window.startDialogue;
      window.startDialogue = function (npcKey, lines, onDone) {
        const p = LIFE.npcs[npcKey];
        if (p) { p.talk = true; try { faceTo(p, robotState.x, robotState.z); } catch (e) { } }
        return orig(npcKey, lines, onDone);
      };
    }
  } catch (e) { }
  /* post-ambient self-heal: when game_b's hook places tickLife before tickAmbient,
     the old "v2.4 Gus seasonal chores" block and the wave lerp will overwrite this file's poses.
     Wrap tickAmbient: after the original runs, idempotently re-apply the affected NPCs' transforms once (dt=0, no logic advance).
     If the integrator has already commented out the old Gus block per INTEGRATION_C.md, this layer has zero side effects and merely fails to save that bit of CPU. */
  function postAmbientFix() {
    for (const k of SOCIAL_KEYS) {
      const p = LIFE.npcs[k];
      if (!p || p.hidden) continue;
      if (k === 'gus' || k === 'margaret' || p.anim || p.carry) applyNpcVisual(p, 0, lifeT);
    }
    applyMowerTransform();
  }
  try {
    if (typeof window.tickAmbient === 'function' && !window.__lifePostAmbient) {
      window.__lifePostAmbient = true;
      const _ta = window.tickAmbient;
      window.tickAmbient = function (dt, t) {
        _ta(dt, t);
        try { if (LIFE.ok) postAmbientFix(); } catch (e) { if (!LIFE.err) { LIFE.err = e; console.warn('[life] postAmbient disabled:', e); } }
      };
    }
  } catch (e) { }

  /* ================= Main driver ================= */
  let lifeT = 0, slowT = 0;
  function initLife() {
    buildWaypoints();
    if (typeof NPCS === 'undefined') throw new Error('NPCS not ready');
    if (!Object.keys(LIFE.spawn).length) {
      for (const k of Object.keys(NPCS)) LIFE.spawn[k] = [NPCS[k].pos[0], NPCS[k].pos[2]];
    }
    for (const k of SOCIAL_KEYS) if (NPCS[k]) initNpc(k);
    // Gus's mower starts at = the parking spot
    const park = WP.gus.park;
    mowerSt.x = park[0]; mowerSt.z = park[1]; mowerSt.heading = 0.3;
    LIFE.inited = true;
    LIFE.ok = true;
  }

  function tickNpc(p, dt, t, now) {
    // hold priority: dialogue > story position > forced night patrol > uiLock > social > schedule
    if (p.talk) {
      if (!dialogueOpen()) p.talk = false;
      else {
        try { faceTo(p, robotState.x, robotState.z); } catch (e) { }
        p.speedNow = 0;
        p.stillMin = 0;
        return;
      }
    }
    const hold = storyHold(p.key);
    if (hold) {
      p.hold = 'story';
      if (p.hidden) { const d = LIFE.spawn[p.key]; p.x = d[0]; p.z = d[1]; hideNpc(p, false); }
      const home = LIFE.spawn[p.key];
      const d = hyp(home[0] - p.x, home[1] - p.z);
      if (d > 1.2) {
        if (!p.path || p.holdTarget !== home) { buildPathTo(p, home[0], home[1]); p.holdTarget = home; p.phase = 'walk'; }
        stepAlong(p, dt);
      } else {
        p.speedNow = 0;
        p.tHeading = p.n.face || p.heading;
        p.anim = null;
        p.cur = null; // after release, look up the schedule again
      }
      setPublicPos(p);
      return;
    }
    if (p.hold) { p.hold = null; p.cur = null; p.holdTarget = null; }
    if (uiPaused()) {
      const forceNight = (typeof nw !== 'undefined' && nw.phase !== 'off');
      if (forceNight && !p.hidden && !p.forced) { p.forced = true; hideNpc(p, true); }
      p.speedNow = 0;
      return;
    }
    if (p.forced) { p.forced = false; p.cur = null; } // night patrol ended, re-enter the schedule
    if (p.socialT > 0) {
      p.socialT -= dt;
      p.speedNow = 0;
      if (p.chatIcon) {
        p.chatIcon.visible = p.socialT > 0;
        p.chatIcon.position.set(p.x, groundH(p.x, p.z) + 2.55 + Math.sin(t * 3) * 0.08, p.z);
      }
      if (p.socialT <= 0 && p.chatIcon) p.chatIcon.visible = false;
      setPublicPos(p);
      return;
    }
    // Schedule resolution
    const h = hourNow();
    const e = resolveEntry(p.key, h);
    if (e && e !== p.cur) beginEntry(p, e);
    if (!e && !p.cur) { p.anim = null; }
    // Advance
    if (p.phase === 'patrol') {
      tickPatrol(p, dt);
    } else if (p.phase === 'toDoor') {
      if (p.dwellT > 0) { p.dwellT -= dt; p.speedNow = 0; }
      else if (stepAlong(p, dt)) { hideNpc(p, true); p.phase = 'inside'; markVisited(p, 'indoor'); }
    } else if (p.phase === 'walk') {
      if (p.dwellT > 0) { p.dwellT -= dt; p.speedNow = 0; }
      else if (stepAlong(p, dt)) { if (p.after) { const f = p.after; p.after = null; f(); } }
    } else {
      p.speedNow = 0;
    }
    setPublicPos(p);
    // Stationary-duration tracking (game minutes; indoor not counted)
    const gm = dt * worldScale();
    if (!p.hidden && p.speedNow < 0.05) { p.stillMin += gm; if (p.stillMin > p.maxStillMin) p.maxStillMin = p.stillMin; }
    else p.stillMin = 0;
  }

  function applyNpcVisual(p, dt, t) {
    if (p.hidden) return;
    clearPoseSoft(p);
    if (p.speedNow > 0.05) applyWalkPose(p, dt);
    else if (p.anim) applyIdleAnim(p, t);
    applyTransform(p, dt);
    if (p.bubbleT > 0) {
      p.bubbleT -= dt;
      p.bubble.position.set(p.x, groundH(p.x, p.z) + 3.1, p.z);
      if (p.bubbleT <= 0) p.bubble.visible = false;
    }
  }
  function clearPoseSoft(p) {
    // Zero out every frame before re-applying (avoids residue; the near-distance arm wave is handled by game_b's wave logic, don't clear z)
    for (const l of p.legs) l.rotation.x = 0;
    for (const a of p.arms) a.rotation.x = 0;
    if (p.mesh.rotation.x !== 0 && p.speedNow <= 0.05 && !p.anim) p.mesh.rotation.x = 0;
    // When close to the robot (<12m), yield the right arm to game_b's wave logic
    try {
      if (p.armR && hyp(robotState.x - p.x, robotState.z - p.z) < 12) return;
    } catch (e) { }
    if (p.armR && !p.anim && p.carry !== 'phone') p.armR.rotation.x = 0;
  }

  window.tickLife = function (dt) {
    try {
      if (!LIFE.inited) initLife();
      if (!LIFE.ok) return;
      dt = Math.min(0.1, dt || 0.016);
      lifeT += dt;
      const t = lifeT;
      // Advance the fallback fake clock (if window.TIME exists, hand it entirely to B)
      if (!window.TIME || typeof window.TIME.minutes !== 'number') {
        LIFE.time.minutes += dt * LIFE.time.scale;
        while (LIFE.time.minutes >= 1440) { LIFE.time.minutes -= 1440; LIFE.time.day++; }
      }
      // Logic advance (everyone every frame, the math is very light)
      const now = lifeT;
      for (const k of SOCIAL_KEYS) {
        const p = LIFE.npcs[k];
        if (p) tickNpc(p, dt, t, now);
      }
      // Visual application: near every frame, far every 0.5s; Gus always every frame (overrides the old ambient block)
      let camX = 0, camZ = 0;
      try { camX = camTarget.x; camZ = camTarget.z; } catch (e) { }
      for (const k of SOCIAL_KEYS) {
        const p = LIFE.npcs[k];
        if (!p) continue;
        const near = hyp(p.x - camX, p.z - camZ) < LIFE.opt.detailR;
        if (near || k === 'gus') { applyNpcVisual(p, dt, t); p.farT = 0; }
        else {
          p.farT += dt;
          if (p.farT >= LIFE.opt.farTick) { applyNpcVisual(p, p.farT, t); p.farT = 0; }
        }
      }
      applyMowerTransform();
      // Low frequency: social scan / school bus / fireflies / Pat's dog
      socialScanT += dt;
      if (socialScanT > 0.35) { socialScanT = 0; tickSocialScan(now); tickFireflies(t); }
      tickBus(dt);
      tickPatDog(dt, t);
    } catch (e) {
      if (!LIFE.err) { LIFE.err = e; console.warn('[life] tickLife disabled:', e); }
    }
  };

  /* =========================================================
     Dynamic dialogue generator genDialogue(npcKey) → string | null
     Template grammar: opener × topic body (context-filtered) × closer; recent-fingerprint ring dedupe
     ========================================================= */
  const DLG_HIST = window.__lifeDlgHist = window.__lifeDlgHist || {};
  const HIST_N = 10;
  const OPEN = {
    gus: ['Hmph, ', 'Hey kid, ', 'Tell you what, ', 'I\'m telling ya, ', 'Listen, '],
    priya: ['Straight to it, ', 'Look here, ', 'By the way, ', 'Oh, and ', 'Well, '],
    margaret: ['Dear, ', 'Oh my, ', 'See, ', 'There you are — ', 'Take your time, '],
    dave: ['Data speaks: ', 'Honestly, ', 'Look, ', 'Tested it: ', 'Quick update, '],
    henderson: ['Hey, ', 'Tell you what, ', 'See that? ', 'Truth be told, ', 'Buddy, '],
    pat: ['Routine reminder: ', 'Just passing on patrol, ', 'Noting this, ', 'Hi, ', 'Relax, ']
  };
  const CLOSE = {
    gus: [' — don\'t write that down.', ' Not that I\'m praising you.', ' That\'s that.', ' Hmph.', ' Argue if you dare.'],
    priya: [' That\'s it for now.', ' We\'ll talk later.', ' I\'m in a hurry.', ' Put it on the tab.', ' Settled.'],
    margaret: [' No rush.', ' Lovely.', ' Bundle up, it\'s cold.', ' Thank you.', ' No hurry.'],
    dave: [' I\'ll post about it.', ' Data doesn\'t lie.', ' Still observing.', ' To be verified.', ' The definitive answer.'],
    henderson: [' Now that\'s living.', ' I mean it.', ' Happy weekend.', ' That\'s the deal.', ' Proud of it.'],
    pat: [' Mind the ordinance.', ' Don\'t make me write a ticket.', ' Back to patrol.', ' As long as it\'s compliant.', ' Off you go.']
  };
  const PART_W = h => h < 5 ? 'Late night' : h < 7 ? 'Early morning' : h < 11 ? 'Morning' : h < 14 ? 'Midday' : h < 17.5 ? 'Afternoon' : h < 20.5 ? 'Evening' : 'Night';
  const SEASON_W = { summer: 'summer', autumn: 'fall', winter: 'winter' };
  const MOD_W = { mower: 'mowing', snow: 'snow-clearing', blower: 'leaf-blowing', arm: 'the arm' };
  const NEED_W = { summer: 'grass is creeping up again', autumn: 'leaves are piling up', winter: 'snow\'s covering the driveway' };

  function dlgCtx(k) {
    const c = { k, ok: true };
    try {
      c.h = hourNow();
      c.part = PART_W(c.h);
      c.season = curSeason();
      c.sw = SEASON_W[c.season] || 'summer';
      c.mod = (typeof robotState !== 'undefined') ? robotState.module : 'mower';
      c.modW = MOD_W[c.mod] || 'mowing';
      c.bat = (typeof bat !== 'undefined') ? Math.round(bat.v) : 80;
      c.charging = (typeof bat !== 'undefined') ? bat.charging : false;
      c.name = (typeof ROBOT_NAME !== 'undefined') ? ROBOT_NAME : 'YARBO';
      c.ev = (typeof save !== 'undefined' && save.events) ? save.events : [];
      c.ach = (typeof save !== 'undefined' && save.ach) ? save.ach : [];
      c.missions = (typeof save !== 'undefined' && save.stats) ? (save.stats.missions || 0) : 0;
      c.acres = (typeof save !== 'undefined' && save.stats) ? (save.stats.acres || 0).toFixed(1) : '0.0';
      c.weather = (typeof weatherState !== 'undefined') ? weatherState.mode : 'none';
      c.quest = (typeof quest !== 'undefined') ? quest : { gus: 'idle', priya: 'idle' };
      let zp = 1;
      try {
        if (c.season === 'summer' && typeof zoneMow !== 'undefined') zp = zoneMow.pct();
        else if (c.season === 'autumn' && typeof zoneLeaf !== 'undefined') zp = zoneLeaf.pct();
        else if (c.season === 'winter' && typeof zoneSnow !== 'undefined') zp = zoneSnow.pct();
      } catch (e) { }
      c.zonePct = zp;
      c.needW = NEED_W[c.season] || 'the yard needs tidying';
      const p = LIFE.npcs[k];
      c.label = p && p.label ? p.label : '';
    } catch (e) { c.ok = false; }
    return c;
  }

  /* Topic pool: when(ctx) filter + per-person tone templates (slots: {name}{bat}{part}{sw}{modW}{label}{acres}{needW}) */
  const TOPICS = [
    { id: 'time', when: c => true, lines: {
      gus: ['Out already at {part}? Mine needs ten minutes just to warm up.', 'Perfect {sw} day to hear an engine roar — yours makes no sound. Hmph.', 'A {part} yard should smell of gasoline. Yours is a vacuum.'],
      priya: ['My {part}\'s booked solid — you, though, never take a day off.', 'Time to renew the {sw} service contract — the bill alone gives me a headache.', 'Got a meeting this {part} — keep an eye on the yard for me.'],
      margaret: ['Chilly this {part}, dear — I saved you some hot coffee.', 'On a {sw} day like this, watching you work from the porch warms my heart.', 'It\'s {part} now, dear — take your time, no rush.'],
      dave: ['Great light this {part} — perfect for B-roll.', 'I\'m logging the {sw} power curve — clean data.', 'Signal\'s rock-solid this {part} — RTK fixed, full bars.'],
      henderson: ['The yard\'s at its best this {part} — the whole acreage is awake.', 'The family loves a {sw} weekend — the yard\'s the main stage.', 'A {part} lap around my lawn beats the gym.'],
      pat: ['{part} patrol — everything\'s compliant.', 'I\'ve got the {sw} ordinance highlights memorized.', '{part} patrol done — pavement\'s in good shape.']
    } },
    { id: 'snowing', when: c => c.weather === 'snow', lines: {
      gus: ['Snow! My old rig fires up on the third pull — believe it.', 'Snow like this? I clear it myself at 62 — saves a gym membership.'],
      priya: ['Snow\'s my nightmare — contract says \'within 4 hours of snowfall.\' Ha.', 'If this keeps up, my airport run is toast.'],
      margaret: ['Roads are slick, dear — watch your step out there.', 'Every snowfall I think of the night you cleared the drive till dawn. Warms me.'],
      dave: ['Big flakes — perfect to test wet-snow performance.', 'Battery sags 30% in the cold — I\'m charting it.'],
      henderson: ['The moment it stops, my driveway needs clearing — counting on you.', 'Used to dread shoveling; now I just worry the grill\'s cold.'],
      pat: ['Cleared by noon the day after snowfall — ordinance MGO 10.28.', 'I patrol harder in snow — the tickets write themselves.']
    } },
    { id: 'leaves', when: c => c.weather === 'leaf', lines: {
      gus: ['Leaves like this? I can rake three piles in an afternoon — and you?', 'In leaf season a rake is a man\'s instrument. Hmph.'],
      dave: ['Leaf density\'s ideal for testing false-detection rates.', 'First falling leaf and my time-lapse has its footage.'],
      margaret: ['Leaves coming down like rain, dear — no shame in going slow.', 'All that gold is pretty — but I can\'t clear it from this wheelchair.'],
      priya: ['Leaf cleanup\'s billed separately — infuriating, isn\'t it?', 'However deep the leaves, the crew still says \'next week.\''],
      henderson: ['All these maple leaves drift onto my lawn — such a bother.', 'Leaves left too long smother the grass — my yard\'s waiting for you.'],
      pat: ['Don\'t blow leaves into the street — phosphorus in the lake, it\'s regulated.', 'Leaf piles at the corner block sightlines — that\'s a citation by the book.']
    } },
    { id: 'module', when: c => true, lines: {
      gus: ['Switched to the {modW} head? Takes one of my old machines per job.', '{modW}? I\'ve done that with a gas engine for forty years.', 'That {modW} module of yours is so quiet it unsettles me. Hmph.'],
      priya: ['{modW}? The crew quotes that as a separate line item.', 'One machine handling {modW} on rotation — the math really adds up.', 'It does {modW} too? Email me the quote later.'],
      margaret: ['You look sharp with the {modW} on, dear.', '{modW} is hard work — pace yourself, don\'t overdo it.'],
      dave: ['I dug up the {modW} module\'s torque specs — beautiful.', 'Swapping to {modW} takes one minute — I timed it.', '{modW} runs at just 58 dB — the data\'s public.'],
      henderson: ['Fit the {modW} and come by my yard — plenty to do.', 'One machine covering {modW} all season — my estate\'s got its keeper.'],
      pat: ['Doing {modW}? Mind you don\'t cross onto the sidewalk.', '{modW} work, clean and compliant — saves me trouble.']
    } },
    { id: 'arm', when: c => c.mod === 'arm', lines: {
      gus: ['An arm for scooping dog mess? A shovel\'s faster. Hmph.', 'Watched that gripper open and close a while — hmph, not bad.'],
      dave: ['SO-101 open-source arm! I counted every link length.', '95% grab success? I\'ll run it a full hundred times.'],
      margaret: ['That little arm picking up twigs — like a good child.', 'Dear, would it pick the dead twigs by my flower bed?'],
      henderson: ['The arm fetched my son\'s toy dinosaur — a hero.', 'It handles all the yard clutter; I just man the grill.'],
      priya: ['A pick-up service? The crew doesn\'t even offer that.', 'This arm service — you can\'t buy it anywhere at any price.'],
      pat: ['Curbside clutter cleared, sidewalk open — compliant.', 'Picked up and put away — I\'ll note it in the patrol log for you.']
    } },
    { id: 'batLow', when: c => c.bat < 28 && !c.charging, lines: {
      gus: ['Still going at {bat}%? I can hear an empty tank by the engine.', '{bat}% battery? One tank runs mine all day. Hmph.'],
      priya: ['{bat}% left — don\'t quit halfway like the crew does.', '{bat}%? Go charge — efficiency first.'],
      margaret: ['Only {bat}% left, dear — head back and rest.', 'Don\'t push it — {bat}% — even machines need a break.'],
      dave: ['{bat}% hits the recharge threshold — the curve decides.', 'Voltage curve\'s down to {bat}% — time to dock.'],
      henderson: ['{bat}% — top off and come back, my yard isn\'t going anywhere.', 'Go charge first — I\'ll save the work for you.'],
      pat: ['{bat}% — just don\'t die on the sidewalk.', 'Low-battery return — yield to pedestrians, stay compliant.']
    } },
    { id: 'batFull', when: c => c.bat > 88 || c.charging, lines: {
      gus: ['Fully charged? Takes me thirty seconds to fuel up. Hmph.', 'Full charge or not, gas torque still wins.'],
      dave: ['Rolling out fully charged — the internal-resistance data should look great.', 'Charged to {bat}% — gorgeous charge curve.'],
      henderson: ['Full charge! Take my whole yard today.', 'Full battery, full send — my 3 acres love that energy.'],
      margaret: ['Well rested, good — take it slow, dear.', 'Looking energized — a joy to watch.'],
      priya: ['Full battery = full efficiency — this schedule\'s locked.', 'All charged? Then today\'s output goes on your tab.'],
      pat: ['Full-charge run — keep speed within ordinance limits.', 'Good shape or not, don\'t hog the path — the ordinance treats all equal.']
    } },
    { id: 'deer', when: c => c.ev.includes('deer'), lines: {
      gus: ['Hear the deer come watch you work? They never watch me. Hmph.', 'Deer gathering to watch? When I mow they bolt faster than anything.'],
      margaret: ['Deer coming to watch you work — what a sweet sight.', 'The deer aren\'t afraid of you, dear — means you\'re gentle.'],
      henderson: ['Deer watched the show on my lawn for two minutes — incredible.', 'Even the deer come to inspect my yard — quite the honor.'],
      dave: ['Caught the deer audience on camera — one more post.', 'Animals don\'t trip false e-stops — sensors are solid.'],
      priya: ['Deer watch for free; the crew bills you for a glance.', 'The deer are more punctual than the crew. Truly.'],
      pat: ['Deer on the road are my jurisdiction; on the lawn, let them watch.', 'Zero wildlife complaints — a point in the community\'s favor.']
    } },
    { id: 'delivery', when: c => c.ev.includes('delivery1'), lines: {
      priya: ['The delivery photo-proof trick is brilliant — a lifesaver when I travel.', 'Package delivery on record — support can\'t weasel out.'],
      dave: ['Visitor detection plus snapshot — I\'ve praised that feature in a post.', 'Courier in frame, alert in 0.8s — I measured the latency.'],
      margaret: ['With it watching the door, I fetch packages worry-free.', 'The delivery guy even waved at it — how cute.'],
      henderson: ['Packages arrive safe — zero porch thefts at my place.', 'Even my wife praises the delivery proof — the whole family\'s sold.'],
      gus: ['A robot to watch the door? My dog\'s done that for 62 years.', 'Filming the courier? He\'s just doing his job. Hmph.'],
      pat: ['Complete doorstep records — handy for settling disputes.', 'Tidy delivery logs — fewer squabbles between neighbors.']
    } },
    { id: 'night', when: c => c.ev.includes('nightwatch'), lines: {
      pat: ['I pulled that night\'s patrol log — handled by the book.', 'A noise at night and it patrols first — saves me the trip.'],
      dave: ['Night-vision signal-to-noise is decent — I grabbed a screenshot.', 'The night patrol path-planning\'s clever — I analyzed it in a post.'],
      margaret: ['Watching everyone\'s yard at midnight — thank you, dear.', 'With it on night watch, I sleep so much better.'],
      henderson: ['A noise from the garage at night — it made the trip for us.', 'A stir in the night and I needn\'t get up — it guards the yard.'],
      gus: ['Midnight patrol? A man just grabs a flashlight and goes.', 'A raccoon? One swing of my rake and it scatters.'],
      priya: ['The patrol report\'s ten times more detailed than the HOA\'s weekly.', 'Security service costs a fortune out there — wouldn\'t you say?']
    } },
    { id: 'shear', when: c => c.ev.includes('e3'), lines: {
      dave: ['Shear-pin break protection — textbook design. Posted about it.', '$25 spare, swap it yourself — perfect repairability score.'],
      gus: ['Shear pin snaps, you swap it yourself? Fine — that part\'s manly.', 'Auger jams on a rock — happens to all; keeping a spare pin is the manly part.'],
      pat: ['Breaks down without blocking the sidewalk — not bad.', 'Quick self-repair — didn\'t blow the ordinance snow-clearing window.'],
      henderson: ['Cleared a jammed rock by itself — my tools are out of a job.', 'Breaks but easy to fix — worthy of my 3 acres.'],
      margaret: ['Took a tumble and got itself back up — wonderful.', 'If something breaks, dear, say so — don\'t tough it out.'],
      priya: ['Ten-minute self-repair; the crew would take three weeks.', 'No waiting on a service slot — that\'s a huge win.']
    } },
    { id: 'gossip', when: c => true, lines: {
      gus: ['Priya\'s crew slaps it done in 61 seconds and leaves — amateurs. Hmph.', 'Dave won\'t stop about firmware, yet his rows aren\'t as straight as mine.', 'Henderson\'s slope? My old rig could climb it too — just can\'t be bothered.'],
      priya: ['Gus\'s gas engine is so loud I shut the window during meetings.', 'Dave filming you again? Have him shoot my inspection video too.', 'Margaret keeps slipping the crew cookies — too kind for her own good.'],
      margaret: ['Old Gus talks tough, but no one looks out for neighbors more.', 'Pat works hard on patrol — I often leave him coffee.', 'The Henderson kid\'s laughter at soccer — sweet to hear.'],
      dave: ['Gus\'s gas engine — I measured the decibels. Off the charts.', 'Pat\'s ordinance handbook needs an API version.', 'Priya\'s bills — give me the data and I\'ll crunch them.'],
      henderson: ['Dave\'s shot a hundred clips of my yard.', 'Margaret praises you more often than she praises my lawn.', 'Gus grumbles, but his eyes are glued to my lawn.'],
      pat: ['Gus\'s engine rides the decibel red line — I\'ll look the other way for now.', 'The Henderson lawn — the highlight of my patrol.', 'Priya\'s crew blocked the road — two entries on record.']
    } },
    { id: 'yardNeed', when: c => c.zonePct < 0.45, lines: {
      gus: ['{needW} — I\'d have fired up the old rig by now. What\'re you waiting for?', '{needW} — no slacking, young machine. Hmph.'],
      priya: ['{needW} — the crew\'s not scheduled yet; want to cover?', '{needW} — I\'ll log an efficiency point for this one.'],
      margaret: ['{needW} — no rush, dear, bit by bit.', '{needW} — you work, I\'ll watch; keep me company.'],
      dave: ['{needW} — coverage isn\'t half yet. Go.', '{needW} — perfect chance to test full-load power draw.'],
      henderson: ['{needW} — my curb appeal\'s counting on you.', '{needW} — needs to be spotless before the weekend, please.'],
      pat: ['{needW} — the ordinance deadline won\'t wait.', '{needW} — any more delay and I\'ll have to post a notice.']
    } },
    { id: 'yardDone', when: c => c.zonePct > 0.9, lines: {
      gus: ['Fine, the rows are… straight. Not that I\'m praising you.', 'Yard like this — barely a pass. Hmph.'],
      priya: ['This finish would make the crew cut their price.', 'Inspection passed — efficiency\'s in my little notebook.'],
      margaret: ['Yard all clean — brightens my whole mood.', 'You look grand with the job done, dear.'],
      dave: ['Coverage over 93% — the path map could be wallpaper.', 'Stripe parallelism this good — I have to post it.'],
      henderson: ['My yard\'s the finest on the street now.', 'Finish this patch and it\'s grill night this weekend — plenty for all.'],
      pat: ['Whole zone passes — can\'t write a single ticket.', 'With the whole street at this standard, patrol\'s a breeze.']
    } },
    { id: 'stats', when: c => c.missions >= 1, lines: {
      henderson: ['It\'s done {acres} acres — a whole summer\'s worth for me.', 'This street\'s weekends — all won back by it.'],
      priya: ['{acres} acres done — a big chunk off the service bill.', '100% uptime — steadier than any contract I\'ve signed.'],
      margaret: ['It\'s helped so many homes — like a hardworking child.', 'Everyone\'s praising it — makes me happy to hear.'],
      dave: ['{acres} acres total — I charted the data.', '100% task completion — sample size still growing.'],
      gus: ['{acres} acres? I\'ve mowed a hundred times that in my life.', 'The whole street\'s gone robot — only I stand by my old rig.'],
      pat: ['Several homes done — complaints down to zero.', '{acres} acres, all compliant — clean record.']
    } },
    { id: 'selfAct', when: c => !!c.label, lines: {
      gus: ['Can\'t you see I\'m {label}, kid? Don\'t break my rhythm.', '{label} is serious business — what would a machine know? Hmph.'],
      priya: ['I\'m {label} right now — make it quick.', '{label}\'s on my schedule — you get five minutes.'],
      margaret: ['I\'m {label} — you\'ve come at just the right time.', 'Having you here while {label} — lovely.'],
      dave: ['{label} — and logging your run data on the side.', '{label} while watching your lines — the data is soothing.'],
      henderson: ['{label} — this is the life I wanted.', 'Between {label}, a word of praise — the yard\'s easy with you around.'],
      pat: ['On duty, {label} — state your business.', '{label} is duty too — don\'t think I\'m idle.']
    } },
    { id: 'evergreen', when: c => true, lines: {
      gus: ['My wrench is my app — one turn and it works.', 'A carburetor needs no WiFi — and no subscription. Hmph.', 'One engine roar and my troubles vanish — call it gasoline meditation.'],
      priya: ['Time is money — and you save me double.', 'In my line it\'s about delivery — and you deliver beautifully.', 'Service fees rise every year — you\'re the only one who never sends a price hike.'],
      margaret: ['Granddaughter\'s coming next week — a clean yard is my pride.', 'Work\'s work, dear — but do come by for coffee.', 'Forty years teaching — I know who does honest work.'],
      dave: ['Every OTA I write a thousand-word review — old habit.', 'Centimeter-grade RTK lines — deeply satisfying to a perfectionist.', 'Monthly firmware — the machine gets smarter the longer you own it.'],
      henderson: ['Saturdays used to belong to the mower; now they belong to my son.', 'Tending 3 acres myself? That\'s ancient history.', 'The yard\'s the face, family\'s the heart — mind both.'],
      pat: ['Lawn limit is 8 inches — ordinance MGO 27.05.', 'Clear the sidewalk full-width — don\'t cut corners like the next town.', 'May is \'Low Mow May\' — I ease up on enforcement.']
    } },
    { id: 'questGus', when: c => c.quest.gus === 'done', lines: {
      gus: ['That demo strip… hmph. Fine — mowed straighter than I do.', 'After watching you work I double-oiled my old rig — out of spite.']
    } },
    { id: 'questPriya', when: c => c.quest.priya === 'done', lines: {
      priya: ['That rescue earns you high marks — and the crew a yellow card.', 'That day you didn\'t save a lawn — you saved me from a bad review.']
    } },
    { id: 'hill', when: c => c.ach.includes('hill35'), lines: {
      henderson: ['It actually climbed the 35-degree slope — I was stunned.', 'That back slope stranded a wheeled one for three months; it cleared it in one pass.'],
      gus: ['Climb a 35-degree slope? Fine — nimbler than my old rig.', 'My old rig went up that slope once… and came down rolling.'],
      dave: ['35-degree climb test passed — perfect attitude data.', 'For slope traction, tracks are simply the answer.'],
      pat: ['Careful on the slope — an accident means paperwork for me.', 'Compliant work on a 35-degree slope — first I\'ve seen it.'],
      margaret: ['Climbing a slope that steep — do be careful.', 'Slow down on the slope, dear — it makes me nervous just watching.'],
      priya: ['A 35-degree slope? The crew won\'t even quote it.', 'No slope surcharge — another line saved on the bill.']
    } }
  ];

  function renderLine(tpl, c) {
    return tpl.replace('{part}', c.part).replace('{sw}', c.sw).replace('{modW}', c.modW)
      .replace('{bat}', c.bat).replace('{name}', c.name).replace('{acres}', c.acres)
      .replace('{needW}', c.needW).replace('{label}', c.label);
  }
  window.genDialogue = function (k) {
    try {
      if (!OPEN[k]) return null;
      const c = dlgCtx(k);
      if (!c.ok) return null;
      const hist = DLG_HIST[k] = DLG_HIST[k] || { ring: [], lastTopic: '' };
      const avail = [];
      for (const t of TOPICS) { if (t.lines[k] && t.when(c)) avail.push(t); }
      if (!avail.length) return null;
      for (let att = 0; att < 26; att++) {
        const topic = pick(avail);
        if (avail.length > 2 && topic.id === hist.lastTopic && att < 18) continue;
        const body = renderLine(pick(topic.lines[k]), c);
        let line = body;
        const useOpen = Math.random() < 0.6, useClose = Math.random() < 0.5;
        if (useOpen) line = pick(OPEN[k]) + line;
        if (useClose) line = line + (/[.!?…]$/.test(line) ? '' : '.') + pick(CLOSE[k]);
        else if (!/[.!?…]$/.test(line)) line += '.';
        if (chLen(line) > 110) {
          line = body + (/[.!?…]$/.test(body) ? '' : '.');
          if (chLen(line) > 110) continue;
        }
        if (hist.ring.includes(line)) continue;
        hist.ring.push(line);
        if (hist.ring.length > HIST_N) hist.ring.shift();
        hist.lastTopic = topic.id;
        return line;
      }
      return null; // hand back to the static pool as a fallback
    } catch (e) {
      return null;
    }
  };

  /* Debug / self-test helpers */
  LIFE.debug = {
    setHour(h) { LIFE.time.minutes = ((h % 24) + 24) % 24 * 60; },
    teleport(k, x, z) { const p = LIFE.npcs[k]; if (p) { p.x = x; p.z = z; p.path = null; p.phase = 'idle'; if (p.hidden) hideNpc(p, false); setPublicPos(p); } },
    state(k) { const p = LIFE.npcs[k]; return p ? { x: +p.x.toFixed(1), z: +p.z.toFixed(1), hidden: p.hidden, phase: p.phase, label: p.label, visited: p.visited.slice(), maxStill: +p.maxStillMin.toFixed(0), pathLen: +p.pathLen.toFixed(0) } : null; }
  };
})();
