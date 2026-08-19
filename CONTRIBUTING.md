# Contributing to Yarbo World

Thanks for wanting to help! This is a community-driven, **unofficial fan project** —
not affiliated with or endorsed by Yarbo. Everyone is welcome: code, art ideas,
translations, level/quest design, bug reports, or just playing and telling us what
felt off.

## Ways to contribute

- 🐛 **Report a bug** — open an [Issue](../../issues/new/choose) (there's a template).
- 💡 **Pitch an idea** — a new neighbor, quest, module, or mechanic? Start a
  [Discussion](../../discussions) or open an idea Issue.
- 🌍 **Translate** — the game ships in English; other languages are very welcome
  (see *Localization* below).
- 🔧 **Send a pull request** — fixes, content, polish. See below.

## Project layout

```
src/                 # game source (edit here, NOT the built file)
  head.html          # title screen + HUD shell + CSS
  game_a_v3.js       # world / robot / modules / props
  game_b.js          # dialogue, story arcs, personas, HUD logic
  game_time.js       # day/night + seasons
  game_life.js       # NPC schedules + dynamic dialogue
  game_juice.js      # coins, shop, dex, daily, invites
  game_cloud.js      # optional cloud save (off by default)
  arm_bridge_client.js  # optional: drive a real SO-101 arm
  three.min.js       # bundled engine (Three.js r128, MIT)
  build.sh           # concatenates the above -> ../yarbo_game.html
cloud/save_server.py # optional self-hosted save server (stdlib only)
qa/                  # headless Playwright checks (see below)
yarbo_game.html      # BUILT single-file game (generated; do not hand-edit)
index.html           # landing redirect for GitHub Pages
```

## Build & run

```bash
cd src && bash build.sh     # regenerates ../yarbo_game.html
```
Then open `yarbo_game.html` in any modern browser. It's a single offline file —
no server, no build toolchain, no dependencies.

**Always edit files in `src/` and rebuild** — never hand-edit `yarbo_game.html`,
it's generated and your change would be overwritten.

## Quality gates (please run before a PR)

```bash
pip install playwright && python -m playwright install chromium
cp yarbo_game.html qa/
python qa/i18n_probe.py      # localization gate: fails on any Chinese in the shell
python qa/observe_card.py    # physics sanity (no clipping / floating / camera bugs)
python qa/exp_probe.py       # experience metrics (feedback density, no-stuck, perf)
```

## Localization

The rendered UI shell must stay English (enforced by `qa/i18n_probe.py`). If you're
adding a new language, do it as a layer/toggle rather than replacing the English
strings, so the gate keeps passing.

## Pull request checklist

1. Fork, then branch off `main`.
2. Make changes in `src/` (and `cloud/` or `qa/` if relevant).
3. `cd src && bash build.sh` and commit the regenerated `yarbo_game.html` too.
4. Run the QA gates above; make sure they pass.
5. Open a PR describing what you changed and why. Screenshots/GIFs are gold.

## A note on branding

Keep it clearly **unofficial**. Don't present the project (or forum/community posts
about it) as coming from Yarbo. "Yarbo" and related names are trademarks of their
owner and are used here only as fan homage — see [NOTICE](NOTICE).

Have fun. 🌱
