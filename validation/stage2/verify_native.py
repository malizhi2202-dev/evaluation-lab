"""Check a standalone Rust process against NumPy and the saved Python binding run."""
import json
import subprocess
import tempfile
from pathlib import Path

from bench import SIZE, SQL, generate

ROOT = Path(__file__).resolve().parent


def main():
    n, = SIZE
    if n != 1_000_000:
        raise ValueError("expected 1,000,000 rows")
    baseline = json.loads((ROOT / "results/bench.json").read_text())[str(n)]
    report = {"input_rows": n, "pairs": n // 2, "queries": {}}
    with tempfile.TemporaryDirectory() as tmp:
        data = generate(Path(tmp), n)
        report["parquet_bytes"] = data["bytes"]
        for index, (kind, sql) in enumerate(SQL.items()):
            result = json.loads(subprocess.check_output(
                [ROOT / "target/debug/datafusion-check", tmp, sql]
            ))
            reference = baseline[str(index)]
            if result["version"] != reference["version"]:
                raise ValueError("DataFusion versions differ")
            if result["rows"] != data["expected"][index] or result["rows"] != reference["rows"]:
                raise ValueError(f"{kind} differs from NumPy or Python binding")
            report["queries"][kind] = result
            print(kind, len(result["rows"]), "rows verified",
                  round(result["median_ms"], 2), "ms", result["process_peak_mib"], "MiB")
        grouped = report["queries"]["group"]["rows"]
        paired = report["queries"]["pair"]["rows"]
        if sum(row[2] for row in grouped) != n or sum(row[1] for row in paired) != n // 2:
            raise ValueError("incomplete population")
    report["checked_against"] = ["NumPy", "results/bench.json"]
    (ROOT / "results/native.json").write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    main()
