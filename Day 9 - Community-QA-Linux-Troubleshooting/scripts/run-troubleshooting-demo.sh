#!/usr/bin/env bash
set -u

LOG_FILE="/var/log/community-qa/service.log"
: > "$LOG_FILE"

echo "=== STEP 1: Simulate a stale process holding port 3000 ==="
node -e "require('http').createServer((_, r) => r.end('stale')).listen(3000, '0.0.0.0')" &
STALE_PID=$!
sleep 0.5
echo "Started stale background listener (PID=$STALE_PID) on port 3000."

echo ""
echo "=== STEP 2: Attempt to start Community Q&A service (expected to fail) ==="
node /app/src/qa-service.js || echo "Service exited with status $?"

echo ""
echo "=== STEP 3: Inspect logs (Command 1: tail) ==="
echo "$ tail -n 10 $LOG_FILE"
tail -n 10 "$LOG_FILE"

echo ""
echo "=== STEP 4: Inspect listening ports (Command 2: ss) ==="
echo "$ ss -tulpn"
ss -tulpn

echo ""
echo "=== STEP 5: Inspect running processes (Command 3: ps) ==="
echo "$ ps aux"
ps aux

echo ""
echo "=== STEP 6: Inspect disk space (Command 4: df) ==="
echo "$ df -h / /var/log/community-qa"
df -h / /var/log/community-qa

echo ""
echo "=== STEP 7: Inspect file & log permissions (Command 5: ls -la) ==="
echo "$ ls -la /app/src /var/log/community-qa"
ls -la /app/src /var/log/community-qa

echo ""
echo "=== STEP 8: Resolve port conflict (kill stale PID) and restart service ==="
echo "$ kill $STALE_PID"
kill "$STALE_PID"
wait "$STALE_PID" 2>/dev/null || true

node /app/src/qa-service.js &
QA_PID=$!
sleep 0.5

echo ""
echo "=== STEP 9: Verify port binding, logs, and live Community Q&A endpoint ==="
ss -tulpn
curl -s http://127.0.0.1:3000/health && echo ""
curl -s http://127.0.0.1:3000/api/questions && echo ""
tail -n 5 "$LOG_FILE"

kill "$QA_PID" 2>/dev/null || true
wait "$QA_PID" 2>/dev/null || true
