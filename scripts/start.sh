#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/env.sh"
if [[ "$DATABASE_URL" == *"host=$LAB_HOME&"* ]]; then
 if [[ ! -f "$LAB_HOME/pg/PG_VERSION" ]]; then
   initdb -D "$LAB_HOME/pg" -A trust -E UTF8 --locale=C >/dev/null
 fi
 if ! pg_ctl -D "$LAB_HOME/pg" status >/dev/null; then
   pg_ctl -D "$LAB_HOME/pg" -l "$LAB_HOME/pg.log" -o "-k $LAB_HOME -c listen_addresses='' -p 55432" -w start
 fi
fi
cargo build --manifest-path backend/Cargo.toml --locked -j 8
source scripts/login-path.sh
exec backend/target/debug/evaluation-lab
