#!/usr/bin/env bash
# Run main.ts on all 13 public examples and score each with the official checker.
# Usage: bash test/run-local.sh /path/to/kit
set -euo pipefail
KIT="${1:?usage: run-local.sh /path/to/kit}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/in" "$TMP/out" "$TMP/out2"
pass=0; total=0
for f in "$KIT"/examples/input/*.in; do
  id="$(basename "$f" .in)"
  cp "$f" "$TMP/in/"
  MAKEFUN_INPUT_DIR="$TMP/in" MAKEFUN_OUTPUT_DIR="$TMP/out" node "$ROOT/main.ts"
  # determinism: run twice, compare bytes
  MAKEFUN_INPUT_DIR="$TMP/in" MAKEFUN_OUTPUT_DIR="$TMP/out2" node "$ROOT/main.ts"
  if cmp -s "$TMP/out/$id.out" "$TMP/out2/$id.out"; then det="deterministic"; else det="NON-DETERMINISTIC"; fi
  ref="$KIT/examples/reference/$id.out"
  [ -f "$ref" ] || ref="$KIT/examples/reference/checker/../$id.out"
  total=$((total+1))
  if node "$KIT/examples/reference/checker/pack/main.ts" "$f" "$ref" "$TMP/out/$id.out"; then
    pass=$((pass+1)); res="PASS"
  else
    res="FAIL"
  fi
  echo "$id: $res ($det)"
  rm -f "$TMP/in/$id.in" "$TMP/out/$id.out" "$TMP/out2/$id.out"
done
echo "passed $pass/$total"
