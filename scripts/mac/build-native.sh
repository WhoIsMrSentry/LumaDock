#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT_DIR"
mkdir -p src/native/bin

NODE_INC="$(node -e 'console.log(require("path").resolve(process.execPath,"..","..","include","node"))' 2>/dev/null || true)"
if [ ! -f "$NODE_INC/node_api.h" ]; then
  NODE_INC="$(dirname "$(which node)")/../include/node"
fi
if [ ! -f "$NODE_INC/node_api.h" ]; then
  NODE_INC="/usr/local/include/node"
fi
if [ ! -f "$NODE_INC/node_api.h" ]; then
  NODE_INC="/opt/homebrew/include/node"
fi

echo "[LumaDock] Building universal macOS darwin-window.node (arm64 + x86_64)..."
clang -arch arm64 -arch x86_64 \
  -bundle -undefined dynamic_lookup \
  -I"$NODE_INC" -framework Cocoa -framework CoreGraphics \
  -fobjc-arc -O2 \
  src/native/darwin-window.m \
  -o src/native/bin/darwin-window.node

echo "[LumaDock] Building universal macOS lumadock-mac-helper (arm64 + x86_64)..."
swiftc -O -target arm64-apple-macos12.0 src/native/darwin-helper.swift -o src/native/bin/lumadock-mac-helper-arm64
swiftc -O -target x86_64-apple-macos12.0 src/native/darwin-helper.swift -o src/native/bin/lumadock-mac-helper-x64
lipo -create -output src/native/bin/lumadock-mac-helper \
  src/native/bin/lumadock-mac-helper-arm64 \
  src/native/bin/lumadock-mac-helper-x64
rm -f src/native/bin/lumadock-mac-helper-arm64 src/native/bin/lumadock-mac-helper-x64
chmod +x src/native/bin/lumadock-mac-helper

lipo -info src/native/bin/darwin-window.node src/native/bin/lumadock-mac-helper
