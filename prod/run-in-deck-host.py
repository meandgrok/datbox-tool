#!/usr/bin/env python3
"""DATBOX -> The Deck Host. Same launch shape as THE FILE CABINET."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

PROD = Path(__file__).resolve().parent
SYS = PROD / "dbx_sys"
DECK = PROD.parents[2] / "Maker_CC" / "ROM_DECK" / "shell" / "deck_host.py"
PORT = os.environ.get("DBX_PORT", "43186")
URL = f"http://127.0.0.1:{PORT}/"
HEALTH = f"http://127.0.0.1:{PORT}/api/health"


def main() -> int:
    if not (SYS / "server.py").is_file():
        print("server missing", file=sys.stderr)
        return 1
    if not DECK.is_file():
        print(f"Deck Host missing: {DECK}", file=sys.stderr)
        return 1
    cmd = [
        sys.executable, str(DECK),
        "--title", "DATBOX",
        "--profile", "desk",
        "--width", os.environ.get("DBX_WIDTH", "1100"),
        "--height", os.environ.get("DBX_HEIGHT", "700"),
        "--url", URL,
        "--health", HEALTH,
        "--health-timeout", "20",
        "--spawn", f"{sys.executable} server.py",
        "--spawn-cwd", str(SYS),
    ]
    print("DATBOX - cc.dbx - Deck Host")
    return subprocess.call(cmd)


if __name__ == "__main__":
    raise SystemExit(main())
