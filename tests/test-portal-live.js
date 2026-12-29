const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const BASE = process.argv[2] || "http://127.0.0.1:8847/notices/";
const TAG = process.argv[3] || "local";
const OUT = path.join(__dirname, "screenshots");
fs.mkdirSync(OUT, { recursive: true });
const notices = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "notices", "notices.json"), "utf8"));
const results = [];
function check(name, ok, detail) { results.push({ name, ok: !!ok, detail: detail === undefined ? "" : String(detail) }); }

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(m.type() + ": " + m.text()); });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("requestfailed", (r) => errors.push("requestfailed: " + r.url()));
  const external = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.origin !== new URL(BASE).origin) external.push(r.url()); });

  const resp = await page.goto(BASE, { waitUntil: "networkidle" });
  check("page 200", resp.status() === 200, resp.status());
  await page.waitForSelector(".notice-card");
  const cards = await page.$$eval(".notice-card", (els) => els.map((e) => e.id));
  check("renders " + notices.length + " cards", cards.length === notices.length, cards.join(","));
  check("card ids", JSON.stringify(cards) === JSON.stringify(notices.map((n) => n.id)), cards.join(","));
  check("h1", (await page.textContent("h1")).trim() === "Source-verified verdicts. Zero hype.");
  const pills = await page.$$eval(".filter-btn", (els) => els.map((e) => e.textContent.trim()));
  check("filter pills", JSON.stringify(pills) === JSON.stringify(["ALL", "NO CHANGE", "WATCH", "ACT NOW"]), pills.join("|"));

  // filters
  await page.click('.filter-btn[data-verdict="WATCH"]');
  let vis = await page.$$eval(".notice-card", (els) => els.map((e) => e.id));
  const expW = notices.filter(n => n.verdict === "WATCH").map(n => n.id); check("filter WATCH", JSON.stringify(vis) === JSON.stringify(expW), vis.join(","));
  await page.click('.filter-btn[data-verdict="NO CHANGE"]');
  vis = await page.$$eval(".notice-card", (els) => els.map((e) => e.id));
  check("filter NO CHANGE -> 1", vis.length === 1 && vis[0] === "QRYP-2026-001", vis.join(","));
  await page.click('.filter-btn[data-verdict="ACT NOW"]');
  vis = await page.$$eval(".notice-card", (els) => els.map((e) => e.id));
  const expA = notices.filter(n => n.verdict === "ACT NOW").map(n => n.id); check("filter ACT NOW", JSON.stringify(vis) === JSON.stringify(expA) && (expA.length > 0 || (await page.$(".empty-state"))), vis.join(","));
  await page.click('.filter-btn[data-verdict="ALL"]');
  vis = await page.$$eval(".notice-card", (els) => els.map((e) => e.id));
  check("filter ALL -> all", vis.length === notices.length, vis.join(","));

  // search
  for (const [q, expect] of [["QRYP-2027-002", ["QRYP-2027-002"]], ["cryptanalysis", ["QRYP-2026-001"]], ["Standards & Deadlines", ["QRYP-2027-001"]], ["module-lattice", ["QRYP-2026-001"]], ["CBOM", ["QRYP-2027-002"]], ["zzzz", []]]) {
    await page.fill("#search-input", q);
    vis = await page.$$eval(".notice-card", (els) => els.map((e) => e.id));
    check("search '" + q + "'", JSON.stringify(vis) === JSON.stringify(expect), vis.join(","));
  }
  await page.fill("#search-input", "");
  await page.click('.filter-btn[data-verdict="WATCH"]');
  await page.fill("#search-input", "CISA");
  vis = await page.$$eval(".notice-card", (els) => els.map((e) => e.id));
  check("filter+search combined", JSON.stringify(vis) === JSON.stringify(["QRYP-2027-002"]), vis.join(","));
  await page.fill("#search-input", "");
  await page.click('.filter-btn[data-verdict="ALL"]');

  // ledger
  const ledger = await page.$$eval("#ledger-body tr", (rows) => rows.map((r) => Array.from(r.children).map((c) => c.textContent.trim())));
  check("ledger only QRYP-2026-001", ledger.length === 1 && ledger[0][0] === "QRYP-2026-001", JSON.stringify(ledger));
  check("ledger why-no-change = ignore_reason", ledger[0] && ledger[0][3] === notices[0].ignore_reason, ledger[0] && ledger[0][3]);
  const heads = await page.$$eval("#safe-to-ignore th", (els) => els.map((e) => e.textContent.trim()));
  check("ledger columns", JSON.stringify(heads) === JSON.stringify(["ID", "Date", "Headline / Claim Evaluated", "Why No Change"]), heads.join("|"));

  // sources
  const srcs = await page.$$eval(".sources-row a", (els) => els.map((e) => ({ href: e.href, target: e.target, rel: e.rel })));
  check("source links https + new tab + noopener", srcs.length === notices.reduce((a, n) => a + n.sources.length, 0) && srcs.every((s) => s.href.startsWith("https://") && s.target === "_blank" && s.rel === "noopener noreferrer"), JSON.stringify(srcs.map((s) => s.href)));
  check("Trail of Bits direct URL", srcs.some((s) => s.href === "https://blog.trailofbits.com/2026/12/01/answering-your-questions-about-anthropics-lattice-cryptography-results/"));

  // card content
  const first = notices[0];
  const cardText = await page.textContent("#" + first.id);
  for (const s of ["Does this hit you?", "Recommended action", "Copy-paste board / Slack line", first.action_required, first.board_line, "v" + first.version, first.published_at, first.category]) {
    check("card contains: " + s.slice(0, 40), cardText.includes(s));
  }
  const meta = await page.$eval("#" + first.id + " .card-meta", (e) => e.textContent.replace(/\s+/g, " ").trim());
  check("meta row", meta.includes(first.id) && meta.includes("v" + first.version) && meta.includes(first.published_at) && meta.includes(first.category), meta);

  // clipboard: copy line
  await page.click("#" + first.id + " .board-box .board-box-actions .btn-small:first-child");
  let clip = await page.evaluate(() => navigator.clipboard.readText());
  check("Copy line copies board_line", clip === first.board_line, clip.slice(0, 60));
  let lbl = await page.textContent("#" + first.id + " .board-box .board-box-actions .btn-small:first-child");
  check("Copy line flashes 'Copied'", lbl === "Copied", lbl);
  await page.waitForTimeout(2000);
  lbl = await page.textContent("#" + first.id + " .board-box .board-box-actions .btn-small:first-child");
  check("Copy line label restored after 1.8s", lbl === "Copy line", lbl);

  // integrity details
  const sumText = await page.textContent("#" + first.id + " .integrity-summary");
  check("summary truncated hash + next review", sumText.includes(first.sha256.slice(0, 16)) && sumText.includes("Next review: " + first.reviewed_next), sumText.trim());
  for (const n of notices) {
    await page.click("#" + n.id + " .integrity-summary");
    const full = await page.textContent("#" + n.id + " .hash-value");
    check(n.id + " full hash shown", full.trim() === n.sha256);
    const btns = await page.$$("#" + n.id + " .integrity-actions .btn-small");
    await btns[0].click();
    await page.waitForFunction((id) => document.querySelector("#" + id + " .verify-status").textContent.length > 0, n.id);
    const st = await page.textContent("#" + n.id + " .verify-status");
    check(n.id + " verify -> Match verified ✓", st === "Match verified ✓", st);
    const amend = await page.textContent("#" + n.id + " .amendments");
    const expectedAmend = n.amendments.length === 0 ? "Amendments: None" : "Amendments:" + n.amendments.map((a) => a.date + " — v" + a.version + " — " + a.note).join("");
    const shownVersion = (await page.$$eval("#" + n.id + " .card-meta span:not(.meta-sep)", (els) => els.map((e) => e.textContent)))[1];
    check(n.id + " v" + n.version + " and amendments", amend.trim() === expectedAmend && shownVersion === "v" + n.version, shownVersion + " | " + amend.trim());
  }

  // copy link
  const n2 = notices[1];
  let btns = await page.$$("#" + n2.id + " .integrity-actions .btn-small");
  check("integrity has 3 buttons", btns.length === 3, btns.length);
  await btns[1].click();
  clip = await page.evaluate(() => navigator.clipboard.readText());
  const expectedLink = await page.evaluate((id) => window.location.origin + window.location.pathname + "#" + id, n2.id);
  check("Copy link", clip === expectedLink, clip);

  // cite
  await btns[2].click();
  clip = await page.evaluate(() => navigator.clipboard.readText());
  const expectedCite = 'Qryptoe. "' + n2.id + " (v" + n2.version + "): " + n2.title + '." Verdict: ' + n2.verdict + ". Published " + n2.published_at + ". https://qryptoe.com/notices/#" + n2.id + " (SHA-256: " + n2.sha256.slice(0, 12) + "…)";
  check("Cite copies exact string", clip === expectedCite, clip);
  lbl = await btns[2].textContent();
  check("Cite flashes 'Cited ✓'", lbl === "Cited ✓", lbl);

  // Visible Cite button beside Copy line, on every card
  await page.evaluate(() => document.querySelectorAll(".notice-card details").forEach((d) => (d.open = false)));
  for (const n of notices) {
    const card = page.locator("#" + n.id);
    const visibleCite = card.locator(".board-box-actions").getByRole("button", { name: "Cite this notice", exact: true });
    const copyLine = card.locator(".board-box-actions").getByRole("button", { name: "Copy line", exact: true });
    const labels = await card.locator(".board-box-actions > button").allTextContents();
    const classes = await card.locator(".board-box-actions > button").evaluateAll((els) => els.map((e) => e.className));
    const visible = await visibleCite.isVisible();
    check(n.id + " visible Cite beside Copy line with integrity collapsed", visible && await copyLine.isVisible() && JSON.stringify(labels) === JSON.stringify(["Copy line", "Cite this notice"]) && classes[0] === classes[1] && !(await card.locator("details").evaluate((d) => d.open)), labels.join(" | "));
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await visibleCite.click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const expectedVisibleCite = 'Qryptoe. "' + n.id + " (v" + n.version + "): " + n.title + '." Verdict: ' + n.verdict + ". Published " + n.published_at + ". https://qryptoe.com/notices/#" + n.id + " (SHA-256: " + n.sha256.slice(0, 12) + "…)";
    check(n.id + " visible Cite copies exact v" + n.version + " citation", copied === expectedVisibleCite, copied);
    const flash = await card.locator(".board-box-actions > button").nth(1).textContent();
    check(n.id + " visible Cite flashes Cited ✓", flash === "Cited ✓", flash);
    check(n.id + " integrity Cite retained", (await card.locator("details .integrity-actions button").evaluateAll((els) => els.map((e) => e.dataset.originalLabel || e.textContent))).filter((t) => t === "Cite this notice").length === 1);
  }
  await page.waitForTimeout(1900);
  const restored = await page.$$eval(".board-box-actions > button:last-child", (els) => els.map((e) => e.textContent));
  check("visible Cite labels restored after flash", restored.every((x) => x === "Cite this notice"), restored.join(" | "));

  // clipboard fallback when navigator.clipboard rejects
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("denied")), readText: navigator.clipboard.readText.bind(navigator.clipboard) }, configurable: true });
  });
  await page.evaluate(() => { window.__copied = null; const orig = document.execCommand.bind(document); document.execCommand = (cmd) => { const ta = document.querySelector("textarea"); window.__copied = ta ? ta.value : null; return orig(cmd); }; });
  await page.click("#" + first.id + " .board-box .board-box-actions .btn-small:first-child");
  await page.waitForTimeout(200);
  const fb = await page.evaluate(() => window.__copied);
  lbl = await page.textContent("#" + first.id + " .board-box .board-box-actions .btn-small:first-child");
  check("clipboard fallback (execCommand) used when writeText rejects", fb === first.board_line && lbl === "Copied", JSON.stringify({ fb: fb && fb.slice(0, 40), lbl }));

  // tamper canonical_text -> mismatch
  const tampered = JSON.parse(JSON.stringify(notices));
  tampered[2].canonical_text = tampered[2].canonical_text.replace("WATCH", "ACT NOW");
  const page2 = await ctx.newPage();
  const errors2 = [];
  page2.on("pageerror", (e) => errors2.push(e.message));
  await page2.route("**/notices.json", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(tampered) }));
  await page2.goto(BASE, { waitUntil: "networkidle" });
  await page2.waitForSelector(".notice-card");
  await page2.click("#QRYP-2027-002 .integrity-summary");
  const vb = await page2.$$("#QRYP-2027-002 .integrity-actions .btn-small");
  await vb[0].click();
  await page2.waitForFunction(() => document.querySelector("#QRYP-2027-002 .verify-status").textContent.length > 0);
  const st2 = await page2.textContent("#QRYP-2027-002 .verify-status");
  const cls2 = await page2.getAttribute("#QRYP-2027-002 .verify-status", "class");
  check("tampered canonical_text -> mismatch error", /mismatch/i.test(st2) && /error/.test(cls2), st2);
  await page2.click("#QRYP-2026-001 .integrity-summary");
  const vb1 = await page2.$$("#QRYP-2026-001 .integrity-actions .btn-small");
  await vb1[0].click();
  await page2.waitForFunction(() => document.querySelector("#QRYP-2026-001 .verify-status").textContent.length > 0);
  check("untampered sibling still verifies", (await page2.textContent("#QRYP-2026-001 .verify-status")) === "Match verified ✓");

  // non-https source is not linked
  const evil = JSON.parse(JSON.stringify(notices));
  evil[0].sources = [{ label: "bad", url: "javascript:alert(1)" }, { label: "http", url: "http://example.com/" }, { label: "ok", url: "https://example.com/" }];
  evil[0].title = "<img src=x onerror=alert(1)>";
  const page3 = await ctx.newPage();
  await page3.route("**/notices.json", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(evil) }));
  await page3.goto(BASE, { waitUntil: "networkidle" });
  await page3.waitForSelector(".notice-card");
  const evilLinks = await page3.$$eval("#QRYP-2026-001 .sources-row a", (els) => els.map((e) => e.getAttribute("href")));
  check("non-https sources not linked", JSON.stringify(evilLinks) === JSON.stringify(["https://example.com/"]), JSON.stringify(evilLinks));
  const injected = await page3.$$eval("#QRYP-2026-001 img", (els) => els.length);
  const titleTxt = await page3.textContent("#QRYP-2026-001 .card-title");
  check("HTML in JSON rendered as text", injected === 0 && titleTxt.includes("<img"), titleTxt);

  // :target highlight on load with hash
  const page4 = await ctx.newPage();
  await page4.setViewportSize({ width: 1440, height: 900 });
  await page4.goto(BASE + "#QRYP-2027-002", { waitUntil: "networkidle" });
  await page4.waitForSelector(".notice-card");
  await page4.waitForTimeout(600);
  const tgt = await page4.evaluate(() => {
    const t = document.querySelector(":target") || document.querySelector(".notice-card.is-target");
    const other = document.getElementById("QRYP-2026-001");
    const r = t.getBoundingClientRect();
    return { id: t && t.id, border: getComputedStyle(t).borderTopColor, shadow: getComputedStyle(t).boxShadow, otherBorder: getComputedStyle(other).borderTopColor, top: r.top, scrollY: window.scrollY };
  });
  check(":target is QRYP-2027-002 on load", tgt.id === "QRYP-2027-002", tgt.id);
  check(":target highlight differs from others", tgt.border !== tgt.otherBorder && tgt.shadow !== "none", JSON.stringify(tgt));
  check("target scrolled into view", tgt.scrollY > 0 && tgt.top >= 0 && tgt.top < 400, JSON.stringify({ top: tgt.top, scrollY: tgt.scrollY }));
  await page4.screenshot({ path: OUT + "/" + TAG + "-target-1440x900.png" });
  await page4.evaluate(() => { window.location.hash = "#QRYP-2027-001"; });
  await page4.waitForTimeout(800);
  const tgt2 = await page4.evaluate(() => ({ id: (document.querySelector(":target") || document.querySelector(".notice-card.is-target")).id, top: (document.querySelector(":target") || document.querySelector(".notice-card.is-target")).getBoundingClientRect().top }));
  check("hashchange moves :target and scrolls", tgt2.id === "QRYP-2027-001" && tgt2.top >= 0 && tgt2.top < 400, JSON.stringify(tgt2));

  // screenshots
  await page.evaluate(() => { document.querySelectorAll("details").forEach((d) => (d.open = false)); window.scrollTo(0, 0); });
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForSelector(".notice-card");
  await page.screenshot({ path: OUT + "/" + TAG + "-desktop-1440x900.png", fullPage: true });
  const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mp = await mob.newPage();
  const mErr = [];
  mp.on("pageerror", (e) => mErr.push(e.message));
  mp.on("console", (m) => { if (m.type() === "error") mErr.push(m.text()); });
  await mp.goto(BASE, { waitUntil: "networkidle" });
  await mp.waitForSelector(".notice-card");
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("mobile no horizontal overflow", overflow <= 0, overflow);
  const mobileBoard = await mp.$$eval(".board-box", (boxes) => boxes.map((box) => {
    const br = box.getBoundingClientRect();
    const bs = Array.from(box.querySelectorAll(".board-box-actions > button"));
    const rs = bs.map((b) => b.getBoundingClientRect());
    const inside = rs.every((r) => r.width > 0 && r.left >= br.left && r.right <= br.right && r.top >= br.top && r.bottom <= br.bottom);
    const noOverlap = rs.length === 2 && (rs[0].right <= rs[1].left || rs[0].bottom <= rs[1].top || rs[1].right <= rs[0].left || rs[1].bottom <= rs[0].top);
    return inside && noOverlap;
  }));
  check("mobile 390px board buttons visible, inside card, no overlap", mobileBoard.length === notices.length && mobileBoard.every(Boolean), JSON.stringify(mobileBoard));
  await mp.screenshot({ path: OUT + "/" + TAG + "-mobile-390x844.png", fullPage: true });

  // print emulation
  await page.emulateMedia({ media: "print" });
  const pr = await page.evaluate(() => {
    const d = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).display : "missing"; };
    return { body: getComputedStyle(document.body).backgroundColor, color: getComputedStyle(document.body).color, topbar: d(".topbar"), controls: d(".controls"), cta: d(".cta-panel"), buttons: Array.from(document.querySelectorAll("button")).map((b) => getComputedStyle(b).display) };
  });
  check("print: white background, dark text", pr.body === "rgb(255, 255, 255)" && pr.color === "rgb(17, 17, 17)", JSON.stringify(pr));
  check("print: nav/filters/buttons/CTA hidden", pr.topbar === "none" && pr.controls === "none" && pr.cta === "none" && pr.buttons.every((x) => x === "none"), JSON.stringify(pr));
  const pdf = await page.pdf({ path: OUT + "/" + TAG + "-print.pdf", preferCSSPageSize: true, printBackground: true });
  const pdfText = pdf.toString("latin1");
  const pages = (pdfText.match(/\/Type\s*\/Page[^s]/g) || []).length;
  const mb = pdfText.match(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
  check("print PDF letter size", mb && Math.abs(+mb[3] - 612) < 1 && Math.abs(+mb[4] - 792) < 1, mb && mb.slice(1).join(","));
  results.push({ name: "print PDF page count (info)", ok: true, detail: String(pages) });
  await page.emulateMedia({ media: "screen" });

  check("no console errors/warnings", errors.length === 0 && mErr.length === 0, JSON.stringify(errors.concat(mErr)));
  const unexpected = external.filter((raw) => { const u = new URL(raw); return !(u.protocol === "https:" && (u.hostname === "static.cloudflareinsights.com" || u.hostname === "cloudflareinsights.com")); });
  check("no third-party requests except Cloudflare Web Analytics", unexpected.length === 0 && external.some((raw) => new URL(raw).hostname === "static.cloudflareinsights.com"), external.join(","));

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log((r.ok ? "PASS " : "FAIL ") + r.name + (r.detail ? "  [" + r.detail + "]" : ""));
  console.log("TOTAL " + results.length + "  FAILED " + failed.length);
  fs.writeFileSync(path.join(OUT, "test-results-" + TAG + ".json"), JSON.stringify(results, null, 2));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
