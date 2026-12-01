#!/bin/sh
set -e
# User-space installer for extracted LumaDock Linux tar.gz or AppImage on any distro.
TARGET="${1:-}"
if [ -z "$TARGET" ] || [ ! -e "$TARGET" ]; then
  echo "Usage: $0 /path/to/LumaDock-directory-or-AppImage" >&2
  exit 1
fi

ABS_TARGET=$(cd "$(dirname "$TARGET")" && pwd)/$(basename "$TARGET")
BIN_DIR="${XDG_BIN_HOME:-$HOME/.local/bin}"
APP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$BIN_DIR" "$APP_DIR"

if [ -d "$ABS_TARGET" ] && [ -x "$ABS_TARGET/lumadock" ]; then
  EXEC_PATH="$ABS_TARGET/lumadock"
else
  chmod +x "$ABS_TARGET" 2>/dev/null || true
  EXEC_PATH="$ABS_TARGET"
fi

ln -sf "$EXEC_PATH" "$BIN_DIR/lumadock"
cat > "$APP_DIR/lumadock.desktop" << EOF
[Desktop Entry]
Type=Application
Name=LumaDock
Comment=Floating Dynamic Island AI & Developer Companion
Exec="$EXEC_PATH" --enable-transparent-visuals --ozone-platform-hint=auto %U
Terminal=false
Categories=Utility;Development;
StartupWMClass=LumaDock
EOF

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q "$APP_DIR" 2>/dev/null || true
fi
echo "Installed LumaDock shortcut to $APP_DIR/lumadock.desktop and $BIN_DIR/lumadock"
