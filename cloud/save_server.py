#!/usr/bin/env python3
"""
Yarbo World — optional cloud-save server (unique save-code scheme). Self-host anywhere.
====================================================================
Identity = the **unique save code** the server issues, tag = "<nick>#<4-hex>" (nick is display-only and may repeat;
the # suffix is server-assigned to guarantee uniqueness). Save file = ~/yarbo-game/saves/<tag>.json.
Standard-library implementation (runs on py3.9); stores only the game-progress JSON + nick, collects no real identity/password.

Endpoints (CORS *):
  GET  /ping           -> {"ok":true,"saves":<save count>}
  POST /new            body {nick, data?} -> assign a unique tag -> {"ok":true,"tag":"alice#a1b2","nick":"alice"}
  GET  /save/<tag>     -> {"ok":true,"nick":"..","ts":"..","rev":N,"data":{..}} | 404
  POST /save/<tag>     body {nick?, data} -> {"ok":true,"ts":".."}   (only updates an already-existing tag)

Run: python3 save_server.py  (listens on PORT below). Point the game's cloudSaveURL at it.
"""
import json, os, re, secrets, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote

PORT = 9801
DIR = os.path.expanduser("~/yarbo-game/saves")
NICK_RE = re.compile(r'^[\w\-]{1,24}$')            # nick: 1-24 chars; \w is Unicode-aware in Py3 (accepts intl/CJK letters)
TAG_RE = re.compile(r'^[\w\-]{1,24}#[0-9a-f]{4}$')  # save code: nick#4-hex
MAX_BYTES = 400 * 1024

os.makedirs(DIR, exist_ok=True)

def tag_path(tag):
    return os.path.join(DIR, tag + ".json") if tag and TAG_RE.match(tag) else None

def mint_tag(nick):
    for _ in range(12):                                 # re-roll on collision (almost never happens)
        tag = "%s#%s" % (nick, secrets.token_hex(2))    # 4-hex-digit suffix
        p = os.path.join(DIR, tag + ".json")
        if not os.path.exists(p):
            return tag, p
    return None, None

def _atomic_write(p, obj):
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False)
    os.replace(tmp, p)

class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self._send(204, {})

    def _body(self):
        n = int(self.headers.get("Content-Length", 0))
        if n <= 0 or n > MAX_BYTES:
            return None
        try:
            o = json.loads(self.rfile.read(n))
            return o if isinstance(o, dict) else None
        except Exception:
            return None

    def _tag(self):
        parts = self.path.split("/save/", 1)
        return unquote(parts[1]) if len(parts) == 2 and parts[1] else None

    def do_GET(self):
        if self.path == "/ping":
            try: n = len([f for f in os.listdir(DIR) if f.endswith(".json")])
            except OSError: n = 0
            self._send(200, {"ok": True, "saves": n}); return
        tag = self._tag(); p = tag_path(tag)
        if not p:
            self._send(400, {"ok": False, "err": "bad tag"}); return
        if not os.path.exists(p):
            self._send(404, {"ok": False, "err": "no save"}); return
        try:
            with open(p, encoding="utf-8") as f:
                rec = json.load(f)
            ts = time.strftime("%Y-%m-%d %H:%M", time.localtime(os.path.getmtime(p)))
            self._send(200, {"ok": True, "nick": rec.get("nick", ""), "ts": ts,
                             "rev": (rec.get("data") or {}).get("rev", 0), "data": rec.get("data") or {}})
        except Exception:
            self._send(500, {"ok": False, "err": "read fail"})

    def do_POST(self):
        if self.path == "/new":
            b = self._body()
            nick = (b or {}).get("nick", "").strip()[:24] if b else ""
            if not NICK_RE.match(nick):
                self._send(400, {"ok": False, "err": "bad nick"}); return
            tag, p = mint_tag(nick)
            if not p:
                self._send(500, {"ok": False, "err": "mint fail"}); return
            data = b.get("data") if isinstance(b.get("data"), dict) else {}
            _atomic_write(p, {"nick": nick, "data": data})
            self._send(200, {"ok": True, "tag": tag, "nick": nick, "ts": time.strftime("%Y-%m-%d %H:%M")})
            return
        tag = self._tag(); p = tag_path(tag)
        if not p:
            self._send(400, {"ok": False, "err": "bad tag"}); return
        if not os.path.exists(p):                          # only update an existing save code, do not accept arbitrary new keys
            self._send(404, {"ok": False, "err": "no save (use /new)"}); return
        b = self._body()
        if b is None or not isinstance(b.get("data"), dict):
            self._send(400, {"ok": False, "err": "bad body"}); return
        nick = (b.get("nick") or tag.rsplit("#", 1)[0])[:24]
        _atomic_write(p, {"nick": nick, "data": b["data"]})
        self._send(200, {"ok": True, "ts": time.strftime("%Y-%m-%d %H:%M")})


if __name__ == "__main__":
    print("[gamesave] save dir %s  port %d  (unique tag = nickname#hex)" % (DIR, PORT))
    ThreadingHTTPServer(("0.0.0.0", PORT), H).serve_forever()
