#!/usr/bin/env bash
set -eu
cd "$(dirname "${BASH_SOURCE[0]}")/.."
umask 077
export LAB_HOME="${LAB_HOME:-$PWD/.lab}"
mkdir -p "$LAB_HOME" "$LAB_HOME/objects"
export PATH="$(pg_config --bindir):$LAB_HOME/bin:$PATH"
export DATABASE_URL="${DATABASE_URL:-postgresql:///postgres?host=$LAB_HOME&port=55432&user=$(id -un)}"
export LAB_PORT="${LAB_PORT:-30104}"
