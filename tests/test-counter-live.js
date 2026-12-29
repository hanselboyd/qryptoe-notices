// Copy-counter checks layered on the live notices portal.
const { chromium } = require("playwright");
const BASE = process.argv[2] || "https://qryptoe.com/notices/";
const results = [];
function check(name, ok, detail) { results.push({ name, ok: !!ok, detail: detail === undefined ? "" : String(detail) }); }

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(m.type() + ": " + m.text()); });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  const events = [];
  page.on("response", async (res) => {
    if (res.url().includes("/notices/api/event")) {
      let body = "";
      try { body = res.request().postData() || ""; } catch (_e) {}
      events.push({ status: res.status(), method: res.request().method(), body, cookie: res.request().headers()["cookie"] || "" , setCookie: (await res.allHeaders())["set-cookie"] || "" });
    }
  });
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForSelector(".notice-card");
  const ids = await page.$$eval(".notice-card", (els) => els.map((e) => e.id));
  check("5 notices render", ids.length === 5, ids.join(","));

  async function clickAndExpect(label, locator, expectedId, expectedAction) {
    const before = events.length;
    const respP = page.waitForResponse((r) => r.url().includes("/notices/api/event"), { timeout: 8000 }).catch(() => null);
    await locator.click();
    const resp = await respP;
    await page.waitForTimeout(300);
    const ev = events[events.length - 1];
    let parsed = {};
    try { parsed = JSON.parse(ev && ev.body); } catch (_e) {}
    check(label + " triggers POST /notices/api/event 204", !!resp && resp.status() === 204 && events.length === before + 1, ev ? ev.status + " " + ev.body : "no request");
    check(label + " payload " + expectedId + " " + expectedAction, parsed.id === expectedId && parsed.action === expectedAction, ev && ev.body);
    check(label + " sends no cookie and sets none", ev && !ev.cookie && !ev.setCookie, ev && JSON.stringify({ cookie: ev.cookie, setCookie: ev.setCookie }));
  }

  const first = ids[0];
  await clickAndExpect("Copy line", page.locator("#" + first + " .board-box-actions").getByRole("button", { name: "Copy line", exact: true }), first, "copy_line");
  const flash = await page.locator("#" + first + " .board-box-actions").getByRole("button", { name: /Copied|Copy line/ }).first().textContent();
  check("Copy line still flashes Copied", flash === "Copied", flash);
  await clickAndExpect("visible Cite this notice", page.locator("#" + first + " .board-box-actions").getByRole("button", { name: "Cite this notice", exact: true }), first, "cite");

  const second = ids[1];
  await page.click("#" + second + " .integrity-summary");
  const ib = page.locator("#" + second + " .integrity-actions .btn-small");
  await clickAndExpect("Copy link", ib.nth(1), second, "copy_link");
  await clickAndExpect("integrity Cite this notice", ib.nth(2), second, "cite");

  const api = ctx.request;
  const origin = new URL(BASE).origin;
  let r = await api.post(origin + "/notices/api/event", { headers: { Origin: origin, "Content-Type": "application/json" }, data: { id: "QRYP-2099-999", action: "cite" } });
  check("invalid/unknown id -> 400", r.status() === 400, r.status());
  r = await api.post(origin + "/notices/api/event", { headers: { Origin: origin, "Content-Type": "application/json" }, data: { id: "nope", action: "cite" } });
  check("malformed id -> 400", r.status() === 400, r.status());
  r = await api.post(origin + "/notices/api/event", { headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, data: { id: first, action: "cite" } });
  check("cross-origin -> 403", r.status() === 403, r.status());
  r = await api.get(origin + "/notices/api/stats");
  const statsBody = await r.text();
  check("stats without token -> 503 STATS_TOKEN not configured", r.status() === 503 && statsBody.includes("STATS_TOKEN not configured"), r.status() + " " + statsBody);
  check("stats does not leak counts", !/count|copy_line|QRYP-/.test(statsBody), statsBody);
  check("stats Cache-Control no-store", (r.headers()["cache-control"] || "").includes("no-store"), r.headers()["cache-control"]);
  r = await api.get(origin + "/notices/api/stats", { headers: { Authorization: "Bearer not-the-token" } });
  check("stats wrong token still 503 while unset, no counts", r.status() === 503 && !(await r.text()).includes("QRYP-"), r.status());

  check("no console errors/warnings", errors.length === 0, JSON.stringify(errors));
  await browser.close();
  for (const x of results) console.log((x.ok ? "PASS " : "FAIL ") + x.name + "  [" + x.detail + "]");
  const failed = results.filter((x) => !x.ok).length;
  console.log("TOTAL " + results.length + "  FAILED " + failed);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
