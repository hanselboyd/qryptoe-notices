# QRYP-REVIEW-001 — evidence-based community review

**Disposition: engineering candidate; NOT authorized to enable in production.**
The five notices on the main baseline are unchanged. This work does not publish QRYP-2026-004, change verdicts, or modify the copy counter. The feature is disabled unless every required binding is present and `REVIEW_ENABLED` is exactly `true`.

## Contract

- **Corroborate**: agreement, optional supporting evidence. Not a verification result.
- **Challenge**: exact claim field, substantive explanation (20–3,000 characters), public HTTPS source or reproducible test link, proposed correction (10–1,500 characters). Both client and server gate submission; the latter is authoritative. URLs are syntactically checked but are not automatically fetched, verified or deemed safe.
- **Insufficient evidence**: optional explanation and link. Not a negative vote.
- All three require real GitHub authentication, publication consent, and a current notice ID/version/full SHA-256. The Worker re-hashes canonical text and rejects stale submissions. One submission per stable GitHub numeric account ID and revision; repeated submissions are not silently overwritten.
- Every submission is **private/pending** until an independently authenticated editor publishes it. Editors may reject or redact. No self-moderation. Only published content is visible; redacted entries retain public non-identifying revision/decision metadata. Rejected submissions stay private. A published review means the editorial moderation gate passed, not that its evidence has been independently proven.
- No vote percentages, scoring, automated conclusions, or changes to notices. Any confirmed correction follows the original notice amendment procedure: new version, dated amendment, regenerated SHA-256. A challenge never changes the published verdict automatically.
- Review rows, revision snapshots and decision events are append-only through the application, with SQLite triggers. This is **not** cryptographically signed, independently timestamped, or immutable against database administrators. Backups, retention, and a legally reviewed erasure process are required before public intake.
- The feature does not accept attachments, execute code, or fetch evidence links. Treat all external evidence as untrusted. Reviewers may not submit credentials, confidential data, personal information about others, or non-public reports.

## OAuth and deployment setup (staging first)

1. Keep main and the currently deployed Worker unchanged. Create a separate, authorized staging Worker and D1 database. Do not attach the production routes or the production COPY_COUNTS namespace to staging; use disposable independent bindings. Use its assigned HTTPS origin as `REVIEW_ORIGIN` (exact origin, no trailing slash). Keep the standard Worker-first API routing and generated assets. A local/mock check is not real staging.
2. Create a **new dedicated GitHub OAuth App** in your GitHub developer settings. Use staging homepage `https://<staging-host>/notices/` and exact callback `https://<staging-host>/notices/api/review/callback`. For eventual production create a distinct dedicated app with homepage `https://qryptoe.com/notices/` and callback `https://qryptoe.com/notices/api/review/callback`. Do not reuse an app with broader scopes.
3. Apply `migrations/0001_notice_reviews.sql` to the **new** D1 database (Wrangler D1 migrations or a reviewed configuration). Add a `d1_databases` binding named `REVIEW_DB` with the *actual* database ID/name. No fabricated database ID is committed.
4. Configure `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` as Worker secrets using the Cloudflare dashboard or secure Wrangler prompt. Never paste credentials into chat, GitHub source, logs, or URLs. Configure `REVIEW_EDITOR_IDS` to a comma-separated list of stable numeric GitHub account IDs, independently verified; not handles. Use two accounts for testing so contributors cannot moderate their own submissions. No repository access, email scope or GitHub token persistence. OAuth state is browser-bound, single-use, ten minutes; PKCE S256; session is opaque, hashed in DB, HttpOnly/Secure/SameSite=Lax, expires in 24 hours.
5. Before enabling, configure edge rate limiting and abuse protection for OAuth start/callback and POST endpoints; set limits and traffic alerting in staging and verify they work. The application enforces one response per account/revision but cannot stop multi-account abuse or unauthenticated denial of service by itself. Configure log redaction so callback query strings, session cookies, secrets, evidence and private submissions are not captured in telemetry. Verify expired OAuth/session cleanup (on sign-in, plus scheduled operational cleanup when traffic is low).
6. Update the public privacy notice and moderation/appeal/contact policy, choose retention and deletion procedures, review publication/consent terms, finalize editorial reviewers. Ensure backups and a controlled administrator erasure/redaction procedure are tested. Redaction hides public content but does not erase stored content. No production public intake before these controls are approved.
7. Enable only in staging (`REVIEW_ENABLED=true`), validate actual GitHub consent shows no additional permissions, actual callbacks, D1 behavior and the tests below. If security, UI, privacy or abuse gates fail, disable and retain existing notices.
8. Production enablement requires separate explicit go/no-go. Compare live notice catalog with current main; preserve all notices and their hashes, including any later publication. Confirm rollback target and test the kill switch: set `REVIEW_ENABLED=false`, then confirm UI/HTTP submissions are disabled while original notice operations still work. Do not delete the existing Worker or routes.

