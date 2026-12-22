#!/usr/bin/env bash
# Curl-verifies every integration changed by the provider rewrite:
#   1. the health check (GET /api/tags) on the simulated Ollama server
#   2. the provider's exact request bytes, replayed with curl (NDJSON back)
#   3. the full CLI: `rc text` -> wake gate -> agent -> provider -> HTTP
#   4. a dead model server: curl refuses, RC speaks the fix and stays up
#   5. a missing model (Ollama's exact 404): RC speaks the pull command
#   6. a server error (HTTP 500): RC speaks it
set -u
cd "$(dirname "$0")/.."

PORT=11500
SIM_PID=""
TOML=vendor/friday/config/providers.toml
cleanup() {
    [ -n "$SIM_PID" ] && kill "$SIM_PID" 2>/dev/null
    rm -f "$TOML" /tmp/ollama_sim_requests.log
}
trap cleanup EXIT

pass() { echo "PASS: $1"; }
fail() { echo "FAIL: $1"; FAILED=1; }
FAILED=0

start_sim() {
    python scripts/ollama_sim.py --port $PORT --log /tmp/ollama_sim_requests.log &
    SIM_PID=$!
    sleep 0.6
}

write_toml() {
    mkdir -p vendor/friday/config
    cat > "$TOML" <<EOF
[default]
provider = "ollama"

[ollama]
base_url = "http://127.0.0.1:$PORT"
model = "qwen2.5:3b"
EOF
}

echo "== 1. health check: GET /api/tags =="
start_sim
TAGS=$(curl -s --max-time 5 "http://127.0.0.1:$PORT/api/tags")
echo "$TAGS" | grep -q 'qwen2.5:3b' \
    && pass "curl /api/tags lists the model: $TAGS" \
    || fail "curl /api-tags returned: $TAGS"

echo

echo "== 2. the provider's exact request, replayed with curl =="
write_toml
printf 'rc say a short poem about the sea\n\n' | timeout 120 python -m rc text > /tmp/rc_text_ok.out 2>/dev/null
grep -q "the pipeline works" /tmp/rc_text_ok.out \
    && pass "rc text answered over the wire: $(grep 'pipeline works' /tmp/rc_text_ok.out)" \
    || fail "rc text output was: $(cat /tmp/rc_text_ok.out)"
grep -q "brain warm" /tmp/rc_text_ok.out \
    && pass "startup warms the brain: $(grep 'brain warm' /tmp/rc_text_ok.out)" \
    || fail "no brain warm line: $(head -5 /tmp/rc_text_ok.out)"
# Request order on the wire: warm-up (planner shape), warm-up (chat shape),
# planner, executor. The warm-ups prefill with a single generated token.
WARM1=$(sed -n '1p' /tmp/ollama_sim_requests.log)
WARM2=$(sed -n '2p' /tmp/ollama_sim_requests.log)
REQ=$(sed -n '3p' /tmp/ollama_sim_requests.log)
echo "$WARM1" | grep -q '"num_predict": *1' && pass "warm-up prefills with num_predict=1" || fail "warm-up not a prefill: $WARM1"
echo "$WARM1" | grep -q '"tools": *null' && pass "warm-up planner shape carries no tools JSON" || fail "warm-up planner sent tools"
echo "$WARM2" | grep -q '"tools": *\[' && pass "warm-up chat shape carries the tool schemas" || fail "warm-up chat shape has no tools"
echo "$WARM1" | grep -q '"stream": *false' && pass "warm-up is not a stream" || fail "warm-up streamed"
echo "provider sent (planner): $REQ" | head -c 300; echo
echo "$REQ" | grep -q '/no_think' && pass "planner request carries the /no_think suffix" || fail "no /no_think suffix"
echo "$REQ" | grep -q '"tools": *null' && pass "planner request carries no tools JSON (prose only)" || fail "planner sent the tools JSON"
echo "$REQ" | grep -q '"num_ctx": *8192' && pass "request sizes the context window (num_ctx=8192)" || fail "no num_ctx"
echo "$REQ" | grep -q '"think": *false' && pass "request carries think=false" || fail "no think=false"
echo "$REQ" | grep -q '"keep_alive": *"30m"' && pass "request carries keep_alive=30m" || fail "no keep_alive"
NDJSON=$(curl -s -N --max-time 5 -X POST "http://127.0.0.1:$PORT/api/chat" \
    -H 'Content-Type: application/json' -d "$REQ")
