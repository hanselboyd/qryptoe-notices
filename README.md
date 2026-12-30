# Qryptoe Cryptographic Notices

[![verify-hashes](https://github.com/hanselboyd/qryptoe-notices/actions/workflows/verify-hashes.yml/badge.svg)](https://github.com/hanselboyd/qryptoe-notices/actions/workflows/verify-hashes.yml)
[![License: CC BY 4.0](https://img.shields.io/badge/notice%20text-CC%20BY%204.0-lightgrey.svg)](https://creativecommons.org/licenses/by/4.0/)

Plain-language verdicts on cryptography headlines, published at **[qryptoe.com/notices](https://qryptoe.com/notices/)**.

Each notice answers one question for engineers, security leaders, auditors, and journalists: *does this claim require a change to your cryptography today?* Every notice is versioned, sourced, and hash-verifiable, so it can be quoted and cited with confidence.

## Verdicts

| Verdict | Meaning |
| --- | --- |
| **NO CHANGE** | The claim does not require an engineering change. These notices also appear on the Safe-to-Ignore Ledger. |
| **WATCH** | A dated standard, vendor roadmap, or publication worth tracking. Confirm exposure and keep existing plans current. It is not evidence of a deployed cryptographic break. |
| **ACT NOW** | Affected environments should begin assessment and coordinated migration planning. It does not mean emergency shutdown or indiscriminate algorithm replacement. |

## Editorial integrity

- **Permanent IDs.** Every notice has a permanent ID and anchor, for example [`QRYP-2026-001`](https://qryptoe.com/notices/#QRYP-2026-001). IDs are never renamed, reused, or deleted.
- **Visible corrections.** Published notices are never silently overwritten. A correction bumps `version` and appends a dated entry to `amendments`. The full revision history is in the [commit log for `notices.json`](https://github.com/hanselboyd/qryptoe-notices/commits/main/notices/notices.json).
- **Hash verification.** Each notice carries a SHA-256 hash of its canonical JSON. Readers can verify it in the browser on the notice page, and the [verify-hashes](.github/workflows/verify-hashes.yml) workflow re-checks every hash on each change.
- **Primary sources.** Every notice links to its sources over HTTPS.

## Citing a notice

Use the **Cite this notice** button on any notice to copy a ready-made citation, or follow this format:

```
Qryptoe. "QRYP-2026-001 (v1.1): <title>." Verdict: <verdict>. Published <date>. https://qryptoe.com/notices/#QRYP-2026-001 (SHA-256: <first 12 characters>…)
```

## Submit a claim for review

Seen a cryptography headline that needs a clear verdict? [Submit it here](https://github.com/hanselboyd/qryptoe-notices/issues/new/choose). Submissions are reviewed for potential inclusion as a NO CHANGE, WATCH, or ACT NOW notice.

## Privacy

The ordinary notices page sets no cookies and shows no ads. An optional community-review feature, disabled by default, uses essential session cookies after voluntary GitHub sign-in; see the [community-review candidate and deployment gates](docs/COMMUNITY-REVIEW.md). It counts copy and cite clicks per notice in aggregate only, without storing IP addresses, user agents, or any visitor identifier, and uses Cloudflare Web Analytics for page views.

## For maintainers

<details>
<summary>Repository layout, adding notices, and deployment</summary>

| Path | Purpose |
| --- | --- |
| `notices/` | Portal source: `index.html`, `styles.css`, `app.js`, `notices.json`, `build_hashes.py`, `_headers`. |
| `worker/index.js` | Cloudflare Worker serving the portal and the aggregate copy counter under `/notices/api/`. |
| `assets/` | Deployment copy generated from `notices/` by `scripts/sync-assets.py`. |
| `scripts/verify_hashes.py` | Standard-library hash verifier used in CI. |
| `tests/` | Playwright and API checks. |
| `wrangler.jsonc` | Worker configuration. Contains no secrets. |

**Add or correct a notice**

1. Edit `notices/notices.json`. For a correction, bump `version` and append an `amendments` entry. Never change an existing `id`.
2. Run `python3 notices/build_hashes.py`. Never edit `canonical_text` or `sha256` by hand.
3. Run `python3 notices/build_hashes.py --check`, then `python3 scripts/sync-assets.py`.
4. Deploy with `npx wrangler deploy`.

The hash covers `id, version, published_at, verdict, title, category, summary, applies_if, action_required, board_line, sources, amendments`, serialized as canonical JSON (sorted keys, compact separators, UTF-8, non-ASCII preserved).

Operational details (counter API, stats access, rollback) are in [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

</details>

## License

Notice text and content are licensed under [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/). Please attribute **Qryptoe** and link to the notice anchor. See [LICENSE](LICENSE).

## Contact

© 2026 Qryptoe · [qryptoe.com](https://qryptoe.com) · hello@qryptoe.com · (501) 564-4267
