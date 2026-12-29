#!/usr/bin/env python3
"""Verify Qryptoe notice canonical_text and SHA-256 digests.

Stdlib only. For every entry in notices/notices.json this rebuilds
canonical JSON over exactly the fields used by notices/build_hashes.py:

    id, version, published_at, verdict, title, category, summary,
    applies_if, action_required, board_line, sources, amendments

using json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False),
then SHA-256 of the UTF-8 bytes. Exits 1 if any canonical_text or sha256
does not match, or if any id is duplicated.

Usage:
    python3 scripts/verify_hashes.py
"""
from __future__ import annotations

import hashlib
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NOTICES_PATH = os.path.join(ROOT, "notices", "notices.json")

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


def main() -> int:
    with open(NOTICES_PATH, encoding="utf-8") as fh:
        notices = json.load(fh)
    if not isinstance(notices, list):
        print("notices.json must contain a JSON array", file=sys.stderr)
        return 2

    ids = [n.get("id") if isinstance(n, dict) else None for n in notices]
    if len(ids) != len(set(ids)):
        print("duplicate notice ids found", file=sys.stderr)
        return 1

    failed = []
    for notice in notices:
        if not isinstance(notice, dict):
            print("FAIL  <non-object entry>", file=sys.stderr)
            failed.append("<non-object>")
            continue
        notice_id = notice.get("id")
        try:
            text = canonical_text(notice)
        except KeyError as err:
            print(f"FAIL  {notice_id}  {err}", file=sys.stderr)
            failed.append(str(notice_id))
            continue
        digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
        text_ok = notice.get("canonical_text") == text
        hash_ok = notice.get("sha256") == digest
        if text_ok and hash_ok:
            print(f"PASS  {notice_id}  {digest}")
        else:
            reasons = []
            if not text_ok:
                reasons.append("canonical_text mismatch")
            if not hash_ok:
                reasons.append("sha256 mismatch")
            print(f"FAIL  {notice_id}  {digest}  ({', '.join(reasons)})")
            failed.append(str(notice_id))

    if failed:
        print("verification failed: " + ", ".join(failed), file=sys.stderr)
        return 1
    print(f"all {len(notices)} notices verified")
    return 0


if __name__ == "__main__":
    sys.exit(main())
