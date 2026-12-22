#!/usr/bin/env bash
set -euo pipefail
base=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
echo "Artifacts: $out"
cd "$out"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$out/target}"
cp "$base/sample.html" .
cargo test --locked --manifest-path "$base/Cargo.toml" --test chinese
python3 "$base/ocr.py"
cargo run --locked --manifest-path "$base/Cargo.toml" -- clean.png
office() {
    timeout 60 "${SOFFICE:-soffice}" "-env:UserInstallation=file://$out/profile" --headless --norestore "$@"
}
office --convert-to 'doc:MS Word 97' sample.html
office --infilter='HTML (StarCalc)' --convert-to 'xls:MS Excel 97' sample.html
cargo run --locked --manifest-path "$base/legacy/Cargo.toml" -- sample.doc
office --convert-to pdf table.pptx bullet.pptx
office --convert-to xlsx native.xls compat.xls
python3 "$base/check.py"
if [[ -z "${OFD_JARS:-}" ]]; then
    mvn -q -f "$base/pom.xml" dependency:copy-dependencies "-DoutputDirectory=$out/jars"
    OFD_JARS=$out/jars
fi
java -cp "$OFD_JARS/*" "$base/CheckOfd.java" scan.ofd image
java -cp "$OFD_JARS/*" "$base/CheckOfd.java" invoice.ofd
if ! java -cp "$OFD_JARS/*" "$base/CheckOfd.java" invoice.ofd strict >strict.log 2>&1; then
    grep -F 'NumberFormatException: For input string: "SimSun"' strict.log || { cat strict.log; exit 1; }
    echo 'KNOWN ISSUE invoice.ofd font reference'
fi
