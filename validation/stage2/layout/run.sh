#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
base=$PWD
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
: "${JARS:?set JARS to absolute path ending in /*}"
cargo build --locked --target-dir "$work/build"
javac -encoding UTF-8 -cp "$JARS" -d "$work" Render.java ../../rust-formats/CheckOfd.java
cd "$work"
if java -cp ".:$JARS" CheckOfd "$base/../../rust-formats/samples/invoice.ofd" strict >negative.log 2>&1; then
    echo "Unexpected success for invalid font reference"; exit 1
fi
grep -m1 'NumberFormatException.*SimSun' negative.log
font="${FONT:-/usr/share/fonts/truetype/wqy/wqy-microhei.ttc}"
python -m fontTools.subset "$font" --font-number=0 --text='发票编号 FP0123456789价税合计.' --output-file=subset.ttf
./build/debug/ofd-layout-check
java -cp ".:$JARS" CheckOfd invoice.ofd strict
java -Djava.awt.headless=true -cp ".:$JARS" Render
typst --version
typst compile "$base/report.typ" report.pdf
python "$base/verify.py"
mkdir -p "$base/samples"
cp invoice.ofd report.pdf ofd-{1,2}.png report-{1,2}.png "$base/samples/"
