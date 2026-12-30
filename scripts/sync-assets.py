#!/usr/bin/env python3
"""Assemble ./assets for deployment from ./notices.

Copies the served portal files into assets/notices/ and notices/_headers to
assets/_headers, which is where Cloudflare Workers static assets reads header
rules. Source-only files (build_hashes.py, README.md, _headers) are not served.
"""
import os
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "notices")
DST = os.path.join(ROOT, "assets")
SERVED = ("index.html", "styles.css", "app.js", "integrity.js", "reviews.js", "notices.json")

os.makedirs(os.path.join(DST, "notices"), exist_ok=True)
for name in SERVED:
    shutil.copyfile(os.path.join(SRC, name), os.path.join(DST, "notices", name))
shutil.copyfile(os.path.join(SRC, "_headers"), os.path.join(DST, "_headers"))
print("assets ready:", ", ".join("/notices/" + n for n in SERVED), "and /_headers rules")
