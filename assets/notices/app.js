import { matchesNotice, uniqueIds } from "./integrity.js";
/* Qryptoe Cryptographic Notices — static, zero-backend renderer.
   All notice data is inserted with createElement/textContent only. */
(function () {
  "use strict";

  var FLASH_MS = 1800;
  var allNotices = [];
  var catalogVerified = false;
  var activeVerdict = "ALL";
  var searchQuery = "";

  var stackEl = document.getElementById("notice-stack");
  var ledgerBodyEl = document.getElementById("ledger-body");
  var searchInput = document.getElementById("search-input");
  var filterButtons = Array.prototype.slice.call(document.querySelectorAll(".filter-btn"));

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function str(v) {
    return typeof v === "string" ? v : v === undefined || v === null ? "" : String(v);
  }

  /* Only absolute https:// URLs may become links. */
  function safeHttpsUrl(rawUrl) {
    if (typeof rawUrl !== "string") return null;
    var trimmed = rawUrl.trim();
    if (!/^https:\/\//i.test(trimmed)) return null;
    try {
      var parsed = new URL(trimmed);
      return parsed.protocol === "https:" ? parsed.href : null;
    } catch (_err) {
      return null;
    }
  }

  function badgeClass(verdict) {
    if (verdict === "NO CHANGE") return "badge badge-no-change";
    if (verdict === "WATCH") return "badge badge-watch";
    if (verdict === "ACT NOW") return "badge badge-act-now";
    return "badge";
  }

  function sha256Hex(text) {
    var data = new TextEncoder().encode(text);
    return crypto.subtle.digest("SHA-256", data).then(function (digest) {
      return Array.prototype.map
        .call(new Uint8Array(digest), function (b) {
          return b.toString(16).padStart(2, "0");
        })
        .join("");
    });
  }

  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.left = "-9999px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    var ok = false;
    try {
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      ok = document.execCommand("copy");
    } catch (_err) {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }

  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function" && window.isSecureContext !== false) {
      return navigator.clipboard.writeText(text).then(
        function () { return true; },
        function () { return fallbackCopy(text); }
      );
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function flashButton(btn, label) {
    if (!btn.dataset.originalLabel) btn.dataset.originalLabel = btn.textContent;
    btn.textContent = label;
    if (btn._flashTimer) clearTimeout(btn._flashTimer);
    btn._flashTimer = setTimeout(function () {
      btn.textContent = btn.dataset.originalLabel;
      btn._flashTimer = null;
    }, FLASH_MS);
  }

  function copyWithFlash(btn, text, successLabel, noticeId, action) {
    copyText(text).then(function (ok) {
      flashButton(btn, ok ? successLabel : "Copy failed");
      if (ok) recordCopy(noticeId, action);
    });
  }

  /* Cookie-free aggregate counter. Fire-and-forget; failures are silent. */
  function recordCopy(noticeId, action) {
    if (!noticeId || !action || typeof fetch !== "function") return;
    try {
      fetch("/notices/api/event", {
        method: "POST",
        keepalive: true,
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: String(noticeId), action: action })
      }).then(function (response) { return response.text(); }).catch(function () {});
    } catch (_err) {}
  }

  function citationFor(notice) {
    return (
      'Qryptoe. "' + str(notice.id) + " (v" + str(notice.version) + "): " + str(notice.title) + '." ' +
      "Verdict: " + str(notice.verdict) + ". Published " + str(notice.published_at) + ". " +
      "https://qryptoe.com/notices/#" + str(notice.id) +
      " (SHA-256: " + str(notice.sha256).slice(0, 12) + "…)"
    );
  }

  function smallButton(label, className) {
    var b = el("button", className || "btn-small", label);
    b.type = "button";
    return b;
  }

  function renderCard(notice) {
    var id = str(notice.id);
    var card = el("article", "notice-card");
    card.id = id;

    // Meta row: id, version, published date, category | verdict badge
    var header = el("div", "card-header");
    var meta = el("div", "card-meta");
    meta.appendChild(el("span", "notice-id", id));
    meta.appendChild(el("span", "meta-sep", "·"));
    meta.appendChild(el("span", "", "v" + str(notice.version)));
    meta.appendChild(el("span", "meta-sep", "·"));
    meta.appendChild(el("span", "", str(notice.published_at)));
    meta.appendChild(el("span", "meta-sep", "·"));
    meta.appendChild(el("span", "", str(notice.category)));
    header.appendChild(meta);
    header.appendChild(el("span", badgeClass(notice.verdict), str(notice.verdict)));
    card.appendChild(header);

    // Title + summary
    var title = el("h2", "card-title");
    var titleLink = el("a", "", str(notice.title));
    titleLink.href = "#" + encodeURIComponent(id);
    title.appendChild(titleLink);
    card.appendChild(title);
    card.appendChild(el("p", "card-summary", str(notice.summary)));

    // Does this hit you?
    if (Array.isArray(notice.applies_if) && notice.applies_if.length > 0) {
      card.appendChild(el("p", "section-label", "Does this hit you?"));
      var ul = el("ul", "scope-list");
      notice.applies_if.forEach(function (item) {
        ul.appendChild(el("li", "", str(item)));
      });
      card.appendChild(ul);
    }

    // Recommended action
    card.appendChild(el("p", "section-label", "Recommended action"));
    card.appendChild(el("p", "action-note", str(notice.action_required)));

    // Board / Slack line
    var boardBox = el("div", "board-box");
    var boardHeader = el("div", "board-box-header");
    boardHeader.appendChild(el("span", "section-label", "Copy-paste board / Slack line"));
    var copyBtn = smallButton("Copy line");
    copyBtn.addEventListener("click", function () {
      copyWithFlash(copyBtn, str(notice.board_line), "Copied", id, "copy_line");
    });
    var boardCiteBtn = smallButton("Cite this notice");
    boardCiteBtn.addEventListener("click", function () {
      copyWithFlash(boardCiteBtn, citationFor(notice), "Cited ✓", id, "cite");
    });
    var boardActions = el("div", "board-box-actions");
    boardActions.appendChild(copyBtn);
    boardActions.appendChild(boardCiteBtn);
    boardHeader.appendChild(boardActions);
    boardBox.appendChild(boardHeader);
    boardBox.appendChild(el("p", "board-text", str(notice.board_line)));
    card.appendChild(boardBox);

    // Primary sources (https only)
    if (Array.isArray(notice.sources) && notice.sources.length > 0) {
      var sourcesRow = el("div", "sources-row");
      sourcesRow.appendChild(el("span", "sources-label", "Primary sources:"));
      notice.sources.forEach(function (src) {
        if (!src || typeof src !== "object") return;
        var href = safeHttpsUrl(src.url);
        if (!href) {
          sourcesRow.appendChild(el("span", "", str(src.label)));
          return;
        }
        var a = el("a", "", str(src.label) || href);
        a.href = href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        sourcesRow.appendChild(a);
      });
      card.appendChild(sourcesRow);
    }

    // Integrity footer
    var sha = str(notice.sha256);
    var details = el("details", "integrity-details");
    var summary = el("summary", "integrity-summary");
    summary.appendChild(
      el("span", "", "SHA-256: " + (sha ? sha.slice(0, 16) + "…" : "not hashed") + "  ·  Next review: " + str(notice.reviewed_next))
    );
    summary.appendChild(el("span", "inspect", ""));
    details.appendChild(summary);

    var body = el("div", "integrity-body");
    body.appendChild(el("div", "hash-label", "SHA-256 digest of canonical_text"));
    body.appendChild(el("code", "hash-value", sha || "Not hashed"));

    var actions = el("div", "integrity-actions");
    var verifyBtn = smallButton("Verify hash in browser");
    var statusSpan = el("span", "verify-status", "");
    statusSpan.setAttribute("role", "status");
    verifyBtn.addEventListener("click", function () {
      if (!window.crypto || !crypto.subtle || typeof notice.canonical_text !== "string") {
        statusSpan.className = "verify-status error";
        statusSpan.textContent = "Verification unavailable in this browser";
        return;
      }
      matchesNotice(notice, sha256Hex).then(
        function (matches) {
          if (matches && uniqueIds(allNotices)) {
            statusSpan.className = "verify-status";
            statusSpan.textContent = "Match verified ✓";
          } else {
            statusSpan.className = "verify-status error";
            statusSpan.textContent = "Hash mismatch — check notice fields, IDs and digest";
          }
        },
        function () {
          statusSpan.className = "verify-status error";
          statusSpan.textContent = "Verification failed";
        }
      );
    });

    var linkBtn = smallButton("Copy link");
    linkBtn.addEventListener("click", function () {
      var shareUrl = window.location.origin + window.location.pathname + "#" + id;
      copyWithFlash(linkBtn, shareUrl, "Copied", id, "copy_link");
    });

    var citeBtn = smallButton("Cite this notice");
    citeBtn.addEventListener("click", function () {
      copyWithFlash(citeBtn, citationFor(notice), "Cited ✓", id, "cite");
    });

    actions.appendChild(verifyBtn);
    actions.appendChild(linkBtn);
    actions.appendChild(citeBtn);
    actions.appendChild(statusSpan);
    body.appendChild(actions);

    var amendments = Array.isArray(notice.amendments) ? notice.amendments : [];
    if (amendments.length === 0) {
      body.appendChild(el("p", "amendments", "Amendments: None"));
    } else {
      var amendWrap = el("div", "amendments");
      amendWrap.appendChild(el("span", "", "Amendments:"));
      var amendList = el("ul", "");
      amendments.forEach(function (a) {
        var text;
        if (a && typeof a === "object") {
          text = [a.date, a.version ? "v" + a.version : "", a.note || a.summary || ""]
            .filter(Boolean)
            .join(" — ");
        } else {
          text = str(a);
        }
        amendList.appendChild(el("li", "", text));
      });
      amendWrap.appendChild(amendList);
      body.appendChild(amendWrap);
    }

    var historyHref = safeHttpsUrl("https://github.com/hanselboyd/qryptoe-notices/commits/main/notices/notices.json");
    if (historyHref) {
      var historyRow = el("p", "revision-history");
      var historyLink = el("a", "", "View revision history on GitHub →");
      historyLink.href = historyHref;
      historyLink.target = "_blank";
      historyLink.rel = "noopener noreferrer";
      historyRow.appendChild(historyLink);
      body.appendChild(historyRow);
    }

    details.appendChild(body);
    card.appendChild(details);
    if (catalogVerified && window.QryptoeReview) window.QryptoeReview.mount(card, notice);
    return card;
  }

  function matchesSearch(n, q) {
    if (!q) return true;
    return [n.id, n.title, n.category, n.summary].some(function (field) {
      return str(field).toLowerCase().indexOf(q) !== -1;
    });
  }

  function renderNotices() {
    clear(stackEl);
    var q = searchQuery.trim().toLowerCase();
    var filtered = allNotices.filter(function (n) {
      var verdictOk = activeVerdict === "ALL" || n.verdict === activeVerdict;
      return verdictOk && matchesSearch(n, q);
    });
    if (filtered.length === 0) {
      stackEl.appendChild(el("div", "empty-state", "No notices match this filter."));
      return;
    }
    filtered.forEach(function (notice) {
      stackEl.appendChild(renderCard(notice));
    });
  }

  function renderLedger() {
    clear(ledgerBodyEl);
    var ignored = allNotices.filter(function (n) {
      return n.safe_to_ignore === true;
    });
    if (ignored.length === 0) {
      var tr0 = el("tr");
      var td0 = el("td", "", "No entries logged yet.");
      td0.colSpan = 4;
      tr0.appendChild(td0);
      ledgerBodyEl.appendChild(tr0);
      return;
    }
    ignored.forEach(function (n) {
      var tr = el("tr");
      var idCell = el("td", "mono");
      var a = el("a", "", str(n.id));
      a.href = "#" + encodeURIComponent(str(n.id));
      idCell.appendChild(a);
      tr.appendChild(idCell);
      tr.appendChild(el("td", "mono", str(n.published_at)));
      tr.appendChild(el("td", "", str(n.title)));
      tr.appendChild(el("td", "", str(n.ignore_reason)));
      ledgerBodyEl.appendChild(tr);
    });
  }

  /* Browsers only apply :target to elements present at navigation time, and
     cards are rendered after notices.json loads. Mirror the hash with a class
     so a deep link highlights its card on first load as well. */
  function markHashTarget() {
    var raw = window.location.hash.slice(1);
    var id = "";
    try { id = decodeURIComponent(raw); } catch (_e) { id = raw; }
    Array.prototype.forEach.call(document.querySelectorAll(".notice-card.is-target"), function (c) {
      c.classList.remove("is-target");
    });
    if (!id) return null;
    var target = document.getElementById(id);
    if (target && target.classList.contains("notice-card")) {
      target.classList.add("is-target");
      return target;
    }
    return null;
  }

  function scrollToHash() {
    var target = markHashTarget();
    if (target) target.scrollIntoView({ block: "start" });
  }

  filterButtons.forEach(function (btn) {
    btn.addEventListener("click", function () {
      activeVerdict = btn.dataset.verdict || "ALL";
      filterButtons.forEach(function (b) {
        var on = b === btn;
        b.classList.toggle("active", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
      renderNotices();
    });
  });

  if (searchInput) {
    searchInput.addEventListener("input", function (e) {
      searchQuery = e.target.value || "";
      renderNotices();
    });
  }

  window.addEventListener("hashchange", scrollToHash);
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
    if (a) setTimeout(markHashTarget, 0);
  });

  fetch("./notices.json", { cache: "no-cache", credentials: "same-origin" })
    .then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    })
    .then(async function (data) {
      allNotices = Array.isArray(data) ? data : [];
      catalogVerified = uniqueIds(data) &&
        (await Promise.all(data.map(n => matchesNotice(n, sha256Hex)))).every(Boolean);
      renderNotices();
      renderLedger();
      scrollToHash();
    })
    .catch(function () {
      clear(stackEl);
      stackEl.appendChild(
        el("div", "empty-state", "Unable to load notices.json. Serve this folder over HTTP/HTTPS.")
      );
    });
})();
