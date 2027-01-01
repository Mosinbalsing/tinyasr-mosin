# The TinyASR commit this repo builds from (Apache 2.0 since ded454f). Change it deliberately: TinyASR's C API and
# model files are still changing, and packages/core/src/catalog.ts has LIBRARY_VERSION to match.
TINYASR_REPO=https://github.com/dkaraush/tinyasr.git
TINYASR_COMMIT=caecfc07cc1ebc5cc13337642ae7641c56455a6d
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VENDOR="$ROOT/vendor/tinyasr"

fetch_tinyasr() {
  if [ ! -d "$VENDOR/.git" ]; then
    mkdir -p "$ROOT/vendor"
    # --filter skips the model files (about 1.3 GB) that the repo also holds
    git clone --filter=blob:limit=5m --no-checkout "$TINYASR_REPO" "$VENDOR"
  fi
  git -C "$VENDOR" fetch --quiet origin "$TINYASR_COMMIT" 2>/dev/null || true
  git -C "$VENDOR" -c advice.detachedHead=false checkout --quiet "$TINYASR_COMMIT" -- . 2>/dev/null || git -C "$VENDOR" checkout --quiet "$TINYASR_COMMIT"
}
