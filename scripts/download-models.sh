#!/usr/bin/env bash
# Downloads model files from TinyASR's Hugging Face repo into a folder you can serve yourself (your CDN, or the web
# demo's public/ folder). Usage: scripts/download-models.sh [out-dir] [model files...]
# Default: the helpers plus English (en-ru-uk) and Hindi (hi-mr-ur) into examples/web-react/public/models.
set -euo pipefail
OUT="${1:-$(dirname "$0")/../examples/web-react/public/models}"
shift || true
FILES=("$@")
[ ${#FILES[@]} -eq 0 ] && FILES=(silero_vad.onnx.gz tinylid.bin.gz tinypar.tpar.gz en-ru-uk.tzf.gz hi-mr-ur.tzf.gz)
mkdir -p "$OUT"
for f in "${FILES[@]}"; do
  [ -f "$OUT/$f" ] && { echo "have $f"; continue; }
  echo "downloading $f"
  curl -fL --retry 3 -o "$OUT/$f.part" "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/$f"
  mv "$OUT/$f.part" "$OUT/$f"
done
echo "Serve $OUT and pass its URL as modelBaseUrl (the web demo: VITE_MODEL_BASE_URL=/models/ pnpm dev)."
