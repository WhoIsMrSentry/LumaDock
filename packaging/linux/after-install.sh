#!/bin/sh
set -e

APP_DIR="/opt/LumaDock"
SANDBOX="$APP_DIR/chrome-sandbox"
APPARMOR_PROFILE="/etc/apparmor.d/lumadock"

if [ -f "$SANDBOX" ]; then
  chown root:root "$SANDBOX" 2>/dev/null || true
  chmod 4755 "$SANDBOX" 2>/dev/null || true
fi

if [ -d /etc/apparmor.d ] && command -v apparmor_parser >/dev/null 2>&1; then
  cat > "$APPARMOR_PROFILE" << 'EOF'
abi <abi/4.0>,
include <tunables/global>

profile lumadock /opt/LumaDock/lumadock flags=(unconfined) {
  userns,

  include if exists <local/lumadock>
}
EOF
  apparmor_parser -r "$APPARMOR_PROFILE" 2>/dev/null || true
fi

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications 2>/dev/null || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor 2>/dev/null || true
fi
