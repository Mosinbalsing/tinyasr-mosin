#!/usr/bin/env bash
# Builds packages/web/wasm/tinyasr.wasm and tinyasr-relaxed.wasm from the pinned TinyASR commit.
# Needs Rust (https://rustup.rs) and: rustup target add wasm32-unknown-unknown
# The threaded builds (tinyasr-mt*.wasm) need nightly Rust with build-std; see web/build.sh in TinyASR.
set -euo pipefail
source "$(dirname "$0")/upstream.sh"
fetch_tinyasr
cd "$VENDOR/web/wasm"
REMAP="--remap-path-prefix=$VENDOR=/tinyasr --remap-path-prefix=$HOME=/home"
RUSTFLAGS="-C target-feature=+simd128 $REMAP" cargo build --release --target wasm32-unknown-unknown
RUSTFLAGS="-C target-feature=+simd128,+relaxed-simd $REMAP" cargo build --release --target wasm32-unknown-unknown --target-dir target/relaxed
OUT="$ROOT/packages/web/wasm"
cp target/wasm32-unknown-unknown/release/tinyasr_web.wasm "$OUT/tinyasr.wasm"
cp target/relaxed/wasm32-unknown-unknown/release/tinyasr_web.wasm "$OUT/tinyasr-relaxed.wasm"
cp "$VENDOR/LICENSE" "$OUT/LICENSE-tinyasr"
ls -la "$OUT"
