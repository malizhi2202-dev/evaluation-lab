#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
base=$PWD
out=$(mktemp -d)
echo "Output $out"
cargo build --locked --target-dir "$base/target"
exe=$base/target/debug/invoice-pilot
cd "$out"
"$exe" freeze
"$exe" questions
RAYON_NUM_THREADS=12 "$exe" render
typst compile "$base/tax.typ" tax.pdf
typst compile --ppi 115 "$base/tax.typ" tax.png
OPENBLAS_NUM_THREADS=1 python -B "$base/verify.py" | tee results.txt
