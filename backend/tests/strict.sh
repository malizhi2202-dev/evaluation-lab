#!/usr/bin/env bash
# Run the real web build against a fresh PostgreSQL cluster, never the user's API.
set -euo pipefail
cd "$(dirname "$0")/../.."
unset LAB_BUCKET LAB_TARGETS DATABASE_URL LAB_HOME LAB_ALLOWED_TARGETS LAB_RESUME LAB_RESUME_RENDER
source scripts/env.sh
export PYTHON="${PYTHON:-python3}"
work=$(mktemp -d "$PWD/.lab/ui.XXXXXX")
echo "Test artifacts: $work"
export LAB_HOME="$work" DATABASE_URL="postgresql:///postgres?host=$work&port=55432&user=$(id -un)"
read -r web LAB_PORT < <("$PYTHON" - <<'PY'
import socket
ports=[socket.socket() for _ in range(2)]
for s in ports: s.bind(('127.0.0.1',0))
print(*(s.getsockname()[1] for s in ports))
PY
)
export LAB_PORT LAB_URL="http://127.0.0.1:$web"
export LAB_CODEX_PATH="$work/codex" LAB_CLAUDE_PATH="$work/new-cli"
mkdir "$work/.codex"
echo 'model = "qa-test"' > "$work/.codex/config.toml"
cp backend/tests/fixture_codex.py "$work/codex"
chmod +x "$work/codex"
mkdir "$work/objects"
initdb -D "$work/db" -A trust -E UTF8 --locale=C >"$work/init.log"
cleanup(){
 if [[ -n "${api_pid:-}" ]]; then kill "$api_pid" 2>/dev/null || true; fi
 if [[ -f "$work/nginx.pid" ]]; then nginx -p "$work/" -c nginx.conf -s quit || true; fi
 pg_ctl -D "$work/db" -m fast -w stop >/dev/null || true
}
trap cleanup EXIT
pg_ctl -D "$work/db" -l "$work/postgres.log" -o "-k $work -c listen_addresses='' -p 55432" -w start
HOME="$work" backend/target/debug/evaluation-lab >"$work/api.log" 2>&1 &
api_pid=$!
sed "s|@ROOT@/frontend/dist|${LAB_WEB_ROOT:-$PWD/frontend/dist}|g;s|@ROOT@|$PWD|g;s|30004|$web|g;s|30104|$LAB_PORT|g" scripts/nginx.conf.in > "$work/nginx.conf"
nginx -p "$work/" -c nginx.conf
curl -fs --retry 6 --retry-connrefused "http://127.0.0.1:$LAB_PORT/api/health" >/dev/null
curl -fsS "$LAB_URL/api/health"
echo
"$PYTHON" -u backend/tests/strict.py empty
for memory in 0 1; do
 LAB_WRITE_TEST=1 LAB_TEST_MEMORY=$memory "$PYTHON" -u backend/tests/browser.py
done
"$PYTHON" -u backend/tests/strict.py full
