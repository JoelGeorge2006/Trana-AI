#!/usr/bin/env bash
# Download the on-device voice models for the Android app (pinned revisions, verified by SHA-256).
#  - AI4Bharat IndicConformer Hindi (CTC, int8), exported for sherpa-onnx
#  - Silero VAD v5 (speech start / end)
#  - sherpa-onnx Android library (AAR)
# Needs internet on the build machine once. The phone never downloads anything.
set -euo pipefail
cd "$(dirname "$0")/.."
ASSETS=android/app/src/main/assets/voice
LIBS=android/app/libs
HF=https://huggingface.co
HI_REPO=daxpatel235/sherpa-onnx-indicconformer-hi-ctc-int8
HI_REV=a8ffc1367991f55519533c4f83f5bc383a7a35a4
SHERPA=2.0.3

sha() { shasum -a 256 "$1" | cut -d' ' -f1; }
fetch() { # url dest sha256
  local url=$1 dest=$2 want=$3
  mkdir -p "$(dirname "$dest")"
  if [[ -f "$dest" && "$(sha "$dest")" == "$want" ]]; then echo "ok    $dest"; return; fi
  echo "fetch $dest"
  curl -fsSL --retry 3 --connect-timeout 20 -o "$dest.part" "$url"
  local got; got=$(sha "$dest.part")
  if [[ "$got" != "$want" ]]; then echo "CHECKSUM MISMATCH for $dest: $got" >&2; rm -f "$dest.part"; exit 1; fi
  mv "$dest.part" "$dest"
}

fetch https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad_v5.onnx \
  "$ASSETS/silero_vad.onnx" 6b99cbfd39246b6706f98ec13c7c50c6b299181f2474fa05cbc8046acc274396
fetch "$HF/$HI_REPO/resolve/$HI_REV/model.int8.onnx" "$ASSETS/hi/model.int8.onnx" 00da0b531b40ca5e85047d228be4737d3d2b2a7c3b02cb47b43c74a512a7db3e
fetch "$HF/$HI_REPO/resolve/$HI_REV/tokens.txt" "$ASSETS/hi/tokens.txt" 152e58dc9469feb8f74fb006245616ad7cd91b3f7a5ace72ec53f970db10c981
fetch "https://github.com/k2-fsa/sherpa-onnx/releases/download/v$SHERPA/sherpa-onnx-$SHERPA.aar" \
  "$LIBS/sherpa-onnx-$SHERPA.aar" 4c766e2e74c9d33d595338c21fe3b305c73ba45d47e96a235675c33142a2ec50
echo "Voice models ready."
