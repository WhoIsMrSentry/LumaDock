#!/bin/sh
# Puts a new, already checked LumaDock.app in the place of the old one as soon as LumaDock has quit (src/main/mac-updater.cjs).
#
#   darwin-swap.sh <pid of LumaDock> <new app> <installed app> <1: open it again> <file for the result>
#
# The result file: the version, then "ok" or what went wrong. LumaDock reads it at the next check.
trap '' HUP INT TERM
pid=$1; new=$2; app=$3; again=$4; result=$5
version=$(head -n 1 "$result")
say() { printf '%s\n%s\n' "$version" "$1" > "$result"; }

waited=0
while kill -0 "$pid" 2>/dev/null; do
  waited=$((waited + 1))
  if [ "$waited" -ge 300 ]; then say 'LumaDock did not quit'; exit 1; fi
  sleep 0.2
done

old="$(dirname "$new")/old.app"
rm -rf "$old"
if problem=$(mv "$app" "$old" 2>&1); then
  if problem=$(mv "$new" "$app" 2>&1); then
    say ok
    rm -rf "$old"
  else
    rm -rf "$app"
    mv "$old" "$app"
    say "$problem"
  fi
else
  # Nothing was moved, or not everything: what is missing comes back
  if [ -d "$old" ] && [ ! -d "$app" ]; then mv "$old" "$app"; fi
  say "$problem"
fi

if [ "$again" = 1 ]; then open "$app"; fi
exit 0
