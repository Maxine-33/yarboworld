/* arm_bridge_client.js — forwards the game's robot-arm motions to the "Physical-arm bridge service"
 * =============================================================
 * Purpose: whenever the in-game arm changes pose/jaw/motion-stage, send the joint angles it is computing to the bridge service,
 *          so the physical SO-101 arm on the desk mirrors the same motion in real time (grab / pull dandelion / retrieve…).
 *
 * Features:
 *   - **Off by default**: forwards only after the user explicitly turns on "Sync physical arm" in the game UI (remembered in localStorage, same safety pattern as the physical console).
 *   - **Completely no-op** when the bridge service is down: the game stays playable standalone, zero side effects, no errors, no stutter.
 *   - When on, keeps alive with /ping every 3s: the UI can sense the bridge coming up later / dropping mid-run / DRY↔LIVE switches.
 *   - ~11Hz throttle, only sends changes, imperceptible to frame rate.
 *   - Bridge address is configurable: localStorage.setItem('armBridgeURL','http://192.168.1.23:8781') then refresh.
 *
 * Integration (3 steps, see README):
 *   1) Include this file before game_b.js (or have build.sh concatenate it first).
 *   2) At the end of setArmPose(P) add:  if(window.ArmBridge) ArmBridge.pose(P);
 *   3) At the end of setJaw(open) add:    if(window.ArmBridge) ArmBridge.jaw(open);
 *      At the end of grabSet(st) add:      if(window.ArmBridge) ArmBridge.state(st);
 *   UI side: ArmBridge.setEnabled(bool) toggle, ArmBridge.status() gets the tri-state, ArmBridge.onchange subscribes to changes.
 */
(function () {
  const URL = (window.localStorage && localStorage.getItem('armBridgeURL')) || 'http://127.0.0.1:8781';
  const SYNC_KEY = 'armBridgeSync';                       // '1' = user has explicitly turned on sync
  let enabled = false;
  try { enabled = localStorage.getItem(SYNC_KEY) === '1'; } catch (e) { /* sandbox */ }
  let online = false, live = false, lastT = 0, timer = null, pingTimer = null;
  // Current pose (initial values match the game's ARM_IDLE, so the first frame is semantically correct)
  const cur = { J1: 0, J2: 0.55, J3: -1.9, J4: 0.5, J5: 0, jaw: 0.16, state: 'idle' };

  function changed() {
    if (typeof ArmBridge.onchange === 'function') { try { ArmBridge.onchange(ArmBridge.status()); } catch (e) {} }
  }

  // Probe whether the bridge is online (with the live real-arm flag); when offline stay no-op (game plays independently)
  function ping() {
    fetch(URL + '/ping').then(r => r.json()).then(j => {
      const was = online;
      online = !!(j && j.ok); live = !!(j && j.live);
      if (online && !was) console.log('[ArmBridge] Physical-arm bridge connected:', URL, live ? '(LIVE real arm)' : '(DRY run)');
      changed();
    }).catch(() => { online = false; live = false; changed(); });
  }

  function startPing() {
    ping();
    if (!pingTimer) pingTimer = setInterval(() => { if (enabled) ping(); }, 3000);
  }
  function stopPing() { if (pingTimer) { clearInterval(pingTimer); pingTimer = null; } }

  function post(path, obj) {
    return fetch(URL + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(obj)
    }).catch(() => { online = false; live = false; changed(); });   // if disconnected mid-run, revert to no-op
  }

  function flush() {
    if (!enabled || !online) return;                      // the toggle is the master switch: never forward unless explicitly enabled
    const now = (performance && performance.now) ? performance.now() : Date.now();
    const wait = 90 - (now - lastT);
    if (wait > 0) { if (!timer) timer = setTimeout(() => { timer = null; flush(); }, wait); return; }
    lastT = now;
    post('/pose', cur);
  }

  window.ArmBridge = {
    // Per-frame pose (the game's setArmPose P object: {J1..J5} in radians). When off, just records state and sends no network traffic.
    pose(P) { cur.J1 = P.J1; cur.J2 = P.J2; cur.J3 = P.J3; cur.J4 = P.J4; cur.J5 = P.J5; flush(); },
    // Jaw opening (the game's setJaw open: 0.06 closed / 0.16 mid / 0.22 open)
    jaw(open) { cur.jaw = open; flush(); },
    // Motion stage (the game's grabSet st: idle/aim/reach/lift/stow), for the bridge to record / coordinate on
    state(st) { cur.state = st; if (enabled && online) post('/state', { state: st }); },
    // "Sync physical arm" master switch: called by the UI, off by default, remembered in localStorage
    setEnabled(on) {
      enabled = !!on;
      try { localStorage.setItem(SYNC_KEY, enabled ? '1' : '0'); } catch (e) {}
      if (enabled) startPing(); else { stopPing(); changed(); }
    },
    // Tri-state: enabled=toggle, online=bridge reachable, live=real arm (false=dry run)
    status() { return { enabled: enabled, online: online, live: live }; },
    onchange: null,                       // UI subscription: ArmBridge.onchange = (s)=>{...}
    isOnline() { return enabled && online; }
  };

  if (enabled) startPing();               // explicitly enabled last time → restore (still needs the bridge online to actually forward)
})();
