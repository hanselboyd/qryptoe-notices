#!/usr/bin/env python3
"""Compute deterministic SHA-256 digests for Qryptoe notices.

For each notice, the canonical text is the canonical JSON serialization
(sorted keys, compact separators, UTF-8, non-ASCII preserved) of exactly:

    id, version, published_at, verdict, title, category, summary, applies_if,
    action_required, board_line, sources, amendments

The script writes ``canonical_text`` and ``sha256`` back into notices.json.
Never edit those two fields by hand; re-run this script after any change.

Usage:
    python3 build_hashes.py            # update notices.json in place
    python3 build_hashes.py --check    # verify only; exit 1 if stale
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
NOTICES_PATH = os.path.join(HERE, "notices.json")

CANONICAL_FIELDS = (
    "id",
    "version",
    "published_at",
    "verdict",
    "title",
    "category",
    "summary",
    "applies_if",
    "action_required",
    "board_line",
    "sources",
    "amendments",
)


def canonical_text(notice: dict) -> str:
    missing = [f for f in CANONICAL_FIELDS if f not in notice]
    if missing:
        raise KeyError(f"{notice.get('id', '<unknown>')}: missing fields {missing}")
    subset = {f: notice[f] for f in CANONICAL_FIELDS}
    return json.dumps(subset, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def main(argv: list[str]) -> int:
    check_only = "--check" in argv[1:]
    with open(NOTICES_PATH, encoding="utf-8") as fh:
        notices = json.load(fh)
    if not isinstance(notices, list):
        print("notices.json must contain a JSON array", file=sys.stderr)
        return 2

    ids = [n.get("id") for n in notices]
    if len(ids) != len(set(ids)):
        print("duplicate notice ids found", file=sys.stderr)
        return 2

    stale = []
    for notice in notices:
        text = canonical_text(notice)
        digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
        if notice.get("canonical_text") != text or notice.get("sha256") != digest:
            stale.append(notice.get("id"))
        if not check_only:
            notice["canonical_text"] = text
            notice["sha256"] = digest
        print(f"{notice.get('id')}  v{notice.get('version')}  {digest}")

    if check_only:
        if stale:
            print("stale or missing hashes: " + ", ".join(map(str, stale)), file=sys.stderr)
            return 1
        print("all hashes current")
        return 0

    payload = json.dumps(notices, indent=2, ensure_ascii=False) + "\n"
    fd, tmp = tempfile.mkstemp(dir=HERE, prefix=".notices.", suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(payload)
    os.replace(tmp, NOTICES_PATH)
    print(f"wrote {NOTICES_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
