#!/bin/bash
# Installs LumaDock on a Mac, or puts the newest version over the one you have:
#
#   curl -fsSL https://raw.githubusercontent.com/WhoIsMrSentry/LumaDock/main/scripts/mac/install.sh | bash
#   … | bash -s v2.0.0-beta.1        a certain version, also a beta
#
# macOS only stops programs that a browser downloaded, so there is no "Open Anyway" to click after this.
# It takes the zip of the release for your processor, compares it with the release's SHA256SUMS.txt, checks the
# signature, and puts LumaDock into Applications. It asks for no password and changes nothing else.
set -euo pipefail

main() {
  local tag=${1:-} releases='https://github.com/WhoIsMrSentry/LumaDock/releases' from arch work sums line sum name target
  [ "$(uname -s)" = Darwin ] || { echo 'This is for macOS. The other downloads: '"$releases" >&2; exit 1; }
  if [ -n "$tag" ]; then from="$releases/download/$tag"; else from="$releases/latest/download"; fi
  # uname says x86_64 in a terminal that runs in Rosetta
  if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = 1 ]; then arch=arm64; else arch=x64; fi

  work=$(mktemp -d)
  # shellcheck disable=SC2064
  trap "rm -rf '$work'" EXIT
  curl -fsSL "$from/SHA256SUMS.txt" -o "$work/sums" || { echo "No release found at $from" >&2; exit 1; }
  line=$(grep -E "^[0-9a-f]{64} [ *]LumaDock-[0-9A-Za-z.-]+-mac-$arch\.zip$" "$work/sums" | head -n 1) || { echo "This release has nothing for $arch Macs." >&2; exit 1; }
  sum=${line%% *}; name=${line##*[ *]}

  echo "Downloading $name"
  curl -fL --progress-bar "$from/$name" -o "$work/app.zip"
  [ "$(shasum -a 256 "$work/app.zip" | cut -d ' ' -f 1)" = "$sum" ] || { echo 'The download is damaged. Please try again.' >&2; exit 1; }
  ditto -x -k "$work/app.zip" "$work/new"
  codesign --verify --deep --strict "$work/new/LumaDock.app"

  target=/Applications
  if [ ! -w "$target" ]; then target="$HOME/Applications"; mkdir -p "$target"; fi
  if pkill -x LumaDock; then
    for _ in 1 2 3 4 5 6 7 8 9 10; do pgrep -x LumaDock >/dev/null || break; sleep 1; done
  fi
  if [ -e "$target/LumaDock.app" ]; then mv "$target/LumaDock.app" "$work/old.app"; fi
  if ! mv "$work/new/LumaDock.app" "$target/LumaDock.app"; then
    if [ -e "$work/old.app" ]; then rm -rf "$target/LumaDock.app"; mv "$work/old.app" "$target/LumaDock.app"; fi
    echo "LumaDock could not be put into $target." >&2; exit 1
  fi
  open "$target/LumaDock.app"
  echo "Done: $target/LumaDock.app"
}

# In a function, so that a download that breaks off in the middle runs nothing
main "$@"
