import { handleReview } from "./reviews.js";

// Qryptoe Cryptographic Notices — Worker for the qryptoe-notices Worker.
//
// Serves the static portal from the assets binding (ASSETS) and adds a
// cookie-free copy counter under /notices/api/.
//
//   POST /notices/api/event   { "id": "QRYP-YYYY-NNN", "action": "copy_line" | "copy_link" | "cite" }
//   GET  /notices/api/stats   Authorization: Bearer <STATS_TOKEN>
//
// Copy counter privacy: no cookies are read or set, and no IP address, User-Agent, or other
// visitor identifier is stored. Only aggregate counters keyed by notice id and
// action are written to KV.
//
// KV counts are approximate: increments are best-effort read-modify-write, so
// concurrent clicks on the same key can be lost, and KV is eventually consistent.
//
// Bindings:
//   ASSETS       static assets (configured in wrangler.jsonc)
//   COPY_COUNTS  KV namespace holding count:<id>:<action>
//   STATS_TOKEN  Worker secret, set by the owner (never committed)

const SITE_ORIGIN = "https://qryptoe.com";
const EVENT_PATH = "/notices/api/event";
const STATS_PATH = "/notices/api/stats";
const ACTIONS = ["copy_line", "copy_link", "cite"];
const ID_RE = /^QRYP-\d{4}-\d{3}$/;
const MAX_BODY_BYTES = 1024;

function json(body, status, extraHeaders) {
  const headers = Object.assign(
    {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
    extraHeaders || {}
  );
  return new Response(JSON.stringify(body), { status, headers });
}

function noContent() {
  return new Response(null, {
    status: 204,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

// Same-origin only: the Origin header, when present, must be exactly
// https://qryptoe.com. Without Origin, the Referer must be on https://qryptoe.com.
// Requests with neither header are rejected.
function isSameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (origin !== null) return origin === SITE_ORIGIN;
  const referer = request.headers.get("Referer");
  if (!referer) return false;
  try {
    return new URL(referer).origin === SITE_ORIGIN;
  } catch (_err) {
    return false;
  }
}

async function readBodyLimited(request, limit) {
  const declared = request.headers.get("Content-Length");
  if (declared !== null && Number(declared) > limit) return { tooLarge: true };
  if (!request.body) return { text: "" };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      try { await reader.cancel(); } catch (_err) {}
      return { tooLarge: true };
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { buf.set(c, offset); offset += c.byteLength; }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(buf) };
  } catch (_err) {
    return { text: null };
  }
}

async function knownNoticeIds(env, request) {
  const url = new URL("/notices/notices.json", request.url);
  const res = await env.ASSETS.fetch(new Request(url.toString(), { method: "GET" }));
  if (!res.ok) throw new Error("notices.json unavailable");
  const data = await res.json();
  const ids = new Set();
  if (Array.isArray(data)) {
    for (const n of data) {
      if (n && typeof n.id === "string" && ID_RE.test(n.id)) ids.add(n.id);
    }
  }
  return ids;
}

async function handleEvent(request, env) {
  if (request.method !== "POST") {
    return json({ error: "method not allowed" }, 405, { Allow: "POST" });
  }
  if (!isSameOrigin(request)) {
    return json({ error: "forbidden" }, 403);
  }
  const body = await readBodyLimited(request, MAX_BODY_BYTES);
  if (body.tooLarge) return json({ error: "body too large" }, 413);
  if (body.text === null) return json({ error: "invalid body" }, 400);

  let payload;
  try {
    payload = JSON.parse(body.text);
  } catch (_err) {
    return json({ error: "invalid JSON" }, 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return json({ error: "invalid body" }, 400);
  }
  const { id, action } = payload;
  if (typeof id !== "string" || !ID_RE.test(id)) return json({ error: "invalid id" }, 400);
  if (typeof action !== "string" || !ACTIONS.includes(action)) return json({ error: "invalid action" }, 400);

  let ids;
  try {
    ids = await knownNoticeIds(env, request);
  } catch (_err) {
    // Cannot validate; do not count, but never surface an error to the page.
    return noContent();
  }
  if (!ids.has(id)) return json({ error: "unknown id" }, 400);

  const kv = env.COPY_COUNTS;
  if (kv && typeof kv.get === "function" && typeof kv.put === "function") {
    const key = "count:" + id + ":" + action;
    try {
      const current = parseInt((await kv.get(key)) || "0", 10);
      const next = (Number.isFinite(current) && current >= 0 ? current : 0) + 1;
      await kv.put(key, String(next));
    } catch (_err) {
      // Best effort: counting failures never affect the page.
    }
  }
  return noContent();
}

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return new Uint8Array(digest);
}

// Constant-time comparison over fixed-length SHA-256 digests, so neither the
// length nor the content of the supplied token affects timing.
async function timingSafeEqualStrings(a, b) {
  const [da, db] = await Promise.all([sha256(a), sha256(b)]);
  if (crypto.subtle.timingSafeEqual) return crypto.subtle.timingSafeEqual(da, db);
  let diff = 0;
  for (let i = 0; i < da.length; i++) diff |= da[i] ^ db[i];
  return diff === 0;
}

async function handleStats(request, env) {
  if (request.method !== "GET") {
    return json({ error: "method not allowed" }, 405, { Allow: "GET" });
  }
  const secret = typeof env.STATS_TOKEN === "string" ? env.STATS_TOKEN : "";
  if (!secret) {
    return json({ error: "STATS_TOKEN not configured" }, 503);
  }
  const auth = request.headers.get("Authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  const supplied = match ? match[1].trim() : "";
  const ok = await timingSafeEqualStrings(supplied, secret);
  if (!supplied || !ok) {
    return json({ error: "unauthorized" }, 401, { "WWW-Authenticate": "Bearer" });
  }

  let ids;
  try {
    ids = Array.from(await knownNoticeIds(env, request)).sort();
  } catch (_err) {
    return json({ error: "notices unavailable" }, 503);
  }

  const notices = {};
  const totals = { copy_line: 0, copy_link: 0, cite: 0, all: 0 };
  const kv = env.COPY_COUNTS;
  for (const id of ids) {
    const row = { copy_line: 0, copy_link: 0, cite: 0, total: 0 };
    for (const action of ACTIONS) {
      let value = 0;
      if (kv && typeof kv.get === "function") {
        try {
          const raw = await kv.get("count:" + id + ":" + action);
          const n = parseInt(raw || "0", 10);
          value = Number.isFinite(n) && n > 0 ? n : 0;
        } catch (_err) {
          value = 0;
        }
      }
      row[action] = value;
      row.total += value;
      totals[action] += value;
      totals.all += value;
    }
    notices[id] = row;
  }
  return json(
    {
      generated_at: new Date().toISOString(),
      approximate: true,
      note: "Counts are approximate (best-effort KV increments, eventually consistent). No cookies or visitor identifiers are stored.",
      notices,
      totals,
    },
    200
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path.startsWith("/notices/api/review/")) return handleReview(request, env);
    if (path === EVENT_PATH || path === EVENT_PATH + "/") return handleEvent(request, env);
    if (path === STATS_PATH || path === STATS_PATH + "/") return handleStats(request, env);
    if (path === "/notices/api" || path.startsWith("/notices/api/")) {
      return json({ error: "not found" }, 404);
    }
    // Everything else is served by static assets (normally assets are served
    // directly; this is a fallback if the Worker is invoked first).
    return env.ASSETS.fetch(request);
  },
};
