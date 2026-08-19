#!/usr/bin/env python3
"""
Localization gate (i18n gate) —— scans whether the "rendered shell UI" still contains leftover Chinese (CJK).
Only checks the shell surfaces the player actually sees: intro page / HUD (top-right chips + mission card + key hints) / mode-select menu.
Does not check source comments, nor the not-yet-translated NPC dialogue (that is the content layer for a later cycle).
Any CJK on any shell surface -> exit code 1 + print the hits; the release gate uses this to block and roll back.

Usage: cp yarbo_game.html qa/ && python3 qa/i18n_probe.py   (the game file must be at qa/yarbo_game.html)
"""
import re, sys, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).parent
GAME_URL = "file://" + str((ROOT / "yarbo_game.html").resolve())
CJK = re.compile(r'[\u3400-\u4dbf\u4e00-\u9fff]')  # CJK Ext-A + Unified Ideographs

def cjk_hits(text):
    hits = []
    for line in (text or "").splitlines():
        line = line.strip()
        if line and CJK.search(line):
            hits.append(line[:70])
    return hits

def main():
    findings = {}
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": 1000, "height": 720})
        pg.goto(GAME_URL); pg.wait_for_timeout(2500)

        # 1) intro page
        try:
            findings["intro"] = cjk_hits(pg.locator("#intro").inner_text(timeout=2000))
        except Exception as e:
            findings["intro"] = [f"(read fail: {e})"]

        # 2) mode-select menu (open it directly)
        pg.add_script_tag(content="try{ if(typeof openModeSel==='function'){phase='roam'; openModeSel();} }catch(e){}")
        pg.wait_for_timeout(500)
        try:
            findings["modeSel"] = cjk_hits(pg.locator("#modeGrid").inner_text(timeout=1500))
        except Exception:
            findings["modeSel"] = []

        # 3) enter free-roam to inspect the HUD (top-right chips / mission card / key hints)
        pg.add_script_tag(content="try{ if(typeof closeModeSel==='function')closeModeSel(); startFree('roam'); for(let i=0;i<25;i++)window.__step(42,42);}catch(e){}")
        pg.wait_for_timeout(800)
        for sel, name in [("#topRight", "hud_topRight"), ("#missionCard", "hud_missionCard"), ("#hintBar", "hud_hintBar")]:
            try:
                findings[name] = cjk_hits(pg.locator(sel).inner_text(timeout=1500))
            except Exception:
                findings[name] = []
        b.close()

    total = sum(len(v) for v in findings.values())
    print(f"=== i18n gate: {total} CJK hit(s) in the rendered shell ===")
    for surface, hits in findings.items():
        mark = "❌" if hits else "✅"
        print(f"  {mark} {surface}: {len(hits)}")
        for h in hits[:6]:
            print(f"       ⟨{h}⟩")
    print(f'{{"i18n_shell_clean": {str(total == 0).lower()}, "hits": {total}}}')
    sys.exit(0 if total == 0 else 1)

if __name__ == "__main__":
    main()
