#!/bin/bash
# Local API checks against a running wrangler dev. Usage: api-local-test.sh BASE
B="${1:-http://127.0.0.1:8877}"
pass=0; fail=0
chk() { if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "PASS $1 [$3]"; else fail=$((fail+1)); echo "FAIL $1 expected=$2 got=$3"; fi; }
code() { curl -s -o /tmp/gb54-body -w '%{http_code}' "$@"; }
E="$B/notices/api/event"
chk "valid copy_line same-origin Origin" 204 "$(code -X POST "$E" -H 'Origin: https://qryptoe.com' -H 'Content-Type: application/json' --data '{"id":"QRYP-2026-001","action":"copy_line"}')"
chk "valid cite via Referer only" 204 "$(code -X POST "$E" -H 'Referer: https://qryptoe.com/notices/' -H 'Content-Type: application/json' --data '{"id":"QRYP-2026-001","action":"cite"}')"
chk "valid copy_link" 204 "$(code -X POST "$E" -H 'Origin: https://qryptoe.com' -H 'Content-Type: application/json' --data '{"id":"QRYP-2027-001","action":"copy_link"}')"
chk "invalid id format" 400 "$(code -X POST "$E" -H 'Origin: https://qryptoe.com' --data '{"id":"bad","action":"cite"}')"
chk "unknown id" 400 "$(code -X POST "$E" -H 'Origin: https://qryptoe.com' --data '{"id":"QRYP-2099-999","action":"cite"}')"
chk "invalid action" 400 "$(code -X POST "$E" -H 'Origin: https://qryptoe.com' --data '{"id":"QRYP-2026-001","action":"share"}')"
chk "invalid JSON" 400 "$(code -X POST "$E" -H 'Origin: https://qryptoe.com' --data '{nope')"
chk "array body" 400 "$(code -X POST "$E" -H 'Origin: https://qryptoe.com' --data '[]')"
chk "cross-origin Origin" 403 "$(code -X POST "$E" -H 'Origin: https://evil.example' --data '{"id":"QRYP-2026-001","action":"cite"}')"
chk "cross-origin Origin beats good Referer" 403 "$(code -X POST "$E" -H 'Origin: https://evil.example' -H 'Referer: https://qryptoe.com/notices/' --data '{"id":"QRYP-2026-001","action":"cite"}')"
chk "http origin rejected" 403 "$(code -X POST "$E" -H 'Origin: http://qryptoe.com' --data '{"id":"QRYP-2026-001","action":"cite"}')"
chk "no Origin or Referer" 403 "$(code -X POST "$E" --data '{"id":"QRYP-2026-001","action":"cite"}')"
chk "cross-origin Referer only" 403 "$(code -X POST "$E" -H 'Referer: https://evil.example/' --data '{"id":"QRYP-2026-001","action":"cite"}')"
BIG=$(python3 -c "import json;print(json.dumps({'id':'QRYP-2026-001','action':'cite','pad':'x'*1100}))")
chk "body > 1KB" 413 "$(code -X POST "$E" -H 'Origin: https://qryptoe.com' --data "$BIG")"
chk "GET event" 405 "$(code "$E" -H 'Origin: https://qryptoe.com')"
chk "unknown api path" 404 "$(code "$B/notices/api/other")"
sc=$(curl -s -D - -o /dev/null -X POST "$E" -H 'Origin: https://qryptoe.com' --data '{"id":"QRYP-2026-001","action":"copy_line"}' | grep -ci '^set-cookie')
chk "no Set-Cookie on event" 0 "$sc"
echo "stats: $(code "$B/notices/api/stats") $(cat /tmp/gb54-body)"
echo "TOTAL $((pass+fail)) PASS $pass FAIL $fail"