## Qualification

Run from repository root:

```bash
node --test tests/reviews.test.mjs
node --check worker/reviews.js
node --check notices/reviews.js
python3 notices/build_hashes.py --check
python3 scripts/sync-assets.py
python3 scripts/verify_hashes.py
node tests/reviews-browser.cjs
```

Node 24 uses real in-memory SQLite with a D1-binding adapter, mocked GitHub and a fixture catalog. It tests application/SQL semantics, not the Cloudflare D1 service or real GitHub OAuth. Browser harness needs Playwright and installed Chromium; it mocks APIs, tests challenge required fields, submission digest binding, safe text handling, responsive layout, signed-out gating and disabled UI. It does not establish real integration. Run on desktop and mobile reference browsers and run the existing portal/counter suites. Record all failures alongside successes.

Acceptance gates for real staging: successful account sign-in, consent, logout/expiry and replay rejection; two independent accounts; actual D1 concurrent duplicate prevention; moderator permissions and separate editor; no stored OAuth access tokens; pending/publish/reject/redact behavior and revision history; stale revision/unknown ID rejection; CSRF and input abuse tests; accessibility and responsive UI; retention/backup/redaction and rate limit tests; existing hash/copy/cite/filter/ledger tests; verified kill switch. Record evidence and keep production disabled until approved.

## API endpoints

All under `/notices/api/review/`. GET session returns whether enabled and signed-in identity; GET history shows only moderated records and redaction markers; POST start initiates GitHub sign-in; GET callback consumes OAuth state; POST submit validates and stores a pending review; POST logout invalidates session; GET queue and POST moderate require configured editor account. POST routes require exact same-origin Origin and JSON. All responses are no-store. No cross-origin resource access or arbitrary redirect destinations.

See [GitHub OAuth authorization](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) and [Cloudflare D1 binding](https://developers.cloudflare.com/d1/worker-api/d1-database/) for provider reference.

### Initial candidate evidence (2026-12-29)

Baseline main commit `752c22adb25a05d61723e24a967169282f029b98`. Both notice JSON files remain byte-identical to baseline, SHA-256 `9bb9fef1ea5eabf317b5d3a8cdf0641a7aa54c5b46903e3fce06d37557899311`. Notice hashes: 5/5 current and independently verified. Node SQL/API harness: 13/13 groups passed. JavaScript syntax checks passed. Deployment assets synchronized. Browser harness launch blocked: Playwright Chromium executable absent; system Chromium wrapper also lacks the binary. No actual browser, Cloudflare D1 service, GitHub OAuth, real account or production qualification is claimed. No third-party secret or staging database provisioned. **Production HOLD.**

### Local qualification follow-up

The handoff archive and all five manifest entries verified against the supplied checksums. Main matched the baseline above. The five notices and both catalogs remain unchanged. Node 24 SQLite and mocked OAuth passed 14 groups including session replacement and competing submissions. Chromium passed the review fixture at 390 and 1440 CSS pixels including keyboard activation and focus. Local Wrangler passed 17 event API checks.

Both existing browser suites timed out awaiting network idle on Wrangler. With a local Node adapter mapping the loopback origin to the configured site origin and using in-memory KV, the counter passed 22/22. The portal passed 89/91 on both this branch and untouched main. Both runs reported failed event requests and an absent Cloudflare Analytics script. Resolve or verify these in staging. All real staging and policy gates above remain open. Keep production disabled.

### QRYP-REVIEW-002 local integrity correction

On bb82921, history accepted altered outer summaries and versions (200). The shared validator now constructs the 12 canonical fields in Python key order, checks nested string schemas and array order, requires exact canonical bytes and verifies their digest. A bad record or duplicate ID blocks catalog-dependent review requests (503) and hides review controls. Individual intact siblings can still be checked. This checks consistency only. Authenticity still depends on trusted publication and the five published digests. Fields outside the Python subset are excluded.

Node 24 with Python 3 passed 17/17 groups, including the prior 14, catalog controls, no-write assertions and Python serialization parity. Chromium fixtures passed at 390 and 1440 pixels. Local Wrangler API checks passed 17/17. Reading the rejected session response let Chromium reach network idle despite the expected 403 on loopback. The adapter logged 204 for valid events while Chromium reported aborted requests. Consuming event responses cleared that failure without changing payloads. Final adapter results were 22/22 counter and 90/91 portal. The remaining assertion requires a Cloudflare Analytics request absent locally. Recheck the deployed behavior on approved staging without weakening the assertion.

Keep staging disabled pending isolated resources, restricted accounts, provider-managed secrets, alerts, rate limits and log redaction. All live acceptance gates remain open. Production HOLD.
