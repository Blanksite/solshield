#!/bin/sh
# Builds SolShield's Lean 4 sBPF Policy Guard from repository root into "$OUT"
# Compatible with ghcr.io/midtermdev/lean-verify:4.36.0 (OtterSec solana-verify).
set -eu

if [ -z "${OUT:-}" ]; then
  OUT="$(pwd)/verify/target/deploy/solshield_policy.so"
fi

case "$OUT" in
  /*) OUT_ABS="$OUT" ;;
  *) OUT_ABS="$(pwd)/$OUT" ;;
esac

if [ -d "/opt/lean/bin" ]; then
  PATH="/opt/lean/bin:$PATH"
  export PATH
fi

mkdir -p "$(dirname "$OUT_ABS")"
cd formal-svm
lake build
lake exe build-sbpf "$OUT_ABS" --certify
