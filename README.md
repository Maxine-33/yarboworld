# Yarbo World — *Your Big Yard. Your Free Time.*

### ▶ [**Play now in your browser →**](https://maxine-33.github.io/yarboworld/)

![Yarbo World gameplay](docs/media/gameplay.gif)

**One modular robot, all year round:**

| ☀️ Summer — mowing | 🍂 Fall — leaf-blowing | ❄️ Winter — snow-clearing |
|:---:|:---:|:---:|
| ![Summer mowing](docs/media/02_mowing.png) | ![Autumn leaf-blowing](docs/media/05_fall.png) | ![Winter snow-clearing](docs/media/06_winter.png) |

| ![Title screen](docs/media/01_title.png) | ![Yarbo Supply shop & collection](docs/media/03_shop.png) | ![Satellite map of the neighborhood](docs/media/04_map.png) |
|:---:|:---:|:---:|
| *Welcome to Maple Hollow* | *Coins, upgrades & a collectible Dex* | *Satellite survey of the street* |

A browser, single-file 3D cozy-sim about a modular **yard robot** taking over the
mowing, leaf-blowing, and 3 a.m. snow-clearing for a lakeside neighborhood.
Drive it around Maple Hollow, win back your neighbors' weekends, and (optionally)
sync the in-game arm to a **real robot arm** on your desk.

**This is a community project — come co-create!** New neighbors, quests, modules,
translations, fixes, or just feedback all welcome. See [CONTRIBUTING](CONTRIBUTING.md)
and [Discussions](https://github.com/Maxine-33/yarboworld/discussions).

> ⚠️ **Unofficial fan project.** Not affiliated with, authorized, or endorsed by
> Yarbo. "Yarbo" and related names/slogans are trademarks of their owner, used
> here as homage in a non-commercial fan game. See [NOTICE](NOTICE).

## ▶ Play (no install)
Play online at **https://maxine-33.github.io/yarboworld/**, or open
**`yarbo_game.html`** in any modern browser — single file, engine bundled, fully
offline. Or host the folder and open it over http.

- `WASD` drive · drag to look · scroll to zoom · `E` interact
- `1`/`2`/`3` swap module at the dock · `Shift` sprint · `F` RTK autopilot · `M` satellite survey
- `☰ Modes` (top-right) → Free Play: mowing / leaf / snow / night watch / arm cleanup / free roam

## 🧩 Features
- Real-scale 3-acre neighborhood, day/night + four-season growth, NPC neighbors with daily lives
- Modular robot: mower / snow blower / leaf blower / **A1 Handy arm** (pick up clutter, pull dandelions)
- Coins, achievements, a Dex collection, daily visits, invite codes — all cosmetic, no real money
- **Cloud save (optional)** — pick a save code, resume on any device (self-host, off by default)
- **Physical arm sync (optional)** — in-game grabs drive a real SO-101 arm (see `src/arm_bridge_client.js`)

## 🔨 Build
The playable `yarbo_game.html` is generated from `src/`:
```bash
cd src && bash build.sh    # concatenates head + three.js + game_*.js -> ../yarbo_game.html
```

## ☁ Optional: cloud save server
Cloud save is **off by default** (the game is offline-only unless you enable it).
To self-host:
```bash
python3 cloud/save_server.py            # listens on :9801
# then in the browser console:
localStorage.setItem('cloudSaveURL','http://YOUR_HOST:9801'); location.reload();
```
It stores only game-progress JSON under a self-chosen save code — no accounts, no personal data.

## ✅ Quality gates (`qa/`)
Headless Playwright checks used to keep the build honest:
- `observe_card.py` — physics sanity (no clipping / floating / camera issues)
- `exp_probe.py` — experience metrics (feedback density, no-stuck, performance…)
- `i18n_probe.py` — **localization gate**: fails if any Chinese remains in the rendered shell
```bash
pip install playwright && python -m playwright install chromium
cp yarbo_game.html qa/ && python qa/i18n_probe.py
```

## 🌐 Localization
The game is fully **English** — UI shell, HUD, menus, system messages, and all
NPC story dialogue. The English shell is locked in CI by `i18n_probe.py`.
The game was originally written in Chinese; translations to other languages are
welcome as contributions.

## 🤝 Contributing
This is a community co-creation project — PRs and ideas welcome from anyone.
- **Build:** `cd src && bash build.sh` → regenerates `yarbo_game.html` (edit `src/`, never the built file).
- **Ideas & chat:** [Discussions](https://github.com/Maxine-33/yarboworld/discussions).
- **Bugs & pitches:** [open an Issue](https://github.com/Maxine-33/yarboworld/issues/new/choose).
- Full guide: [CONTRIBUTING.md](CONTRIBUTING.md).

## License
Code under [MIT](LICENSE). Bundled Three.js (r128) is MIT — see [NOTICE](NOTICE).
Trademarks belong to their owner; this is a fan project.
