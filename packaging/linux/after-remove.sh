#!/bin/sh
set -e

APPARMOR_PROFILE="/etc/apparmor.d/lumadock"

if [ -f "$APPARMOR_PROFILE" ]; then
  if command -v apparmor_parser >/dev/null 2>&1; then
    apparmor_parser -R "$APPARMOR_PROFILE" 2>/dev/null || true
  fi
  rm -f "$APPARMOR_PROFILE" || true
fi

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications 2>/dev/null || true
fi
