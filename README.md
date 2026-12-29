# Qryptoe Cryptographic Notices

Source for the Cryptographic Notices portal at <https://qryptoe.com/notices/>, served by the Cloudflare Worker **`qryptoe-notices`**.

The portal is a static, single-page site. The Worker adds one small server feature: a cookie-free copy counter under `/notices/api/`. Hosting stays on Workers (not Cloudflare Pages). The main site (`qryptoe-site`) and `qryptoe-navigation` are separate Workers and are not part of this repository.

Notice text is licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Attribute **Qryptoe** and link to the notice anchor, for example [https://qryptoe.com/notices/#QRYP-2026-001](https://qryptoe.com/notices/#QRYP-2026-001). See [LICENSE](LICENSE).

## Verdict stamps

Each notice carries one of three verdicts:

- **NO CHANGE** — the claim does not require an engineering change. These notices also appear on the Safe-to-Ignore Ledger so teams can answer questions quickly.
- **WATCH** — a dated standard, vendor roadmap, or publication to track. Confirm exposure and keep existing plans current; this is not evidence of a deployed cryptographic break.
- **ACT NOW** — affected environments should begin assessment and coordinated migration planning. It does not mean emergency shutdown or indiscriminate algorithm replacement.

## Permanent IDs

A notice `id` and its `#` anchor (`https://qryptoe.com/notices/#QRYP-2026-001`) are permanent. Once a notice is live, never rename, reuse, or delete its ID. Corrections are never silently overwritten: bump `version`, edit the text, and append an `amendments` entry, then re-run `python3 notices/build_hashes.py`. The [verify-hashes](.github/workflows/verify-hashes.yml) workflow checks `canonical_text` and `sha256` on pushes and pull requests that touch the notice data or hash scripts.

## Structure

| Path | Purpose |
| --- | --- |
| `notices/index.html` | Page shell and CSP meta tag. |
| `notices/styles.css` | Design tokens, layout, responsive and print styles. |
| `notices/app.js` | Renders notices from `notices.json`; copy, cite, link, and hash verification; reports successful copies to the counter. |
| `notices/notices.json` | All published notices (currently 5), including generated `canonical_text` and `sha256`. |
| `notices/build_hashes.py` | Regenerates `canonical_text` and `sha256` deterministically. |
| `notices/_headers` | Response headers for `/notices/*`, including the Content-Security-Policy. |
| `notices/README.md` | Portal notes carried over from the original notices folder. |
| `worker/index.js` | Worker module: copy counter API, static assets for everything else. |
| `scripts/sync-assets.py` | Copies the served files from `notices/` into `assets/` for deployment. |
| `scripts/verify_hashes.py` | Stdlib verifier used by the verify-hashes GitHub Actions workflow. |
| `assets/` | Deployment directory generated from `notices/`. `assets/_headers` holds the header rules; `assets/notices/` is served at `/notices/`. |
| `wrangler.jsonc` | Worker name, assets binding, `run_worker_first` for `/notices/api/*`, KV binding `COPY_COUNTS`, and the two existing routes. Contains no secrets. |
| `tests/` | Playwright suites and a curl API check. |

`notices/_headers` lives with the portal source. Cloudflare only reads `_headers` from the root of the assets directory, so `scripts/sync-assets.py` copies it to `assets/_headers`. Do not deploy `notices/` itself as the assets directory.

## Add a notice

1. Append an object to `notices/notices.json` with: `id`, `version` (string, e.g. `"1.0"`), `published_at` (`YYYY-MM-DD`), `reviewed_next`, `verdict` (`NO CHANGE`, `WATCH`, or `ACT NOW`), `safe_to_ignore` (boolean), `ignore_reason` (for ledger entries), `title`, `category`, `summary`, `applies_if`, `action_required`, `board_line`, `sources` (`https://` only), `amendments`.
2. Run `python3 notices/build_hashes.py`. Never type or edit `canonical_text` or `sha256` by hand.
3. Check with `python3 notices/build_hashes.py --check` (exit 0 when every hash is current). The same check is run in CI by `python3 scripts/verify_hashes.py`.
4. Run `python3 scripts/sync-assets.py`, then deploy.

The hash covers exactly: `id, version, published_at, verdict, title, category, summary, applies_if, action_required, board_line, sources, amendments`. It is SHA-256 over canonical JSON (sorted keys, compact separators, UTF-8, non-ASCII preserved).

## Never change IDs

A notice `id` is its permanent anchor (`https://qryptoe.com/notices/#QRYP-2026-001`). Once a notice is live, never rename, reuse, or delete its ID. To correct a published notice, bump `version` (for example `"1.0"` to `"1.1"`), edit the text, append an entry to `amendments`, and re-run `python3 notices/build_hashes.py`.

Before editing, make sure `notices/notices.json` matches the live file (`curl -s https://qryptoe.com/notices/notices.json`) so no published notice is dropped.

## Deploy

```bash
python3 notices/build_hashes.py --check
python3 scripts/sync-assets.py
npx wrangler deploy
```

Deploy only the `qryptoe-notices` Worker. The routes in `wrangler.jsonc` are the two routes already attached to it:

- `qryptoe.com/notices`
- `qryptoe.com/notices/*`

Do not add a `qryptoe.com/api/*` route. The counter is intentionally under `/notices/api/` so it cannot shadow the homepage.

After deploying, check that `/notices/` returns 200, `/notices` redirects (307) to `/notices/`, all notices render and verify, and `https://qryptoe.com/` is unchanged.

## Copy counter

Cookie-free aggregate counts of successful **Copy line**, **Copy link**, and **Cite this notice** clicks. No cookies are read or set, and no IP address, User-Agent, or other visitor identifier is stored. Only keys of the form `count:<notice id>:<action>` are written to the KV namespace `COPY_COUNTS`.

Counts are approximate. Each increment is a best-effort read-modify-write, so simultaneous clicks on the same key can be lost, and KV is eventually consistent.

| Endpoint | Behavior |
| --- | --- |
| `POST https://qryptoe.com/notices/api/event` | Body `{ "id": "QRYP-YYYY-NNN", "action": "copy_line" \| "copy_link" \| "cite" }`. Same-origin only (`Origin`, or `Referer` when `Origin` is absent, must be `https://qryptoe.com`; otherwise 403). Body over 1 KB is 413. Invalid JSON, invalid action, malformed id, or an id not present in `notices.json` is 400. Success is 204. If `COPY_COUNTS` is unbound, the response is still 204 and nothing is counted. |
| `GET https://qryptoe.com/notices/api/stats` | Requires `Authorization: Bearer <STATS_TOKEN>`. Returns totals per notice and action with `Cache-Control: no-store`. If `STATS_TOKEN` is not set, returns 503 `{"error":"STATS_TOKEN not configured"}`. A missing or wrong token returns 401. The comparison is constant-time. |

`app.js` sends the event with a fire-and-forget `fetch` after a successful copy. Failures are ignored and never affect the page. The existing CSP `connect-src 'self'` already allows this request.

### Set STATS_TOKEN

The secret is not in this repository and should not be committed. Set it yourself:

1. Cloudflare dashboard → **Workers & Pages** → **qryptoe-notices** → **Settings** → **Variables and Secrets** → **Add**.
2. Type **Secret**, name `STATS_TOKEN`, value a strong random string that you keep. Save.

Or, from a machine where you are logged in to Wrangler: `npx wrangler secret put STATS_TOKEN` (Wrangler prompts for the value).

Read the stats:

```bash
curl -H "Authorization: Bearer YOUR_STATS_TOKEN" https://qryptoe.com/notices/api/stats
```

## Rollback

Roll `qryptoe-notices` back by deploying an earlier version at 100%:

| Version | Id | Notes |
| --- | --- | --- |
| 7 | `a2c55e2e-9ae1-443d-9b97-71ba76ba1dd2` | Copy counter added (deployment `2c860cd6-1e3b-4c22-acd6-1f6d79ea977d`). |
| 6 | `68e86e49-ee3a-413b-9757-bf30f70f004c` | Previous live version, before the counter. Visible Cite this notice button beside Copy line. Rollback target for the counter change. |
| 5 | `20f2d7de-ffaf-423c-8aed-e183b4edcdfe` | Citation corrections, v1.1. |
| 4 | `ff61aafa-ea99-4aea-9153-1187b8833abb` | Cloudflare Web Analytics allowed in the CSP. |
| 3 | `3fe38cb5-d656-461c-8af0-21c4506401e1` | Portal UI refresh. |
| 2 | `cf9f8ef9-2990-4f1f-b389-d1160c5f4a69` | Added QRYP-2026-002 and QRYP-2026-003. |
| 1 | `5e7927d3-ab12-4cbe-b903-d169de9cbcdf` | Initial version. |

Dashboard: Workers & Pages → `qryptoe-notices` → Deployments → roll back to the chosen version.

API:

```
POST /accounts/<account_id>/workers/scripts/qryptoe-notices/deployments
{ "strategy": "percentage", "versions": [{ "version_id": "68e86e49-ee3a-413b-9757-bf30f70f004c", "percentage": 100 }] }
```

Do not delete the routes or the Worker. That would take `/notices/` offline.

## Tests

```bash
npm install --no-save playwright
npx playwright install chromium
python3 scripts/sync-assets.py
npx wrangler dev --local --port 8877
# in another shell
node tests/test-portal-live.js http://127.0.0.1:8877/notices/ local
bash tests/api-checks.sh http://127.0.0.1:8877
node tests/test-counter-live.js https://qryptoe.com/notices/
```

The counter only accepts `https://qryptoe.com` as the origin, so browser checks that expect the counter POST to return 204 must run against the live site. On local `wrangler dev`, copy clicks are rejected with 403 by design, and Chromium logs those failed requests as console errors. Set `CHROME_PATH` if Playwright should use a specific Chrome binary.
