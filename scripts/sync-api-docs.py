"""Refresh or check the resource table against Axum route declarations."""
import argparse
import re
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("--check", action="store_true")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
source = (root / "backend/src/api.rs").read_text()
path = root / "docs/backend-design.md"
original = path.read_text()
rows = ["| 方法 | 资源路径 |", "| --- | --- |"]
for route, handlers in re.findall(r'\.route\("([^"]+)", (.+)\)', source):
    verbs = re.findall(r'\b(get|patch|put|post|delete)\(', handlers)
    if not verbs:
        raise SystemExit(f"Unrecognized handler for {route}")
    rows.append(f"| {' / '.join(verbs).upper()} | `{route}` |")
if len(rows) - 2 != source.count(".route(") or len(rows) == 2:
    raise SystemExit("Check route declaration format")
start, end = "<!-- routes:start -->", "<!-- routes:end -->"
before, body = original.split(start)
_, after = body.split(end)
updated = before + "\n".join([start, *rows, end]) + after
if args.check and updated != original:
    raise SystemExit("Run python3 scripts/sync-api-docs.py to update the API table")
if not args.check:
    path.write_text(updated)
print(len(rows) - 2, "routes")

