# Qryptoe Cryptographic Notices

Static, zero-backend notices portal served at <https://qryptoe.com/notices/>.
No build step, no server code, and no external fonts. The portal's own files include no third-party scripts. Cloudflare injects Cloudflare Web Analytics for visitor analytics; the CSP allows only that analytics service (https://static.cloudflareinsights.com for scripts, and https://cloudflareinsights.com and same-origin /cdn-cgi/rum for connections). If you change the CSP, update both the _headers rules and the CSP meta tag in index.html.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page shell (top bar, hero, filters, ledger, conversion panel, footer) and a CSP meta tag. |
| `styles.css` | Design tokens, layout, `:target` highlight, responsive rules, `@media print` (letter, 0.6in margins). |
| `app.js` | Loads `notices.json` and renders cards, filters, search, ledger, copy/cite/verify actions. Uses `createElement`/`textContent` only and links only `https://` URLs. |
| `notices.json` | Notice data, including generated `canonical_text` and `sha256`. |
| `build_hashes.py` | Regenerates `canonical_text` and `sha256` deterministically. |

## Hosting (as deployed)

- Cloudflare account `b89223282223ee6997bdbc6b27407a12`, zone `qryptoe.com` (`8f650defe204222757896d27825d3429`).
- The main site is the Worker `qryptoe-site` (custom domains `qryptoe.com`, `www.qryptoe.com`). A separate Worker, `qryptoe-navigation`, runs on route `qryptoe.com/*` and adds the "Notices" link to the main site's navigation.
- The portal is an assets-only Worker named **`qryptoe-notices`**, attached to routes:
  - `qryptoe.com/notices` (route id `e5110e4026ae4b6b93abc861b469d389`)
  - `qryptoe.com/notices/*` (route id `2fe72a11737547ca87a92d5d77cefe99`)
- Asset paths are stored under `/notices/...`, so the upload directory must contain a `notices/` folder. `html_handling: auto-trailing-slash` makes `/notices` redirect (307) to `/notices/`.
- Response headers (including the CSP) come from the Worker's `_headers` asset rules for `/notices/*`.

Current deployment:

| Item | Id |
| --- | --- |
| Deployment | `767c36cf-6f1f-4ca2-8c73-fbe0f1cb3782` |
| Version 6 (live, visible Cite this notice button beside Copy line) | `68e86e49-ee3a-413b-9757-bf30f70f004c` |
| Version 5 (previous live, citation corrections to QRYP-2026-001, QRYP-2027-001 and QRYP-2027-002, v1.1; deployment `e465c4a4-b3c8-4d60-bd4b-61066fb9f10d`) | `20f2d7de-ffaf-423c-8aed-e183b4edcdfe` |
| Version 4 (previous live, Cloudflare Web Analytics enabled; deployment `81846356-8cd6-4769-ac5e-f11e77391a24`) | `ff61aafa-ea99-4aea-9153-1187b8833abb` |
| Version 3 (previous live, before analytics; deployment `07707f31-fb6a-4b5a-a516-97454c45c50f`) | `3fe38cb5-d656-461c-8af0-21c4506401e1` |
| Version 2 ("QRYP-EDITORIAL-001 add QRYP-2026-002 and QRYP-2026-003") | `cf9f8ef9-2990-4f1f-b389-d1160c5f4a69` |
| Version 1 (initial) | `5e7927d3-ab12-4cbe-b903-d169de9cbcdf` |

## Add a notice

1. Append an object to `notices.json` with: `id`, `version` (string, e.g. `"1.0"`), `published_at` (`YYYY-MM-DD`), `reviewed_next`, `verdict` (`NO CHANGE`, `WATCH`, or `ACT NOW`), `safe_to_ignore` (boolean), `ignore_reason` (for ledger entries), `title`, `category`, `summary`, `applies_if` (array), `action_required`, `board_line`, `sources` (array of `{label, url}`, `https://` only), `amendments` (array).
2. Run `python3 build_hashes.py`. Never type or edit `canonical_text` or `sha256` by hand.
3. Check: `python3 build_hashes.py --check` exits 0 when every hash is current.
4. Preview locally: from the parent folder of `notices/`, run `python3 -m http.server 8000` and open <http://localhost:8000/notices/>.

