#!/usr/bin/env bash
# Builds TinyASR's static library for Android into packages/react-native/android/src/main/jniLibs-static/<abi>/.
# Needs Rust, the Android NDK (ANDROID_NDK_HOME), and: rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
set -euo pipefail
source "$(dirname "$0")/upstream.sh"
fetch_tinyasr
: "${ANDROID_NDK_HOME:?set ANDROID_NDK_HOME to your NDK folder}"
API=24
HOST=$(ls "$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/" | head -1)
BIN="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/$HOST/bin"
OUT="$ROOT/packages/react-native/android/src/main/jniLibs-static"
build() { # rust target, abi, clang prefix
  local t=$1 abi=$2 cc=$3
  local up=$(echo "$t" | tr 'a-z-' 'A-Z_')
  env "CARGO_TARGET_${up}_LINKER=$BIN/${cc}${API}-clang" "CC_${t//-/_}=$BIN/${cc}${API}-clang" "AR_${t//-/_}=$BIN/llvm-ar" \
    cargo build --manifest-path "$VENDOR/Cargo.toml" --release --features c-api --target "$t"
  mkdir -p "$OUT/$abi"
  cp "$VENDOR/target/$t/release/libtinyasr.a" "$OUT/$abi/"
}
build aarch64-linux-android arm64-v8a aarch64-linux-android
build armv7-linux-androideabi armeabi-v7a armv7a-linux-androideabi
build x86_64-linux-android x86_64 x86_64-linux-android
cp "$VENDOR/include/"*.h "$ROOT/packages/react-native/android/src/main/cpp/include/"
ls -laR "$OUT"
