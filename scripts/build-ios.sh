#!/usr/bin/env bash
# Builds packages/react-native/ios/TinyASR.xcframework (device + simulator). macOS with Xcode only.
# Needs: rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
set -euo pipefail
source "$(dirname "$0")/upstream.sh"
fetch_tinyasr
for t in aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios; do
  cargo build --manifest-path "$VENDOR/Cargo.toml" --release --features c-api --target "$t"
done
T="$VENDOR/target"
mkdir -p "$T/ios-sim"
lipo -create "$T/aarch64-apple-ios-sim/release/libtinyasr.a" "$T/x86_64-apple-ios/release/libtinyasr.a" -output "$T/ios-sim/libtinyasr.a"
OUT="$ROOT/packages/react-native/ios/TinyASR.xcframework"
rm -rf "$OUT"
xcodebuild -create-xcframework \
  -library "$T/aarch64-apple-ios/release/libtinyasr.a" -headers "$VENDOR/include" \
  -library "$T/ios-sim/libtinyasr.a" -headers "$VENDOR/include" \
  -output "$OUT"
