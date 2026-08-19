#!/bin/bash
# Build: concatenate the three source files + three.js into the single-file yarbo_game.html
# Writes directly to the top-level canonical playable file ../yarbo_game.html (src/ holds source only, no build artifacts)
cd "$(dirname "$0")"
python3 - <<'PYEOF'
parts = []
parts.append(open('head.html').read())
parts.append('<script>\n' + open('three.min.js').read() + '\n</script>\n')
import os
_src = ['arm_bridge_client.js', 'game_a_v3.js', 'game_b.js', 'game_time.js']  # bridge client must come before game_b.js
if os.path.exists('game_life.js'): _src.append('game_life.js')
if os.path.exists('game_juice.js'): _src.append('game_juice.js')
if os.path.exists('game_cloud.js'): _src.append('game_cloud.js')
parts.append('<script>\n' + '\n'.join(open(f).read() for f in _src) + '\n</script>\n')
print('  sources:', ' + '.join(_src))
html = '\n'.join(parts)
_out = os.path.join('..', 'yarbo_game.html')   # top-level canonical playable file
open(_out, 'w').write(html)
print(f'built {os.path.abspath(_out)} ({len(html)} bytes)')
PYEOF