The hash covers exactly these fields: `id, version, published_at, verdict, title, category, summary, applies_if, action_required, board_line, sources, amendments`. It is SHA-256 over `json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)` encoded as UTF-8. `reviewed_next`, `safe_to_ignore`, and `ignore_reason` are not hashed.

## Never change IDs

A notice `id` is its permanent anchor (`https://qryptoe.com/notices/#QRYP-2026-001`). Once a notice is live, never rename, reuse, or delete its ID. To correct a published notice, bump `version` (e.g. `"1.0"` → `"1.1"`), edit the text, append an entry to `amendments` describing the correction (e.g. `{"date": "2027-01-15", "version": "1.1", "note": "..."}`), then re-run `python3 build_hashes.py`. The digest changes with the content, which is expected.

## Redeploy

Deploy only to the `qryptoe-notices` Worker. Never deploy to `qryptoe-site`, `qryptoe-navigation`, or the zone DNS.

**Important:** `notices.json` on the live portal contains every published notice, including notices added after the initial three (QRYP-2026-002 and QRYP-2026-003). Before redeploying, start from the live `notices.json` (`curl -s https://qryptoe.com/notices/notices.json`) so no published notice is dropped.

With Wrangler (assets-only Worker):

```bash
mkdir -p dist/notices
cp index.html styles.css app.js notices.json dist/notices/
cat > dist/_headers <<'H'
/notices/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Strict-Transport-Security: max-age=31536000
  Content-Security-Policy: default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self'; img-src 'self' data:; connect-src 'self' https://cloudflareinsights.com; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
H
cat > wrangler.jsonc <<'W'
{ "name": "qryptoe-notices", "compatibility_date": "2026-12-01",
  "assets": { "directory": "./dist", "html_handling": "auto-trailing-slash" } }
W
npx wrangler deploy
```

Do not add routes in this config unless you have confirmed the two existing routes above; Wrangler leaves existing routes alone when none are declared.

Without Wrangler, use the Workers API direct-upload flow: `POST /accounts/{account_id}/workers/scripts/qryptoe-notices/assets-upload-session` with the manifest (paths start with `/notices/`; hash = first 32 hex chars of BLAKE3 of `base64(file bytes) + extension`), upload the missing buckets to `/accounts/{account_id}/workers/assets/upload?base64=true`, create a version with `POST .../qryptoe-notices/versions` (metadata `assets.jwt` = completion token, `assets.config.html_handling = "auto-trailing-slash"`, `assets.config._headers` = the `_headers` text), then deploy it with `POST .../qryptoe-notices/deployments`.

After deploying, check: `/notices/` returns 200, `/notices` redirects to `/notices/`, `styles.css`, `app.js`, and `notices.json` load, every notice verifies, and `https://qryptoe.com/` is unchanged.

## Roll back

Roll the `qryptoe-notices` Worker back to version 5 (the previous live version, with the v1.1 citation corrections and Cloudflare Web Analytics, before the visible Cite button was added) by creating a deployment that points 100% at it:

```
POST /accounts/b89223282223ee6997bdbc6b27407a12/workers/scripts/qryptoe-notices/deployments
{ "strategy": "percentage", "versions": [{ "version_id": "20f2d7de-ffaf-423c-8aed-e183b4edcdfe", "percentage": 100 }] }
```

Or in the Cloudflare dashboard: Workers & Pages → `qryptoe-notices` → Deployments → roll back to version 5. Earlier versions are listed in the table above. Do not delete the routes or the Worker; that would take `/notices/` offline (it would fall through to the main site).
