'use strict';
/* =========================================================
   game_time.js — world time · day/night lighting · automatic season progression · growth engine
   "Yarbo · Backyard Free Time" v3.0 — Agent B (new file only; does not modify existing files)

   Contract (WORLD_V3_SPEC "global contract"):
   - window.TIME = { day:≥1, minutes:0..1439, hour, worldScale:1|10|20, season }
   - 1 real second = 1 game minute × worldScale
   - Main-loop hook (added by Agent D inside game_b frame()):
       window.tickTime && tickTime(dt);   // dt = real seconds
   - Lighting is left completely untouched during the SAM night patrol (nw active)
   - During missionActive (story mission): pause automatic season progression and growth rollback
   - Fast-forward only speeds up world time / growth / schedules, not the robot physics
   ========================================================= */
(function () {

  /* ---------- Safety check: disable safely when key globals are missing ---------- */
  const OK = typeof THREE !== 'undefined'
    && typeof seasonReg !== 'undefined'
    && typeof sun !== 'undefined'
    && typeof hemi !== 'undefined'
    && typeof skyUniforms !== 'undefined'
    && typeof sunOffset !== 'undefined'
    && typeof scene !== 'undefined'
    && typeof ccol === 'function';
  if (!OK) {
    console.warn('[game_time] Missing required globals (seasonReg/sun/hemi/skyUniforms…); time system disabled');
    window.tickTime = function () {};
    window.TIME = { day: 1, minutes: 540, hour: 9, worldScale: 1, season: 'summer' };
    return;
  }

  /* ---------- Small helpers (reuse game_a's if present, otherwise built-in) ---------- */
  const _clamp = (typeof clamp === 'function') ? clamp : (v, a, b) => v < a ? a : v > b ? b : v;
  const _lerp = (typeof lerp === 'function') ? lerp : (a, b, t) => a + (b - a) * t;
  const _sm01 = (typeof sm01 === 'function') ? sm01 : t => { t = _clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const _TAU = (typeof TAU !== 'undefined') ? TAU : Math.PI * 2;

  /* ---------- Live global reads (let/const global lexical bindings must be fetched lazily) ---------- */
  function curSeason() { return (typeof seasonName !== 'undefined') ? seasonName : 'summer'; }
  function gamePhase() { return (typeof phase !== 'undefined') ? phase : 'roam'; }
  function seasonTweenOn() { return (typeof seasonTween !== 'undefined') && !!seasonTween; }
  function nwActive() {
    const n = (typeof nw !== 'undefined') ? nw : window.nw;
    return !!(n && (n.active || (n.phase && n.phase !== 'off')));
  }
  function missionish() {
    if (window.missionActive === true) return true;           // v3: authoritative flag maintained by D
    const m = (typeof mission !== 'undefined') ? mission : null;      // v2 fallback: mission in progress
    const dq = (typeof dlgQueue !== 'undefined') ? dlgQueue : null;   // in dialogue
    const pf = (typeof pendingFinish !== 'undefined') ? pendingFinish : null; // waiting on sunrise settlement
    return !!(m || dq || pf);
  }

  const KEYS = (typeof SEASON_KEYS !== 'undefined') ? SEASON_KEYS.slice() : ['summer', 'autumn', 'winter', 'sunrise'];
  const SNOWYK = (typeof SNOWY !== 'undefined') ? SNOWY : { winter: true, sunrise: true };

  /* ---------- Time core ---------- */
  const DAY_MIN = 1440, START_MIN = 9 * 60;
  const SR = 360, SS = 1200;                 // sunrise 06:00 / sunset 20:00 (game minutes)
  const SEASON_DAYS = 2;                     // 1 season = 2 game days
  const REGROW_MIN = 36 * 60;                // grass fully grows back in ~36 game hours
  const LEAF_MIN = 24 * 60;                  // blown areas re-accumulate leaves in ~24 game hours
  const SNOW_RECOVER_H = 1.2;                // cleared driveway is re-covered after 1.2h of snowfall

  const T = { day: 1, min: START_MIN, ws: 1 };
  /* Save restore (self-contained: hooks straight into the existing save system, no change to game_b) */
  try {
    if (typeof save !== 'undefined' && save && save.time && save.time.day >= 1) {
      T.day = Math.max(1, save.time.day | 0);
      T.min = _clamp(+save.time.minutes || START_MIN, 0, DAY_MIN - 0.01);
      T.ws = [1, 10, 20].indexOf(save.time.worldScale) >= 0 ? save.time.worldScale : 1;
    }
  } catch (e) {}

  const TIME = { day: T.day, minutes: Math.floor(T.min), hour: Math.floor(T.min / 60), worldScale: T.ws, season: curSeason() };
  window.TIME = TIME;

  let lastPersistHour = -1;
  function persistTime(force) {
    try {
      if (typeof save === 'undefined' || typeof persist !== 'function') return;
      const h = T.day * 24 + Math.floor(T.min / 60);
      if (!force && h === lastPersistHour) return;
      lastPersistHour = h;
      save.time = { day: T.day, minutes: Math.floor(T.min), worldScale: T.ws };
      persist();
    } catch (e) {}
  }

  /* ---------- Automatic season progression (anchor-based: after a story season switch, resume rotation from the new season) ---------- */
  let anchor = { day: T.day, idx: Math.max(0, KEYS.indexOf(curSeason())) };
  let lastSeenSeason = curSeason();
  let mySetPending = null;

  function expectedSeason() {
    const steps = Math.floor((T.day - anchor.day) / SEASON_DAYS);
    const n = KEYS.length;
    return KEYS[(anchor.idx + (steps % n) + n) % n];
  }
  function setSeasonAuto(name, dur) {
    if (typeof setSeason !== 'function') return;
    const prev = curSeason();
    mySetPending = name;
    try { setSeason(name, dur); } catch (e) {}
    seasonSideFx(name, prev);
    lastSeenSeason = curSeason();
  }
  function tickSeasonAuto() {
    const cur = curSeason();
    if (cur !== lastSeenSeason) {
      // An external caller (story setSeason) changed the season -> re-anchor the calendar and resume from the current season
      if (cur !== mySetPending) anchor = { day: T.day, idx: Math.max(0, KEYS.indexOf(cur)) };
      lastSeenSeason = cur;
      mySetPending = null;
    }
    if (missionish() || nwActive()) return;   // pause auto progression during a story mission / night patrol
    if (seasonTweenOn()) return;              // a transition is running, don't stack another
    const want = expectedSeason();
    if (want && want !== cur) setSeasonAuto(want, 7);
  }
  /* Cross-season side effects (only triggered on auto progression; story season switches are managed by the story itself) */
  function seasonSideFx(name, prev) {
    try {
      if (name === 'winter') {
        if (typeof snowLawns === 'function') snowLawns();     // blanket the lawns with snow
        if (snowCtl) {                                        // first snow: a 3-hour snowfall 30 minutes into winter
          snowCtl.winDay = T.day;
          snowCtl.windows = [{ s: Math.min(DAY_MIN - 200, T.min + 30), e: Math.min(DAY_MIN, T.min + 30 + 180) }];
        }
      }
      if (name === 'autumn' && leafCtl) leafCtl.level = Math.max(leafCtl.level, 0.06);
      if (name === 'summer') {
        // spring returns: lawns fully grown, leaves cleared, driveway snow-free; reset the coverage grids in sync
        if (mowCtl) mowCtl.zone.reset();
        if (leafCtl) { leafCtl.zone.reset(); leafCtl.level = 0; }
        if (snowCtl) snowCtl.zone.repaintBase();
      }
      if (prev === 'winter' && name !== 'winter') tryWeather('none');
    } catch (e) {}
  }

  /* ---------- Clock chip (built dynamically, no change to head.html; styled to match the existing .chip) ---------- */
  const ICONS = { summer: '☀', autumn: '🍂', winter: '❄', sunrise: '🌅' };
  let chipEl = null, chipTime = null, chipIcon = null, chipSpd = null, lastChipKey = '';
  function buildChip() {
    if (chipEl || !document.body) return;
    chipEl = document.createElement('div');
    chipEl.id = 'timeChip';
    chipEl.className = 'chip';
    chipEl.style.cssText = 'display:inline-flex;align-items:center;gap:7px;background:rgba(15,19,11,.84);'
      + 'border:1px solid rgba(244,241,228,.14);border-radius:9px;padding:7px 12px;font-size:12.5px;color:#F4F1E4;'
      + 'cursor:pointer;user-select:none;-webkit-user-select:none;pointer-events:auto';
    chipEl.title = 'World clock — click or press T to cycle speed 1×→10×→20× (speeds up time & growth only, not the robot)';
    chipEl.innerHTML = '<span id="timeIcon">☀</span>'
      + '<b id="timeVal" style="font-family:\'SF Mono\',ui-monospace,Menlo,Consolas,monospace;'
      + 'font-variant-numeric:tabular-nums;color:#FFD34D;font-weight:600">Day 1 · 09:00</b>'
      + '<span id="timeSpd" style="font-size:11px;color:#B9B4A2">1×</span>';
    chipEl.addEventListener('click', cycleScale);
    const tr = document.getElementById('topRight');
    if (tr) tr.insertBefore(chipEl, tr.firstChild);
    else {
      chipEl.style.position = 'fixed'; chipEl.style.top = '18px'; chipEl.style.right = '18px'; chipEl.style.zIndex = '25';
      document.body.appendChild(chipEl);
    }
    chipTime = document.getElementById('timeVal');
    chipIcon = document.getElementById('timeIcon');
    chipSpd = document.getElementById('timeSpd');
    refreshChip(false, false);
  }
  function cycleScale() {
    T.ws = T.ws === 1 ? 10 : T.ws === 10 ? 20 : 1;
    TIME.worldScale = T.ws;
    lastChipKey = '';
    refreshChip(!!(snowCtl && snowCtl.falling), isNightNow());
    if (typeof toast === 'function') {
      try {
        toast(T.ws === 1 ? '🕰 World time back to 1× — real-time'
          : '⏩ World time ' + T.ws + '× — day/night & growth sped up, robot speed unchanged');
      } catch (e) {}
    }
    persistTime(true);
  }
  addEventListener('keydown', function (e) {
    if (e.repeat) return;
    const tg = e.target;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA')) return;
    if ((e.key || '').toLowerCase() === 't') cycleScale();
  });
  function isNightNow() { return T.min < SR - 30 || T.min > SS + 30; }
  function refreshChip(snowing, night) {
    if (!chipEl) return;
    const mi = Math.floor(T.min);
    const hh = String((mi / 60) | 0).padStart(2, '0');
    const mm = String(mi % 60).padStart(2, '0');
    const icon = night ? '🌙' : (snowing ? '🌨' : (ICONS[curSeason()] || '☀'));
    const key = T.day + '|' + hh + mm + '|' + icon + '|' + T.ws;
    if (key === lastChipKey) return;
    lastChipKey = key;
    chipTime.textContent = 'Day ' + T.day + ' · ' + hh + ':' + mm;
    chipIcon.textContent = icon;
    chipSpd.textContent = T.ws + '×';
    chipSpd.style.color = T.ws > 1 ? '#FFD34D' : '#B9B4A2';
  }

  /* ---------- Day/night lighting: modulate by time of day using the season table (seasonReg) as the "noon baseline" ---------- */
  function findReg(o, p) {
    for (let i = 0; i < seasonReg.length; i++) { const e = seasonReg[i]; if (e.o === o && e.p === p) return e; }
    return null;
  }
  const _stars = (typeof starMat !== 'undefined') ? starMat : null;
  const _moonM = (typeof moon !== 'undefined' && moon.material) ? moon.material : null;
  const _glowM = (typeof sunGlow !== 'undefined' && sunGlow.material) ? sunGlow.material : null;
  const H = {
    sunI: findReg(sun, 'intensity'), sunC: findReg(sun, 'color'), off: findReg(sunOffset, 'v'),
    hemiI: findReg(hemi, 'intensity'), hemiC: findReg(hemi, 'color'), hemiG: findReg(hemi, 'groundColor'),
    bg: findReg(scene, 'background'),
    fogC: scene.fog ? findReg(scene.fog, 'color') : null,
    fogN: scene.fog ? findReg(scene.fog, 'near') : null,
    fogF: scene.fog ? findReg(scene.fog, 'far') : null,
    skyT: findReg(skyUniforms.top, 'value'), skyB: findReg(skyUniforms.bottom, 'value'),
    star: _stars ? findReg(_stars, 'opacity') : null,
    moon: _moonM ? findReg(_moonM, 'opacity') : null,
    glow: _glowM ? findReg(_glowM, 'opacity') : null
  };
  function pick(entry, k, fb) { return (entry && entry[k] && entry[k].isColor) ? entry[k].clone() : ccol(fb); }
  function num(e, sn) { const v = e ? e[sn] : undefined; return typeof v === 'number' ? v : (e && typeof e.summer === 'number' ? e.summer : 0); }
  function col(e, sn) { return (e && e[sn] && e[sn].isColor) ? e[sn] : (e ? e.summer : null); }

  /* Night baseline: borrow the season table's authored winter palette directly (winter is one long night) */
  const CN = {
    skyT: pick(H.skyT, 'winter', 0x101c33), skyB: pick(H.skyB, 'winter', 0x51637d),
    bg: pick(H.bg, 'winter', 0x27354f), fog: pick(H.fogC, 'winter', 0x41536b),
    sunC: pick(H.sunC, 'winter', 0x93a9d4),
    hemiC: pick(H.hemiC, 'winter', 0x8fa5c8), hemiG: pick(H.hemiG, 'winter', 0x4a5666)
  };
  /* Dawn/dusk warm tones: borrow the season table's authored sunrise palette */
  const CD = {
    skyT: pick(H.skyT, 'sunrise', 0xe07840), skyB: pick(H.skyB, 'sunrise', 0xffd9a0),
    bg: pick(H.bg, 'sunrise', 0xf5a86a), fog: pick(H.fogC, 'sunrise', 0xf7c390),
    sunC: pick(H.sunC, 'sunrise', 0xffbe82)
  };
  /* Winter daytime (the season table's winter = authored night scene, so give winter daytime its own clear snowy-field look) */
  const WD = {
    skyT: ccol(0x86a8cf), skyB: ccol(0xdfe9f2), bg: ccol(0xa9c4dc), fog: ccol(0xc2d3e1),
    sunC: ccol(0xeaf1fb), sunI: 0.95, hemiI: 0.62, fogN: 170, fogF: 520, glow: 0.3
  };
  /* "Lamps" that auto-light at night: emissive/glow entries whose winter value is clearly higher than summer in the season table */
  const lampSkip = [];
  if (_stars) lampSkip.push(_stars);
  if (_moonM) lampSkip.push(_moonM);
  if (_glowM) lampSkip.push(_glowM);
  const lamps = seasonReg.filter(function (e) {
    return e.kind === 'num' && (e.p === 'emissiveIntensity' || e.p === 'opacity')
      && lampSkip.indexOf(e.o) < 0
      && typeof e.winter === 'number' && typeof e.summer === 'number'
      && e.winter > e.summer + 0.05;
  });

  const _c1 = new THREE.Color(), _v1 = new THREE.Vector3();
  let ovOpacity = 0, prevNw = false;

  function driveLight(dt) {
    if (nwActive()) { prevNw = true; return; }        // SAM night patrol: leave lighting completely untouched
    if (prevNw) {                                     // night patrol ended: clear our overlay's inline opacity
      prevNw = false;
      const el = document.getElementById('nightOv');
      if (el) el.style.opacity = '';
      ovOpacity = 0;
    }
    const mi = missionish();
    if (mi && seasonTweenOn()) return;                // story season transition in progress: let the authored tween own the screen

    const sn = curSeason();
    const m = T.min;
    let dayF, dawnF;
    if (mi) { dayF = 1; dawnF = 0; }                  // during a mission: target = authored season baseline (smooth release)
    else {
      dayF = _sm01((m - (SR - 30)) / 60) * (1 - _sm01((m - (SS - 30)) / 60));
      dawnF = _clamp(_sm01(1 - Math.abs(m - SR) / 70) + _sm01(1 - Math.abs(m - SS) / 70), 0, 1);
    }
    const nightF = 1 - dayF;
    const useWD = !mi && sn === 'winter';
    const k = 1 - Math.pow(0.05, dt);                 // ~1s smooth approach

    /* Sun intensity and color temperature */
    if (H.sunI) {
      const dayI = useWD ? WD.sunI : num(H.sunI, sn);
      const tI = mi ? num(H.sunI, sn) : _lerp(0.1, dayI, dayF) * (1 - 0.2 * dawnF);
      sun.intensity += (tI - sun.intensity) * k;
    }
    if (H.sunC && col(H.sunC, sn)) {
      _c1.copy(useWD ? WD.sunC : col(H.sunC, sn));
      if (!mi) { _c1.lerp(CD.sunC, dawnF * 0.75); _c1.lerp(CN.sunC, nightF); }
      sun.color.lerp(_c1, k);
    }
    /* Sun direction: sunrise east (+x) -> high at noon -> sunset west (−x) */
    if (H.off) {
      const bv = H.off[sn] || H.off.summer;
      if (bv && bv.isVector3) {
        const horiz = Math.max(60, Math.hypot(bv.x, bv.z));
        if (mi) _v1.copy(bv);
        else if (dayF <= 0.02) _v1.set(-horiz * 0.35, Math.max(46, bv.y * 0.55), -(bv.z || 40)); // night: parked low
        else {
          const dayT = _clamp((m - SR) / (SS - SR), 0, 1);
          const ang = Math.PI * dayT;
          _v1.set(Math.cos(ang) * horiz,
            Math.max(26, Math.sin(ang) * bv.y * (useWD ? 0.8 : 1)),
            Math.sin(ang) * horiz * 0.35 + bv.z * 0.4);
        }
        sunOffset.v.lerp(_v1, k);
      }
    }
    /* Hemisphere light */
    if (H.hemiI) {
      const base = num(H.hemiI, sn);
      const dayI = useWD ? WD.hemiI : base;
      const tI = mi ? base : _lerp(base * 0.45, dayI, dayF);
      hemi.intensity += (tI - hemi.intensity) * k;
    }
    if (H.hemiC && col(H.hemiC, sn)) {
      _c1.copy(col(H.hemiC, sn)); if (!mi) _c1.lerp(CN.hemiC, nightF * 0.85);
      hemi.color.lerp(_c1, k);
    }
    if (H.hemiG && col(H.hemiG, sn)) {
      _c1.copy(col(H.hemiG, sn)); if (!mi) _c1.lerp(CN.hemiG, nightF * 0.85);
      hemi.groundColor.lerp(_c1, k);
    }
    /* Sky dome / background / fog */
    if (H.skyT && col(H.skyT, sn)) {
      _c1.copy(useWD ? WD.skyT : col(H.skyT, sn));
      if (!mi) { _c1.lerp(CN.skyT, nightF); _c1.lerp(CD.skyT, dawnF * 0.85); }
      skyUniforms.top.value.lerp(_c1, k);
    }
    if (H.skyB && col(H.skyB, sn)) {
      _c1.copy(useWD ? WD.skyB : col(H.skyB, sn));
      if (!mi) { _c1.lerp(CN.skyB, nightF); _c1.lerp(CD.skyB, dawnF * 0.9); }
      skyUniforms.bottom.value.lerp(_c1, k);
    }
    if (H.bg && col(H.bg, sn) && scene.background && scene.background.isColor) {
      _c1.copy(useWD ? WD.bg : col(H.bg, sn));
      if (!mi) { _c1.lerp(CN.bg, nightF); _c1.lerp(CD.bg, dawnF * 0.5); }
      scene.background.lerp(_c1, k);
    }
    if (scene.fog) {
      if (H.fogC && col(H.fogC, sn)) {
        _c1.copy(useWD ? WD.fog : col(H.fogC, sn));
        if (!mi) { _c1.lerp(CN.fog, nightF); _c1.lerp(CD.fog, dawnF * 0.5); }
        scene.fog.color.lerp(_c1, k);
      }
      if (H.fogN) {
        const b = useWD ? WD.fogN : num(H.fogN, sn);
        const t = mi ? num(H.fogN, sn) : b * (1 - 0.38 * nightF);
        scene.fog.near += (t - scene.fog.near) * k;
      }
      if (H.fogF) {
        const b = useWD ? WD.fogF : num(H.fogF, sn);
        const t = mi ? num(H.fogF, sn) : b * (1 - 0.38 * nightF);
        scene.fog.far += (t - scene.fog.far) * k;
      }
    }
    /* Stars, moon and sun glow */
    if (H.star && _stars) {
      const dayV = useWD ? 0 : num(H.star, sn);
      const t = mi ? num(H.star, sn) : _lerp(dayV, 0.9, Math.pow(nightF, 1.3));
      _stars.opacity += (t - _stars.opacity) * k;
    }
    if (H.moon && _moonM) {
      const dayV = useWD ? 0 : num(H.moon, sn);
      const t = mi ? num(H.moon, sn) : _lerp(dayV, 0.95, Math.pow(nightF, 1.2));
      _moonM.opacity += (t - _moonM.opacity) * k;
    }
    if (H.glow && _glowM) {
      const dayV = useWD ? WD.glow : num(H.glow, sn);
      const t = mi ? num(H.glow, sn) : _clamp(_lerp(dayV, 0, nightF) + dawnF * 0.35, 0, 1);
      _glowM.opacity += (t - _glowM.opacity) * k;
    }
    /* Lamps that auto-light at night (street lights / window lights / porch lights / vehicle lights) */
    for (let i = 0; i < lamps.length; i++) {
      const e = lamps[i];
      const b = num(e, sn);
      const t = mi ? b : Math.max(b, (e.winter || 0) * _sm01(nightF));
      e.o[e.p] += (t - e.o[e.p]) * k;
    }
    /* Nightfall overlay (reuses head.html's #nightOv; night patrol takes priority) */
    const ov = document.getElementById('nightOv');
    if (ov) {
      const t = mi ? 0 : 0.8 * _sm01(nightF);
      ovOpacity += (t - ovOpacity) * k;
      if (ovOpacity < 0.03) { ov.classList.add('hidden'); ov.style.opacity = ''; }
      else { ov.classList.remove('hidden'); ov.style.opacity = ovOpacity.toFixed(3); }
    }
  }

  /* ---------- Growth engine (coverage-grid timestamp lazy invalidation + throttled redraw) ---------- */
  function mkCtl(zone) {
    if (!zone || !zone.grid || !zone.ctx) return null;
    return {
      zone: zone,
      prev: new Uint8Array(zone.grid),
      age: new Float32Array(zone.grid.length),
      stage: new Uint8Array(zone.grid.length)
    };
  }
  const mowCtl = mkCtl(typeof zoneMow !== 'undefined' ? zoneMow : null);
  const leafCtl = mkCtl(typeof zoneLeaf !== 'undefined' ? zoneLeaf : null);
  if (leafCtl) leafCtl.level = 0;
  const snowCtl = (function () {
    const c = mkCtl(typeof zoneSnow !== 'undefined' ? zoneSnow : null);
    if (c) {
      c.S = 0;                                     // cumulative snowfall (game hours)
      c.clearS = new Float32Array(c.zone.grid.length).fill(-1); // the S value at the time each cell was cleared
      c.windows = []; c.winDay = 0; c.falling = false;
    }
    return c;
  })();

  function diffZone(c, onStamp, onClear) {
    const g = c.zone.grid, p = c.prev;
    for (let i = 0; i < g.length; i++) {
      if (g[i] === p[i]) continue;
      if (g[i] === 2) onStamp(i); else onClear(i);
      p[i] = g[i];
    }
  }
  function cellRect(zone, i) {
    const gx = i % zone.gw, gz = (i / zone.gw) | 0;
    const px = gx * zone.cell / zone.w * zone.res, pz = gz * zone.cell / zone.d * zone.res;
    return [px - 0.6, pz - 0.6, zone.cell / zone.w * zone.res + 1.2, zone.cell / zone.d * zone.res + 1.2];
  }
  function withClip(zone, fn) {
    const ctx = zone.ctx;
    if (zone.clip) {
      ctx.save(); ctx.beginPath();
      zone.clip(ctx, function (x, z) { return zone.toPx(x, z); });
      ctx.clip(zone.clipRule || 'nonzero');
      fn(ctx); ctx.restore();
    } else fn(ctx);
    ctx.globalAlpha = 1;
  }

  /* Grass regrowth: 36 game hours; at 55% half-grown (transition color), at 100% restored to un-mowed + dark mottling */
  function growMow(dtMin) {
    if (!mowCtl) return;
    diffZone(mowCtl,
      function (i) { mowCtl.age[i] = 0; mowCtl.stage[i] = 0; },
      function (i) { mowCtl.age[i] = 0; mowCtl.stage[i] = 0; });
    if (missionish()) return;                 // no regrowth during a story / free mission (avoid frustration)
    if (SNOWYK[curSeason()]) return;          // grass doesn't grow under snow (and don't paint green over the snow surface)
    if (dtMin <= 0) return;
    const z = mowCtl.zone, g = z.grid;
    const half = [], full = [];
    for (let i = 0; i < g.length; i++) {
      if (g[i] !== 2) continue;
      const a = (mowCtl.age[i] += dtMin);
      if (a >= REGROW_MIN) { if (full.length < 520) full.push(i); }
      else if (a >= REGROW_MIN * 0.55 && mowCtl.stage[i] === 0) { if (half.length < 520) half.push(i); }
    }
    if (!half.length && !full.length) return;
    withClip(z, function (ctx) {
      ctx.fillStyle = '#74a44a';               // half-grown: between post-mow bright green and dark green
      ctx.globalAlpha = 0.6;
      for (let j = 0; j < half.length; j++) {
        const i = half[j]; mowCtl.stage[i] = 1;
        const r = cellRect(z, i); ctx.fillRect(r[0], r[1], r[2], r[3]);
      }
      ctx.globalAlpha = 1;
      for (let j = 0; j < full.length; j++) {  // fully regrown: dark tall grass + light mottling
        const i = full[j];
        const r = cellRect(z, i);
        ctx.fillStyle = '#699a3f'; ctx.fillRect(r[0], r[1], r[2], r[3]);
        ctx.fillStyle = '#5e8c39';
        for (let s = 0; s < 3; s++) {
          ctx.globalAlpha = 0.18 + Math.random() * 0.2;
          ctx.fillRect(r[0] + Math.random() * r[2], r[1] + Math.random() * r[3], 2 + Math.random() * 4, 2 + Math.random() * 4);
        }
        ctx.globalAlpha = 1;
        g[i] = 1; mowCtl.prev[i] = 1; mowCtl.age[i] = 0; mowCtl.stage[i] = 0;
        z.done = Math.max(0, z.done - 1);
      }
    });
    z.tex.needsUpdate = true;
  }

  /* Fallen leaves: in autumn, uncleared areas darken over time; blown areas fill back up after 24 game hours */
  function growLeaf(dtMin) {
    if (!leafCtl) return;
    diffZone(leafCtl,
      function (i) { leafCtl.age[i] = 0; },
      function (i) { leafCtl.age[i] = 0; });
    if (missionish()) return;
    if (curSeason() !== 'autumn' || dtMin <= 0) return;
    const z = leafCtl.zone, g = z.grid;
    for (let i = 0; i < g.length; i++) {
      if (g[i] !== 2) continue;
      if ((leafCtl.age[i] += dtMin) >= LEAF_MIN) {
        g[i] = 1; leafCtl.prev[i] = 1; leafCtl.age[i] = 0;
        z.done = Math.max(0, z.done - 1);
      }
    }
    const dtH = dtMin / 60;
    leafCtl.level = Math.min(1, leafCtl.level + dtH / 24);
    let n = Math.min(360, Math.round(2600 * dtH / 24));
    if (n <= 0) return;
    const elig = [];                            // [cellIdx, color maturity]
    for (let i = 0; i < g.length; i++) {
      if (g[i] === 1) elig.push([i, 1]);
      else if (g[i] === 2 && leafCtl.age[i] > 90) elig.push([i, Math.min(1, leafCtl.age[i] / LEAF_MIN)]);
    }
    if (!elig.length) return;
    const cols = ['#c46a24', '#b3491f', '#d29a2b', '#9c6b1e', '#c9812d'];
    withClip(z, function (ctx) {
      for (; n > 0; n--) {
        const pickE = elig[(Math.random() * elig.length) | 0];
        const r = cellRect(z, pickE[0]);
        const x = r[0] + Math.random() * r[2], y = r[1] + Math.random() * r[3];
        ctx.fillStyle = cols[(Math.random() * cols.length) | 0];
        ctx.globalAlpha = (0.3 + Math.random() * 0.5) * pickE[1];
        ctx.save(); ctx.translate(x, y); ctx.rotate(Math.random() * _TAU);
        ctx.beginPath(); ctx.ellipse(0, 0, 2.5 + Math.random() * 3, 1.6 + Math.random() * 1.6, 0, 0, _TAU); ctx.fill();
        ctx.restore();
      }
    });
    z.tex.needsUpdate = true;
  }

  /* Snow accumulation: in winter, 1-2 random snowfall windows per day (2-4 game hours); during snowfall the whole driveway whitens and cleared sections get re-covered */
  function ensureSnowWindows() {
    if (!snowCtl || snowCtl.winDay === T.day) return;
    snowCtl.winDay = T.day;
    snowCtl.windows = [];
    const n = 1 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const len = (2 + Math.random() * 2) * 60;
      const s = Math.random() * (DAY_MIN - len);
      snowCtl.windows.push({ s: s, e: s + len });
    }
  }
  function growSnow(dtMin) {
    if (!snowCtl) return;
    diffZone(snowCtl,
      function (i) { snowCtl.clearS[i] = snowCtl.S; },
      function (i) { snowCtl.clearS[i] = -1; });
    snowCtl.falling = false;
    if (curSeason() !== 'winter') return;
    ensureSnowWindows();
    for (let i = 0; i < snowCtl.windows.length; i++) {
      const w = snowCtl.windows[i];
      if (T.min >= w.s && T.min < w.e) { snowCtl.falling = true; break; }
    }
    tryWeather(snowCtl.falling ? 'snow' : 'none');   // particles follow the snowfall windows (free-roam only)
    if (missionish() || dtMin <= 0) return;          // authored mission pacing takes priority, don't stack
    if (!snowCtl.falling) return;
    const dtH = dtMin / 60;
    snowCtl.S += dtH;
    const z = snowCtl.zone;
    withClip(z, function (ctx) {                     // semi-transparent white overlay layer: repeated passes = accumulation
      ctx.fillStyle = '#eef3f8';
      ctx.globalAlpha = _clamp(dtH / 2.5, 0.05, 0.85);
      ctx.fillRect(0, 0, z.res, z.res);
      ctx.fillStyle = '#dde6ef';
      for (let i = 0; i < 30; i++) {
        ctx.globalAlpha = 0.15 + Math.random() * 0.25;
        ctx.fillRect(Math.random() * z.res, Math.random() * z.res, 3, 3);
      }
    });
    z.tex.needsUpdate = true;
    const g = z.grid;                                // coverage check: if cumulative snowfall since clearing > 1.2h -> mark as uncleared again
    for (let i = 0; i < g.length; i++) {
      if (g[i] === 2 && snowCtl.clearS[i] >= 0 && snowCtl.S - snowCtl.clearS[i] > SNOW_RECOVER_H) {
        g[i] = 1; snowCtl.prev[i] = 1; snowCtl.clearS[i] = -1;
        z.done = Math.max(0, z.done - 1);
      }
    }
  }
  function tryWeather(mode) {
    if (typeof setWeather !== 'function' || typeof weatherState === 'undefined') return;
    if (missionish() || nwActive() || gamePhase() !== 'roam') return;
    if (mode === 'snow' && curSeason() !== 'winter') return;
    if (weatherState.mode === mode) return;
    if (mode === 'none' && weatherState.mode !== 'snow') return; // only mediate between none <-> snow
    try { setWeather(mode); } catch (e) {}
  }

  /* Growth master control: scan once every ≥2 real seconds; time delta uses the world clock (supports jumps) */
  let scanAccum = 0, lastAbsMin = null;
  function tickGrowth(dt) {
    scanAccum += dt;
    if (scanAccum < 2) return;
    scanAccum = 0;
    const abs = (T.day - 1) * DAY_MIN + T.min;
    if (lastAbsMin === null) lastAbsMin = abs;
    let dtMin = abs - lastAbsMin;
    lastAbsMin = abs;
    if (!(dtMin >= 0)) dtMin = 0;
    if (dtMin > 4320) dtMin = 4320;
    try { growMow(dtMin); } catch (e) {}
    try { growLeaf(dtMin); } catch (e) {}
    try { growSnow(dtMin); } catch (e) {}
  }

  /* ---------- Main entry: called (guarded) from the game_b main loop ---------- */
  function tickTime(dt) {
    if (!(dt > 0)) dt = 0;
    if (!chipEl) buildChip();
    if (gamePhase() === 'intro') { refreshChip(false, false); return; }  // intro screen: clock on standby

    T.min += dt * T.ws;                       // 1 real second = 1 game minute × worldScale
    while (T.min >= DAY_MIN) { T.min -= DAY_MIN; T.day++; }

    TIME.day = T.day;
    TIME.minutes = Math.floor(T.min);
    TIME.hour = (T.min / 60) | 0;
    TIME.worldScale = T.ws;
    TIME.season = curSeason();

    tickSeasonAuto();
    try { driveLight(dt); } catch (e) {}
    tickGrowth(dt);
    refreshChip(!!(snowCtl && snowCtl.falling), !missionish() && isNightNow());
    persistTime(false);
  }
  window.tickTime = tickTime;

  /* ---------- Debug / self-test interface (no UI, no impact on the player) ---------- */
  window.__timeDebug = {
    state: function () {
      return {
        day: T.day, min: +T.min.toFixed(2), ws: T.ws, season: curSeason(),
        leafLevel: leafCtl ? +leafCtl.level.toFixed(3) : 0,
        snowS: snowCtl ? +snowCtl.S.toFixed(2) : 0,
        falling: !!(snowCtl && snowCtl.falling),
        anchorDay: anchor.day, anchorIdx: anchor.idx
      };
    },
    set: function (day, minutes) {
      T.day = Math.max(1, day | 0);
      T.min = _clamp(+minutes || 0, 0, DAY_MIN - 0.01);
      TIME.day = T.day; TIME.minutes = Math.floor(T.min); TIME.hour = (T.min / 60) | 0;
    },
    setSeasonNow: function (name) {
      if (KEYS.indexOf(name) < 0) return;
      setSeasonAuto(name, 0.01);
      anchor = { day: T.day, idx: KEYS.indexOf(name) };
    },
    forceSnow: function (hours) {
      if (!snowCtl) return;
      snowCtl.winDay = T.day;
      snowCtl.windows = [{ s: Math.max(0, T.min - 1), e: Math.min(DAY_MIN, T.min + (hours || 3) * 60) }];
    },
    cycle: cycleScale
  };

  buildChip();
})();
