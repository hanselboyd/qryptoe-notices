// build_hashes.py uses fixed ASCII keys and only string leaves. Rebuild
// this exact schema in sorted order, preserving array order and Unicode.
// Never hash a parsed/reformatted copy of the supplied canonical bytes.
const fields = [
  "action_required", "amendments", "applies_if", "board_line", "category",
  "id", "published_at", "sources", "summary", "title", "verdict", "version"
];
const text = value => typeof value === "string" && value.trim() !== "" &&
  !/[\uD800-\uDFFF]/u.test(value);
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);

function nested(rows, keys) {
  if (!Array.isArray(rows)) throw new TypeError("Expected a list");
  return rows.map(row => {
    if (!record(row) || Object.keys(row).length !== keys.length ||
        !keys.every(key => text(row[key]))) throw new TypeError("Invalid nested fields");
    return Object.fromEntries(keys.map(key => [key, row[key]]));
  });
}

export async function matchesNotice(n, hash) {
  try {
    if (!record(n) || !Array.isArray(n.applies_if) || !n.applies_if.every(text) ||
        !/^QRYP-\d{4}-\d{3}$/.test(n.id) || !/^\d+\.\d+$/.test(n.version) ||
        typeof n.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(n.sha256)) return false;
    const content = {};
    for (const key of fields) {
      if (key === "sources") content.sources = nested(n.sources, ["label", "url"]);
      else if (key === "amendments") content.amendments = nested(n.amendments, ["date", "note", "version"]);
      else if (key === "applies_if" || text(n[key])) content[key] = n[key];
      else return false;
    }
    return JSON.stringify(content) === n.canonical_text && await hash(n.canonical_text) === n.sha256;
  } catch {
    return false;
  }
}

export function uniqueIds(data) {
  return Array.isArray(data) && data.length > 0 && data.every(record) &&
    new Set(data.map(n => n.id)).size === data.length;
}
