#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
prefix="${LAB_NGINX_DIR:-$PWD/.lab/nginx}"
mkdir -p "$prefix"
test -s frontend/dist/index.html
sed "s|@ROOT@|$PWD|g" scripts/nginx.conf.in > "$prefix/lab.next"
nginx -t -p "$prefix/" -c lab.next
mv "$prefix/lab.next" "$prefix/nginx.conf"
if [[ -s "$prefix/nginx.pid" ]] && kill -0 "$(cat "$prefix/nginx.pid")" 2>/dev/null; then
 nginx -p "$prefix/" -c nginx.conf -s reload
else
 nginx -p "$prefix/" -c nginx.conf
fi
