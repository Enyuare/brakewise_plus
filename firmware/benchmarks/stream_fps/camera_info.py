#!/usr/bin/env python3
"""Ask the board (fw 3.7.7+) for its camera's adjustable controls: UDP "DEBUG camera"."""
import argparse, socket, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from stream_fps import app_key  # noqa: E402

a = argparse.ArgumentParser()
a.add_argument("--host", default="192.168.7.1")
a.add_argument("--key")
a = a.parse_args()
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
s.settimeout(2)
addr = (a.host, 5005)
s.sendto(f"HELLO {app_key(a.key)}".encode(), addr)
s.sendto(b"DEBUG camera", addr)
parts = {}
total = None
try:
    while total is None or len(parts) < total:
        d, _ = s.recvfrom(2048)
        if not d.startswith(b"DEBUG camera "):
            continue
        head, _, body = d.partition(b"\n")
        k, n = map(int, head.split()[2].split(b"/"))
        parts[k], total = body, n
except socket.timeout:
    pass
s.sendto(b"BYE", addr)
if not parts:
    sys.exit("no answer from the board")
print(b"".join(parts[k] for k in sorted(parts)).decode(errors="replace"), end="")
