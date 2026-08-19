/* =========================================================
   PART JUICE — engagement system: coin economy / floating text / crate opening / upgrade shop / daily tasks
   + v3.2-a yard dex (collection) + enhanced check-in (7-day escalating + monthly calendar)
   Fully client-side, zero external dependencies. Wholesome tone: purely virtual rewards, no paid crates, no penalty for missing days.
   Hooks (called from game_b.js):
     JUICE.onFresh(fresh,x,z,kind) / JUICE.reward(type,id) / tickJuice(dt)
     JUICE.dex(book,id)  — unlock a dex entry (book: neighbor|animal|skin|postcard)
   ========================================================= */
(function () {
  const J$ = id => document.getElementById(id);
  // Local date (avoid toISOString — that's UTC; late at night in GMT+8 it's off by a day, inconsistent with getDate())
  const dstr = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = () => dstr(new Date());
  const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return dstr(d); };
  const monthKey = () => today().slice(0, 7);

  /* ---------- Save migration (lossless upgrade of old saves) ---------- */
  save.coins = save.coins || 0;
  save.coinsTotal = save.coinsTotal || 0;
  save.up = Object.assign({ yield: 0, luck: 0, skin: 0 }, save.up || {});
  save.daily = Object.assign({ date: '', cut: 0, chests: 0, missions: 0, claimed: {} }, save.daily || {});
  // Check-in: migrate from P0's streak
  save.checkin = Object.assign(
    { last: '', streak: 0, monthKey: '', monthMarks: [] },
    save.checkin || (save.streak ? { last: save.streak.last, streak: save.streak.days } : {}));
  // Dex: list of unlocked ids per book
  save.dex = Object.assign({ neighbor: [], animal: [], skin: [], postcard: [] }, save.dex || {});
  // 🔗 Invite rewards (client-side local simulation): code=this device's unique code, from=who invited us, invited=number of people invited, earned=cumulative invite coins
  save.invites = Object.assign({ code: '', invited: 0, earned: 0, from: '' }, save.invites || {});
  if (!save.invites.code) save.invites.code = 'y' + Math.random().toString(36).slice(2, 8);

  /* ---------- Upgrade items ---------- */
  const UP = {
    yield: { name: 'Coin Yield', icon: '🪙', desc: 'Earn more coins per job', max: 5, cost: l => 150 + l * 200, effect: l => '×' + (1 + l * 0.4).toFixed(1) },
    luck:  { name: 'Lucky Crates', icon: '🎁', desc: 'Higher crate drop rate and better rewards', max: 5, cost: l => 200 + l * 250, effect: l => '+' + (l * 40) + '%' },
    skin:  { name: 'Glow Skin', icon: '✨', desc: 'A robot aura (cosmetic only)', max: 3, cost: l => 300 + l * 400, effect: l => ['None', 'Molten Gold', 'Ice Blue', 'Aurora Purple'][l] }
  };
  const yieldMul = () => 1 + save.up.yield * 0.4;
  const luckMul  = () => 1 + save.up.luck * 0.4;

  /* ---------- Daily tasks ---------- */
  const DAILY = [
    { id: 'cut',     name: 'Mow / clear / blow 200 tiles', goal: 200, get: () => save.daily.cut,      reward: 120 },
    { id: 'chest',   name: 'Open 2 crates',           goal: 2,   get: () => save.daily.chests,   reward: 100 },
    { id: 'mission', name: 'Finish 1 job',         goal: 1,   get: () => save.daily.missions, reward: 150 }
  ];

  /* ---------- Check-in: 7-day escalating (wholesome: breaking the streak just restarts the count, no penalty) ---------- */
  const SIGN7 = [30, 40, 50, 60, 80, 100, 180]; // day 7 is the largest

  /* ---------- Yard dex (collection; all content drawn from the existing yard setting) ---------- */
  const DEX = {
    neighbor: { title: 'Neighbors', tip: 'Talk to each neighbor to add them', items: [
      { id: 'henderson', ic: '🧑‍🌾', name: 'Robert Henderson', sub: 'Estate owner · 3 acres', story: '"Climbs like a tank — my old zero-turn just surrendered."' },
      { id: 'dave',      ic: '👨‍💻', name: 'Dave Chen',       sub: 'Software engineer · tech geek', story: 'Films the whole thing on his phone, just for one forum post.' },
      { id: 'margaret',  ic: '👵',   name: 'Margaret',       sub: 'Retired teacher · age 72', story: 'Cleared a 100 m driveway on a blizzard night: "This is my declaration of independence."' },
      { id: 'gus',       ic: '🧔',   name: 'Gus',           sub: 'Old-school tools · age 62', story: '"My yard is my gym" — grumbles out loud, but keeps watching.' },
      { id: 'priya',     ic: '👩',   name: 'Priya',         sub: 'Hires a service', story: '"What\'s it cost in electricity a year? Never mind — don\'t tempt me."' },
      { id: 'pat',       ic: '👮',   name: 'Officer Pat',       sub: 'City code officer', story: 'Guardian of the 8-inch grass limit — gives a thumbs-up when he drops a ticket.' }
    ]},
    animal: { title: 'Critters', tip: 'Meet them around the yard to add them', items: [
      { id: 'deer',    ic: '🦌', name: 'Deer',   sub: 'Out at dawn and dusk',   story: 'Stand and watch your show for two minutes, then amble off.' },
      { id: 'raccoon', ic: '🦝', name: 'Raccoon',   sub: 'Raids the bins at night',   story: 'Caught red-handed by SAM, clutching half an apple core.' },
      { id: 'cat',     ic: '🐈', name: 'Night Cats',   sub: 'Eyes on the wall', story: 'Sometimes the strange noise is just two cats negotiating.' }
    ]},
    skin: { title: 'Skins', tip: 'Unlock by upgrading the Glow Skin in the shop', items: [
      { id: '1', ic: '🟡', name: 'Molten Gold Skin', sub: 'Glow Lv.1', story: 'A golden aura, patrolling the yard in the sun.' },
      { id: '2', ic: '🔵', name: 'Ice Blue Skin', sub: 'Glow Lv.2', story: 'A cool halo — a beacon on a snowy night.' },
      { id: '3', ic: '🟣', name: 'Aurora Purple Skin', sub: 'Glow Lv.3', story: 'Aurora purple — the sharpest-looking robot in the yard.' }
    ]},
    postcard: { title: 'Postcards', tip: 'Collected automatically on memorable moments', items: [
      { id: 'mow',        ic: '🌾', name: 'Summer Serpentine Stripes', sub: 'Mowing complete',   story: 'Mowed end to end without getting stuck — that moment genuinely amazed me.' },
      { id: 'leaf',       ic: '🍂', name: 'Golden Leaves Cleared',     sub: 'Leaf-blowing complete',   story: 'A whole yard of maple leaves cleared in one go — autumn, framed.' },
      { id: 'snow',       ic: '❄️', name: 'Snowy-Night Driveway',     sub: 'Snow-clearing complete',   story: 'Coffee in hand, waving to the neighbor still shoveling.' },
      { id: 'jackpot',    ic: '💎', name: 'JACKPOT Moment', sub: 'Hit the jackpot',   story: 'One coin goes clink — and becomes a hundred.' },
      { id: 'nightwatch', ic: '🌙', name: 'Late-Night Patrol',     sub: 'SAM night shift',   story: 'No need to get up — let Yarbo go check that noise.' }
    ]}
  };
  const dexTotal = () => Object.values(DEX).reduce((s, b) => s + b.items.length, 0);
  const dexOwned = () => Object.keys(DEX).reduce((s, k) => s + save.dex[k].length, 0);

  /* ---------- Styles ---------- */
  const st = document.createElement('style');
  st.textContent = `
  #coinChip b{color:#FFD34D}
  #coinChip.pop{animation:coinpop .32s ease}
  @keyframes coinpop{0%{transform:scale(1)}35%{transform:scale(1.24)}100%{transform:scale(1)}}
  #floatLayer{position:fixed;inset:0;pointer-events:none;z-index:45;overflow:hidden}
  .floatTxt{position:absolute;font-family:var(--mono);font-weight:700;font-size:19px;color:#FFD34D;
    text-shadow:0 2px 6px rgba(0,0,0,.7);transform:translate(-50%,-50%);animation:floatup 1.15s ease-out forwards;white-space:nowrap}
  @keyframes floatup{0%{opacity:0;transform:translate(-50%,-30%) scale(.7)}18%{opacity:1;transform:translate(-50%,-60%) scale(1.1)}100%{opacity:0;transform:translate(-50%,-190%) scale(1)}}
  #juiceMask{position:fixed;inset:0;background:rgba(6,9,5,.62);z-index:70;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(3px)}
  #juicePanel{width:min(580px,93vw);max-height:86vh;overflow:auto;background:var(--panel-2);border:1px solid var(--line);
    border-radius:16px;padding:20px 22px;box-shadow:0 24px 70px rgba(0,0,0,.55)}
  #juicePanel h2{font-family:var(--disp);font-size:20px;color:var(--acc-hi);margin-bottom:2px;letter-spacing:.02em}
  .jtabs{display:flex;gap:8px;margin:14px 0 10px}
  .jtab{flex:1;padding:8px;border:1px solid var(--line-dim);border-radius:9px;background:rgba(255,255,255,.04);
    color:var(--ink-dim);font-family:var(--disp);font-weight:700;font-size:13px;text-align:center;cursor:pointer}
  .jtab.on{border-color:var(--acc);color:var(--acc-hi);background:rgba(255,184,0,.1)}
  .jrow{display:flex;align-items:center;gap:12px;padding:12px;border:1px solid var(--line-dim);border-radius:11px;margin-bottom:9px;background:rgba(255,255,255,.02)}
  .jrow .ic{font-size:26px;width:34px;text-align:center}
  .jrow .mid{flex:1;min-width:0}
  .jrow .tt{font-weight:700;font-size:14px;color:var(--ink)}
  .jrow .sub{font-size:11.5px;color:var(--ink-dim);margin-top:2px}
  .jrow .lv{font-family:var(--mono);font-size:11px;color:var(--acc-hi)}
  .jbtn{padding:7px 13px;border:1px solid var(--acc);border-radius:8px;background:rgba(255,184,0,.12);color:var(--acc-hi);
    font-family:var(--disp);font-weight:700;font-size:12.5px;cursor:pointer;white-space:nowrap}
  .jbtn:disabled{opacity:.4;cursor:default;border-color:var(--line-dim);color:var(--ink-dim);background:transparent}
  .jbar{height:6px;border-radius:4px;background:rgba(255,255,255,.09);margin-top:6px;overflow:hidden}
  .jbar>i{display:block;height:100%;background:linear-gradient(90deg,var(--acc),var(--acc-hi))}
  #juiceClose{float:right;cursor:pointer;color:var(--ink-dim);font-size:20px;line-height:1;border:none;background:none}
  /* Check-in 7-day */
  .sign7{display:flex;gap:6px;margin:4px 0 12px}
  .sign7 .d{flex:1;padding:7px 2px;border:1px solid var(--line-dim);border-radius:8px;text-align:center;font-size:11px;color:var(--ink-dim)}
  .sign7 .d.on{border-color:var(--acc);background:rgba(255,184,0,.14);color:var(--acc-hi)}
  .sign7 .d.today{box-shadow:0 0 0 2px var(--acc)}
  .sign7 .d b{display:block;font-family:var(--mono);font-size:12px;color:var(--acc-hi)}
  /* Dex */
  .dexbooks{display:flex;gap:6px;margin-bottom:12px}
  .dexbooks .b{flex:1;padding:7px 4px;border:1px solid var(--line-dim);border-radius:8px;text-align:center;font-size:12px;color:var(--ink-dim);cursor:pointer;font-weight:700}
  .dexbooks .b.on{border-color:var(--acc);color:var(--acc-hi);background:rgba(255,184,0,.1)}
  .dexgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:9px}
  .dexcell{border:1px solid var(--line-dim);border-radius:11px;padding:11px 8px;text-align:center;background:rgba(255,255,255,.02);min-height:96px}
  .dexcell .e{font-size:30px;line-height:1.1}
  .dexcell .n{font-size:12px;font-weight:700;color:var(--ink);margin-top:4px}
  .dexcell .s{font-size:10px;color:var(--ink-dim);margin-top:2px}
  .dexcell.lock{opacity:.55}
  .dexcell.lock .e{filter:grayscale(1) brightness(.5)}
  .dexcell.lock .n{color:var(--ink-dim)}
  .dexstory{font-size:10.5px;color:var(--acc-hi);margin-top:5px;line-height:1.3}
  #chestPop{position:fixed;inset:0;z-index:80;display:flex;align-items:center;justify-content:center;pointer-events:none}
  #chestPop .card{text-align:center;transform:scale(.6);opacity:0;animation:chestin .5s cubic-bezier(.2,1.4,.4,1) forwards}
  @keyframes chestin{to{transform:scale(1);opacity:1}}
  #chestPop .emoji{font-size:74px;animation:chestwob .6s ease}
  @keyframes chestwob{0%,100%{transform:rotate(0)}25%{transform:rotate(-12deg)}75%{transform:rotate(12deg)}}
  #chestPop .amt{font-family:var(--mono);font-weight:700;font-size:44px;color:#FFD34D;text-shadow:0 3px 12px rgba(0,0,0,.6);margin-top:6px}
  #chestPop .lbl{font-family:var(--disp);font-weight:700;letter-spacing:.14em;color:var(--acc);margin-top:4px;font-size:14px}
  `;
  document.head.appendChild(st);

  /* ---------- Floating layer ---------- */
  const floatLayer = document.createElement('div');
  floatLayer.id = 'floatLayer';
  document.body.appendChild(floatLayer);

  /* ---------- Coin chip + Supply station button ---------- */
  const topRight = J$('topRight');
  const coinChip = document.createElement('div');
  coinChip.className = 'chip'; coinChip.id = 'coinChip';
  coinChip.title = 'Coins (earned from work / crates / tasks / collectibles; spend at the Supply station)';
  coinChip.innerHTML = '🪙 <b id="coinVal">0</b>';
  topRight.insertBefore(coinChip, topRight.firstChild);
  const btnRow = topRight.querySelector('div[style*="flex"]') || topRight;
  const shopBtn = document.createElement('button');
  shopBtn.className = 'iconbtn'; shopBtn.id = 'shopBtn'; shopBtn.title = 'Supply station: Shop / Daily / Dex (B)';
  shopBtn.textContent = '🛒 Supply';
  btnRow.appendChild(shopBtn);
  function refreshCoin() { const el = J$('coinVal'); if (el) el.textContent = save.coins | 0; }
  refreshCoin();

  /* ---------- 🔗 Invite rewards (client-side local simulation, no backend / no real money / no real identity) ---------- */
  const INV_KEY = c => 'y_inv_pending_' + c;
  function inviteLink() { return location.origin + location.pathname + '?ref=' + save.invites.code; }
  function grantCoins(n, msg) { n = Math.round(n); if (n <= 0) return; save.coins += n; save.coinsTotal += n; persist(); refreshCoin(); if (msg) toast(msg, 3600); }
  (function inviteInit() {
    try {
      const ref = new URLSearchParams(location.search).get('ref');
      // Invited visit: has ?ref, not a self-invite, not yet claimed -> new-player welcome coins + write to inviter's local pending pool
      if (ref && ref !== save.invites.code && !save.invites.from) {
        save.invites.from = ref; persist();
        grantCoins(100, '🎁 You were invited to the yard — welcome bonus +100 coins!');
        try { localStorage.setItem(INV_KEY(ref), String(parseInt(localStorage.getItem(INV_KEY(ref)) || '0', 10) + 1)); } catch (e) {}
      }
      // Inviter settlement: friends have visited via the local pending pool -> +50 each, idempotent (cleared to zero once claimed)
      const pend = parseInt(localStorage.getItem(INV_KEY(save.invites.code)) || '0', 10);
      if (pend > 0) {
        save.invites.invited += pend; save.invites.earned += pend * 50; persist();
        grantCoins(pend * 50, `🤝 ${pend} friend(s) joined via your invite — reward +${pend * 50}!`);
        try { localStorage.setItem(INV_KEY(save.invites.code), '0'); } catch (e) {}
      }
    } catch (e) {}
  })();
  function fallbackCopy(t) { try { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); } catch (e) {} }

  /* ---------- World coordinates → screen ---------- */
  function worldToScreen(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(camera);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, vis: v.z < 1 };
  }
  function floatText(txt, wx, wy, wz, color) {
    const p = worldToScreen(wx, wy, wz);
    if (!p.vis) return;
    const d = document.createElement('div');
    d.className = 'floatTxt'; d.textContent = txt;
    if (color) d.style.color = color;
    d.style.left = p.x + 'px'; d.style.top = p.y + 'px';
    floatLayer.appendChild(d);
    d.addEventListener('animationend', () => d.remove());
  }

  /* ---------- Coin gain ---------- */
  let batch = 0, batchT = 0, lastBurstT = 0;
  function addCoins(n, wx, wz, opts = {}) {
    n = Math.max(0, Math.round(n));
    if (!n) return;
    save.coins += n; save.coinsTotal += n; persist();
    refreshCoin();
    coinChip.classList.remove('pop'); void coinChip.offsetWidth; coinChip.classList.add('pop');
    if (opts.big) {
      floatText('+' + n, wx, (window.groundH ? groundH(wx, wz) : 0) + 2.6, wz, '#FFE9A6');
    } else {
      batch += n;
      if (perfNow - batchT > 340 || batch >= 12) flushBatch(wx, wz);
    }
  }
  function flushBatch(wx, wz) {
    if (batch <= 0) return;
    const rx = wx != null ? wx : robotState.x, rz = wz != null ? wz : robotState.z;
    floatText('+' + batch, rx, (window.groundH ? groundH(rx, rz) : 0) + 2.4, rz);
    batch = 0; batchT = perfNow;
  }

  /* ---------- Work / tile-clearing hook ---------- */
  const CHEST_CD = 7000;
  function onFresh(fresh, x, z, kind) {
    if (!(fresh > 0)) return;
    save.daily.cut += fresh;
    addCoins(fresh * 2 * yieldMul(), x, z);
    if (perfNow - lastBurstT > 220 && Math.random() < 0.5) {
      lastBurstT = perfNow;
      const gy = (window.groundH ? groundH(x, z) : 0) + 0.5;
      spawnBurst(x, gy, z, [1, 0.82, 0.2], 3, 1.6, 2.4, [0, 0, 0]);
    }
    const chance = 0.0022 * luckMul();
    if (perfNow - (save._chestT || 0) > CHEST_CD && Math.random() < chance) {
      save._chestT = perfNow;
      dropChest(x, z);
    }
    persist();
  }

  /* ---------- Crates (purely virtual rewards, not purchasable) ---------- */
  function rollChest() {
    const r = Math.random();
    let base, tier;
    if (r < 0.60)      { base = 20 + Math.random() * 30; tier = 'small'; }
    else if (r < 0.90) { base = 60 + Math.random() * 60; tier = 'med'; }
    else if (r < 0.99) { base = 150 + Math.random() * 110; tier = 'big'; }
    else               { base = 500 + Math.random() * 200; tier = 'jackpot'; }
    return { amt: Math.round(base * luckMul()), tier };
  }
  let chestPop = null;
  function dropChest(x, z) {
    const { amt, tier } = rollChest();
    save.daily.chests++;
    sfx('accept');
    const gy = (window.groundH ? groundH(x, z) : 0) + 0.6;
    spawnBurst(x, gy, z, [1, 0.85, 0.25], 24, 3, 5, [0, 0, 0]);
    const jack = tier === 'jackpot';
    if (jack) dex('postcard', 'jackpot');
    if (chestPop) chestPop.remove();
    chestPop = document.createElement('div'); chestPop.id = 'chestPop';
    chestPop.innerHTML = `<div class="card">
      <div class="emoji">${jack ? '💎' : '🎁'}</div>
      <div class="amt">+<span id="chestAmt">0</span> 🪙</div>
      <div class="lbl">${jack ? 'JACKPOT!' : tier === 'big' ? 'Jackpot!' : 'Crate opened'}</div></div>`;
    document.body.appendChild(chestPop);
    const span = chestPop.querySelector('#chestAmt');
    let steps = 0; const total = 16;
    const roll = setInterval(() => {
      steps++;
      span.textContent = steps < total ? Math.round(Math.random() * amt) : amt;
      if (steps >= total) {
        clearInterval(roll);
        sfx(jack ? 'chime' : 'blip');
        addCoins(amt, x, z, { big: false });
      }
    }, 45);
    setTimeout(() => { if (chestPop) { chestPop.remove(); chestPop = null; } }, 2100);
  }

  /* ---------- Milestone rewards ---------- */
  function reward(type, id) {
    if (type === 'mission') {
      save.daily.missions++;
      const n = Math.round(100 * yieldMul());
      addCoins(n, robotState.x, robotState.z, { big: true });
      if (DEX.postcard.items.some(p => p.id === id)) dex('postcard', id); // completion postcard
      setTimeout(() => toast(`🪙 Job-complete bonus +${n} coins! Use 🛒 (top-right) to upgrade / view the dex`, 3600), 400);
    } else if (type === 'ach') {
      addCoins(50, robotState.x, robotState.z, { big: true });
    }
  }

  /* ---------- Yard dex: unlock ---------- */
  function dex(book, id) {
    id = String(id);
    const b = DEX[book]; if (!b) return;
    if (!b.items.some(i => i.id === id)) return;      // ignore unknown id
    if (save.dex[book].includes(id)) return;          // already collected
    save.dex[book].push(id); persist();
    const it = b.items.find(i => i.id === id);
    addCoins(15, robotState.x, robotState.z, { big: true });
    toast(`📖 Dex entry added: ${it.ic} ${it.name} (${b.title} ${save.dex[book].length}/${b.items.length})`, 3400);
    sfx('blip');
    if (save.dex[book].length === b.items.length) {   // completed a whole book
      setTimeout(() => { addCoins(200, robotState.x, robotState.z, { big: true }); toast(`🏅 Completed the ${b.title} dex! +200 coins`, 4200); sfx('chime'); }, 900);
    }
    if (mask && tab === 'dex') renderPanel();
  }

  /* ---------- Glow skin (halo) ---------- */
  let halo = null;
  function buildHalo() {
    const g = new THREE.RingGeometry(1.7, 2.2, 40);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.MeshBasicMaterial({ color: 0xFFD34D, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
    halo = new THREE.Mesh(g, m);
    halo.position.y = 0.12;
    robot.add(halo);
    applySkin();
  }
  function applySkin() {
    if (!halo) return;
    const lv = save.up.skin;
    halo.visible = lv > 0;
    const cols = [0, 0xFFD34D, 0x36c6ff, 0xB98CFF];
    if (lv > 0) halo.material.color.setHex(cols[lv]);
  }

  /* ---------- Daily tasks / check-in ---------- */
  function rolloverDaily() {
    if (save.daily.date !== today()) {
      save.daily = { date: today(), cut: 0, chests: 0, missions: 0, claimed: {} };
      persist();
    }
  }
  function checkin() {
    const t = today();
    if (save.checkin.last === t) return;             // already checked in today
    save.checkin.streak = (save.checkin.last === yesterday()) ? save.checkin.streak + 1 : 1;
    save.checkin.last = t;
    // monthly calendar
    if (save.checkin.monthKey !== monthKey()) { save.checkin.monthKey = monthKey(); save.checkin.monthMarks = []; }
    const dom = new Date().getDate();
    if (!save.checkin.monthMarks.includes(dom)) save.checkin.monthMarks.push(dom);
    persist();
    const cycleDay = ((save.checkin.streak - 1) % 7) + 1;
    const bonus = SIGN7[cycleDay - 1];
    setTimeout(() => {
      addCoins(bonus, robotState.x, robotState.z, { big: true });
      toast(`📅 Check-in day ${save.checkin.streak} (cycle ${cycleDay}/7) · +${bonus} coins${cycleDay === 7 ? ' — perfect week!' : ''}`, 4200);
    }, 1400);
  }
  function claimDaily(d) {
    if (save.daily.claimed[d.id] || d.get() < d.goal) return;
    save.daily.claimed[d.id] = 1; persist();
    addCoins(d.reward, robotState.x, robotState.z, { big: true });
    toast(`✅ Daily task done: ${d.name} +${d.reward} coins`, 3600);
    renderPanel();
  }

  /* ---------- Panel ---------- */
  let mask = null, tab = 'shop', dexBook = 'neighbor';
  const TABS = [['shop', '🛒 Shop'], ['daily', '📋 Daily'], ['dex', '📖 Dex'], ['invite', '🔗 Invite']];
  function openPanel() {
    rolloverDaily();
    mask = document.createElement('div'); mask.id = 'juiceMask';
    mask.innerHTML = `<div id="juicePanel">
      <button id="juiceClose">✕</button>
      <h2>Yarbo Supply</h2>
      <div class="chip" style="display:inline-flex">🪙 Balance <b id="panelCoin">${save.coins | 0}</b></div>
      <div class="jtabs">${TABS.map(([t, l]) => `<div class="jtab ${tab === t ? 'on' : ''}" data-t="${t}">${l}</div>`).join('')}</div>
      <div id="jbody"></div></div>`;
    document.body.appendChild(mask);
    mask.addEventListener('click', e => { if (e.target === mask) closePanel(); });
    J$('juiceClose').onclick = closePanel;
    mask.querySelectorAll('.jtab').forEach(el => el.onclick = () => { tab = el.dataset.t; renderPanel(); });
    renderPanel();
  }
  function closePanel() { if (mask) { mask.remove(); mask = null; } }
  function renderPanel() {
    if (!mask) return;
    J$('panelCoin').textContent = save.coins | 0;
    mask.querySelectorAll('.jtab').forEach(el => el.classList.toggle('on', el.dataset.t === tab));
    const body = J$('jbody');
    if (tab === 'shop') renderShop(body);
    else if (tab === 'daily') renderDaily(body);
    else if (tab === 'invite') renderInvite(body);
    else renderDex(body);
  }
  function renderShop(body) {
    body.innerHTML = Object.keys(UP).map(k => {
      const u = UP[k], lv = save.up[k], maxed = lv >= u.max, cost = u.cost(lv);
      const can = !maxed && save.coins >= cost;
      return `<div class="jrow">
        <div class="ic">${u.icon}</div>
        <div class="mid"><div class="tt">${u.name} <span class="lv">Lv.${lv}/${u.max} · now ${u.effect(lv)}</span></div>
          <div class="sub">${u.desc}${maxed ? '' : ' → next ' + u.effect(lv + 1)}</div></div>
        <button class="jbtn" data-buy="${k}" ${can ? '' : 'disabled'}>${maxed ? 'Max' : '🪙 ' + cost}</button>
      </div>`;
    }).join('');
    body.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => buy(b.dataset.buy));
  }
  function renderDaily(body) {
    const cd = ((save.checkin.streak - 1) % 7 + 7) % 7 + 1;
    const sign = `<div class="sub" style="color:var(--ink-dim);margin-bottom:4px">Check-in · streak <b style="color:var(--acc-hi)">${save.checkin.streak}</b> days · ${save.checkin.monthMarks.length} this month</div>
      <div class="sign7">${SIGN7.map((v, i) => `<div class="d ${i < cd ? 'on' : ''} ${i === cd - 1 ? 'today' : ''}">D${i + 1}<b>${v}</b></div>`).join('')}</div>`;
    const tasks = DAILY.map(d => {
      const cur = Math.min(d.get(), d.goal), done = d.get() >= d.goal, claimed = !!save.daily.claimed[d.id];
      return `<div class="jrow">
        <div class="ic">${claimed ? '✅' : done ? '🎉' : '⏳'}</div>
        <div class="mid"><div class="tt">${d.name}</div>
          <div class="jbar"><i style="width:${(cur / d.goal * 100).toFixed(0)}%"></i></div>
          <div class="sub">${cur}/${d.goal}</div></div>
        <button class="jbtn" data-claim="${d.id}" ${done && !claimed ? '' : 'disabled'}>${claimed ? 'Claimed' : '🪙 ' + d.reward}</button>
      </div>`;
    }).join('');
    body.innerHTML = sign + tasks;
    body.querySelectorAll('[data-claim]').forEach(b => b.onclick = () => claimDaily(DAILY.find(x => x.id === b.dataset.claim)));
  }
  function renderDex(body) {
    const books = Object.keys(DEX);
    const nav = `<div class="dexbooks">${books.map(k => `<div class="b ${dexBook === k ? 'on' : ''}" data-book="${k}">${DEX[k].title} ${save.dex[k].length}/${DEX[k].items.length}</div>`).join('')}</div>`;
    const b = DEX[dexBook];
    const grid = `<div class="sub" style="color:var(--ink-dim);margin-bottom:8px">${b.tip} · collected ${dexOwned()}/${dexTotal()}</div><div class="dexgrid">` +
      b.items.map(it => {
        const owned = save.dex[dexBook].includes(it.id);
        return `<div class="dexcell ${owned ? '' : 'lock'}">
          <div class="e">${owned ? it.ic : '❔'}</div>
          <div class="n">${owned ? it.name : '???'}</div>
          <div class="s">${owned ? it.sub : 'Not collected'}</div>
          ${owned ? `<div class="dexstory">${it.story}</div>` : ''}
        </div>`;
      }).join('') + '</div>';
    body.innerHTML = nav + grid;
    body.querySelectorAll('[data-book]').forEach(el => el.onclick = () => { dexBook = el.dataset.book; renderPanel(); });
  }
  function renderInvite(body) {
    const link = inviteLink();
    body.innerHTML = `
      <div class="sub" style="color:var(--ink-dim);margin-bottom:8px">Refer a friend: send your link — when a friend joins the yard, you both earn in-game coins. <b>In-game values only · no real money / real identity · fully local</b></div>
      <div class="jrow"><div class="ic">🔗</div>
        <div class="mid"><div class="tt">Your personal invite link</div>
          <div class="sub" style="word-break:break-all">${link}</div></div>
        <button class="jbtn" id="invCopy">Copy</button></div>
      <div class="jrow"><div class="ic">🤝</div>
        <div class="mid"><div class="tt">Friends invited <b style="color:var(--acc-hi)">${save.invites.invited | 0}</b></div>
          <div class="sub">Total invite coins 🪙 ${save.invites.earned | 0} (+50 per friend, +100 on a friend's first visit)</div></div>
        <button class="jbtn" id="invShare" ${navigator.share ? '' : 'disabled'}>Share</button></div>`;
    J$('invCopy').onclick = () => {
      const done = () => { toast('📋 Invite link copied — send it to a friend!', 3000); sfx('accept'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(done).catch(() => { fallbackCopy(link); done(); });
      else { fallbackCopy(link); done(); }
    };
    const sh = J$('invShare');
    if (sh && navigator.share) sh.onclick = () => navigator.share({ title: 'Yarbo World', text: 'Lend a hand in my yard — we both earn coins!', url: link }).catch(() => {});
  }
  function buy(k) {
    const u = UP[k], lv = save.up[k];
    if (lv >= u.max) return;
    const cost = u.cost(lv);
    if (save.coins < cost) return;
    save.coins -= cost; save.up[k]++; persist();
    refreshCoin(); sfx('accept');
    if (k === 'skin') { applySkin(); dex('skin', save.up.skin); }
    toast(`✨ ${u.name} upgraded to Lv.${save.up[k]} (${u.effect(save.up[k])})`, 3000);
    renderPanel();
  }

  shopBtn.onclick = () => mask ? closePanel() : openPanel();
  addEventListener('keydown', e => {
    if (e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === 'b' && (typeof phase === 'undefined' || phase !== 'intro')) { e.preventDefault(); mask ? closePanel() : openPanel(); }
    else if (k === 'escape' && mask) closePanel();
  });

  /* ---------- Main-loop flush ---------- */
  window.tickJuice = function (dt) { if (batch > 0 && perfNow - batchT > 340) flushBatch(); };

  /* ---------- Startup ---------- */
  buildHalo();
  rolloverDaily();
  checkin();
  // Migration: backfill owned skin levels into the dex
  for (let i = 1; i <= save.up.skin; i++) if (!save.dex.skin.includes(String(i))) save.dex.skin.push(String(i));
  persist();

  window.JUICE = { onFresh, reward, addCoins, openPanel, dex };
})();
