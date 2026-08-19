/* =========================================================
   PART CLOUD — cloud save (optional): store progress on a self-hosted server, resume on any device
   Identity = the unique save-code tag the server issues, "nickname#4-digit-code" (the nickname is display-only, duplicates are fine; the # suffix guarantees uniqueness).
   - First time: click ☁, pick a nickname -> server assigns a tag -> store on this device + prompt "keep your save code".
   - Same device: tag stored in localStorage, auto-syncs every 20s + sendBeacon fallback on page close, zero input.
   - New device: click ☁ -> enter the save-code tag -> load the matching progress (reconciled by rev).
   - Server unreachable / file:// standalone -> silently degrade back to localStorage, zero side effects.
   - Stores only the game save JSON + nickname, collects no real identity / password.
   ========================================================= */
(function () {
  const URLBASE = (function () {
    try { return localStorage.getItem('cloudSaveURL') || ''; }   // empty = cloud save OFF (offline-only). Self-host cloud/save_server.py and set cloudSaveURL to enable.
    catch (e) { return ''; }
  })();
  const TAG_KEY = 'cloudSaveTag';                         // unique save code (the real identity key)
  const TAG_RE = /^.{1,24}#[0-9a-f]{4}$/;
  let tag = ''; try { tag = localStorage.getItem(TAG_KEY) || ''; } catch (e) {}
  // one-time migration prompt from the old nickname save (the old key cloudSaveNick is no longer used as identity)
  let legacyNick = ''; try { legacyNick = localStorage.getItem('cloudSaveNick') || ''; } catch (e) {}
  let online = false, lastPush = '';
  const nickOf = t => (t || '').split('#')[0];

  const topRight = document.getElementById('topRight');
  if (!topRight || typeof save === 'undefined') return;
  const chip = document.createElement('div');
  chip.className = 'chip'; chip.id = 'cloudChip'; chip.style.cursor = 'pointer';
  chip.title = 'Cloud save: pick a nickname to get a unique save code, enter it on another device to keep playing (game progress only)';
  topRight.insertBefore(chip, topRight.firstChild);
  function label() {
    chip.textContent = tag ? (online ? '☁ ' + tag : '☁ ' + tag + ' · offline') : '☁ Save';
    chip.style.opacity = (tag && !online) ? 0.55 : 1;
  }

  function ping() {
    return fetch(URLBASE + '/ping').then(r => r.json())
      .then(j => { online = !!(j && j.ok); label(); return online; })
      .catch(() => { online = false; label(); return false; });
  }
  function push() {                                        // only update our own tag
    if (!tag || !online) return;
    let payload; try { payload = JSON.stringify({ nick: nickOf(tag), data: save }); } catch (e) { return; }
    if (payload === lastPush) return;
    lastPush = payload;
    return fetch(URLBASE + '/save/' + encodeURIComponent(tag),
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload })
      .then(r => r.json()).catch(() => { online = false; label(); });
  }
  function pull(t) {
    return fetch(URLBASE + '/save/' + encodeURIComponent(t || tag))
      .then(r => r.ok ? r.json() : null).catch(() => null);
  }
  function createNew(nick) {                                // server assigns a unique tag
    return fetch(URLBASE + '/new', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nick, data: save }) }).then(r => r.json()).catch(() => null);
  }
  function adopt(remoteData) {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(remoteData)); } catch (e) {}
    if (typeof toast === 'function') toast('☁ Loading cloud progress, reloading…', 2400);
    setTimeout(() => location.reload(), 850);
  }

  chip.onclick = async () => {
    if (!(await ping())) { if (typeof toast === 'function') toast('☁ Save server unreachable — keeping progress on this device for now', 3200); return; }
    if (tag) {                                              // already have a save code: display it + allow switching code / turning off
      const act = prompt('Your save code (use it to restore on another device — screenshot it to be safe):\n\n    ' + tag +
        '\n\nEnter a different code = switch to that save; enter off = turn off cloud save; just OK = keep as is:', tag);
      if (act === null) return;
      const v = act.trim();
      if (v === 'off') { tag = ''; try { localStorage.removeItem(TAG_KEY); } catch (e) {} label();
        if (typeof toast === 'function') toast('☁ Cloud save turned off (progress stays on this device)'); return; }
      if (v && v !== tag && TAG_RE.test(v)) {               // switch to a different save code
        const r = await pull(v);
        if (r && r.ok && r.data) { tag = v; try { localStorage.setItem(TAG_KEY, tag); } catch (e) {} adopt(r.data); }
        else if (typeof toast === 'function') toast('☁ Save code not found: ' + v, 3000);
      }
      return;
    }
    // first time: pick a nickname or enter an existing save code
    const n = prompt('Cloud save — new player: enter a nickname (you get a unique save code);\nreturning player on a new device: enter your save code (e.g. Alex#a1b2):',
      legacyNick || (typeof ROBOT_NAME !== 'undefined' ? ROBOT_NAME : ''));
    if (n === null) return;
    const v = (n || '').trim().slice(0, 29);
    if (!v) return;
    if (TAG_RE.test(v)) {                                   // input is a save code -> restore
      const r = await pull(v);
      if (r && r.ok && r.data) { tag = v; try { localStorage.setItem(TAG_KEY, tag); } catch (e) {} adopt(r.data); }
      else if (typeof toast === 'function') toast('☁ Save code not found: ' + v + ' — please double-check', 3200);
      return;
    }
    // nickname -> server assigns a unique tag (use the current local progress as the initial save)
    const res = await createNew(v.slice(0, 24));
    if (res && res.ok && res.tag) {
      tag = res.tag; try { localStorage.setItem(TAG_KEY, tag); } catch (e) {}
      lastPush = ''; label();
      alert('☁ Cloud save is on!\n\nYour unique save code:  ' + tag +
        '\n\nOn another device, click ☁ and enter this code to continue. Screenshot it to be safe.');
    } else if (typeof toast === 'function') toast('☁ Creation failed, please try again later', 3000);
  };

  // Reconcile on load (rev decides newer vs older, guards a cleared local from wrongly overwriting the cloud / a runs++ from triggering a reload loop). Never push before pull.
  async function loadReconcile() {
    if (!tag) return;
    if (!(await ping())) return;                            // offline: keep the local copy
    const remote = await pull();
    const rRev = (remote && remote.ok && remote.data) ? (remote.data.rev | 0) : -1;
    const lRev = save.rev | 0;
    if (rRev > lRev) adopt(remote.data);                    // cloud is newer (played on another device) -> adopt it
    else { lastPush = ''; push(); }                         // local is ahead -> upload
  }

  setInterval(() => { if (tag) { online ? push() : ping().then(ok => ok && push()); } }, 20000);
  addEventListener('visibilitychange', () => {              // fallback upload on page close / backgrounding
    if (document.visibilityState === 'hidden' && tag && online) {
      try {
        navigator.sendBeacon(URLBASE + '/save/' + encodeURIComponent(tag),
          new Blob([JSON.stringify({ nick: nickOf(tag), data: save })], { type: 'application/json' }));
      } catch (e) {}
    }
  });
  label();
  loadReconcile();
  window.CloudSave = { ping, push, pull, createNew, reconcile: loadReconcile,
    status: () => ({ tag, online, url: URLBASE }) };        // test / debug hooks
})();