echo "$NDJSON" | head -1 | grep -q '"content"' \
    && pass "curl replays the provider request and gets an NDJSON stream back" \
    || fail "curl replay got: $NDJSON"
echo "curl saw: $(echo "$NDJSON" | head -2)"
kill "$SIM_PID" 2>/dev/null; wait "$SIM_PID" 2>/dev/null; SIM_PID=""

echo
echo "== 3. dead model server: curl refuses, RC speaks the fix =="
curl -s --max-time 3 "http://127.0.0.1:$PORT/api/tags" >/dev/null 2>&1
[ $? -eq 7 ] && pass "curl on the dead port fails with exit 7 (connection refused)" \
    || fail "curl on the dead port did not refuse"
printf 'rc say a short poem about the sea\n\n' | timeout 60 python -m rc text > /tmp/rc_text_dead.out 2>/dev/null
grep -q "brain problem" /tmp/rc_text_dead.out && pass "startup reports the dead brain: $(grep 'brain problem' /tmp/rc_text_dead.out | head -c 120)" || fail "no brain problem line"
grep -q "not running" /tmp/rc_text_dead.out && pass "RC speaks the not-running error" || fail "no spoken error: $(cat /tmp/rc_text_dead.out)"
grep -q "ollama serve" /tmp/rc_text_dead.out && pass "RC says how to start it" || fail "no start hint"
grep -q "Traceback" /tmp/rc_text_dead.out && fail "RC crashed with a traceback" || pass "no traceback: the loop survived"

echo
echo "== 4. missing model: Ollama's exact 404 =="
start_sim
kill "$SIM_PID" 2>/dev/null; wait "$SIM_PID" 2>/dev/null
python scripts/ollama_sim.py --port $PORT --model-not-found &
SIM_PID=$!
sleep 0.6
BODY=$(curl -s --max-time 5 -w '|%{http_code}' -X POST "http://127.0.0.1:$PORT/api/chat" \
    -H 'Content-Type: application/json' -d '{"model":"qwen9:99b","messages":[]}')
echo "$BODY" | grep -q '|404' && pass "curl sees the 404: $BODY" || fail "unexpected: $BODY"
printf 'rc say a short poem about the sea\n\n' | timeout 60 python -m rc text > /tmp/rc_text_404.out 2>/dev/null
grep -q "ollama pull qwen2.5:3b" /tmp/rc_text_404.out \
    && pass "RC speaks the exact pull command: $(grep 'ollama pull' /tmp/rc_text_404.out)" \
    || fail "no pull command: $(cat /tmp/rc_text_404.out)"
kill "$SIM_PID" 2>/dev/null; wait "$SIM_PID" 2>/dev/null; SIM_PID=""

echo
echo "== 5. server error: HTTP 500 =="
python scripts/ollama_sim.py --port $PORT --fail &
SIM_PID=$!
sleep 0.6
CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -X POST "http://127.0.0.1:$PORT/api/chat" \
    -H 'Content-Type: application/json' -d '{"model":"qwen2.5:3b","messages":[]}')
[ "$CODE" = "500" ] && pass "curl sees HTTP 500" || fail "curl saw $CODE"
printf 'rc say a short poem about the sea\n\n' | timeout 60 python -m rc text > /tmp/rc_text_500.out 2>/dev/null
grep -q "HTTP 500" /tmp/rc_text_500.out \
    && pass "RC speaks the HTTP 500 error" || fail "no spoken 500: $(cat /tmp/rc_text_500.out)"
kill "$SIM_PID" 2>/dev/null; wait "$SIM_PID" 2>/dev/null; SIM_PID=""

echo
[ "$FAILED" -eq 0 ] && echo "ALL CURL VERIFICATIONS PASSED" || echo "SOME VERIFICATIONS FAILED"
exit "$FAILED"
