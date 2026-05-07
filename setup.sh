#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CHROME_APP="${CHROME_APP:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
CHROME_PORT="${CHROME_PORT:-9222}"
SOURCE_PROFILE="${CHROME_SOURCE_PROFILE:-Default}"
CHROME_SOURCE_DIR="${CHROME_SOURCE_DIR:-$HOME/Library/Application Support/Google/Chrome}"
CHROME_USER_DATA_DIR="${CHROME_USER_DATA_DIR:-/tmp/chrome-debug-data}"
PID_FILE="${CHROME_PID_FILE:-/tmp/netease-music-automation-chrome.pid}"
PLAYLIST_URL="${PLAYLIST_URL:-https://music.163.com/#/my/m/music/playlist?id=17951543594}"

if [[ ! -x "$CHROME_APP" ]]; then
  echo "Chrome executable not found: $CHROME_APP" >&2
  exit 1
fi

if [[ ! -d "$CHROME_SOURCE_DIR/$SOURCE_PROFILE" ]]; then
  echo "Chrome profile not found: $CHROME_SOURCE_DIR/$SOURCE_PROFILE" >&2
  echo "Set CHROME_SOURCE_PROFILE to Default, Profile 1, etc." >&2
  exit 1
fi

"$ROOT_DIR/cleanup.sh" >/dev/null 2>&1 || true

mkdir -p "$CHROME_USER_DATA_DIR"

rsync -a --delete \
  --exclude='Singleton*' \
  --exclude='Crashpad' \
  --exclude='BrowserMetrics*' \
  --exclude='Safe Browsing*' \
  --exclude='ShaderCache' \
  --exclude='GrShaderCache' \
  --exclude='GraphiteDawnCache' \
  --exclude='GPUCache' \
  --exclude='*/Cache' \
  --exclude='*/Code Cache' \
  "$CHROME_SOURCE_DIR/$SOURCE_PROFILE" \
  "$CHROME_USER_DATA_DIR/"

if [[ -f "$CHROME_SOURCE_DIR/Local State" ]]; then
  cp "$CHROME_SOURCE_DIR/Local State" "$CHROME_USER_DATA_DIR/Local State"
fi

open -na "Google Chrome" --args \
  --remote-debugging-address=127.0.0.1 \
  --remote-debugging-port="$CHROME_PORT" \
  --user-data-dir="$CHROME_USER_DATA_DIR" \
  --profile-directory="$SOURCE_PROFILE" \
  --no-first-run \
  --no-default-browser-check \
  "$PLAYLIST_URL" \
  >/tmp/netease-music-automation-chrome.log 2>&1

for _ in {1..60}; do
  if curl -fsS "http://127.0.0.1:$CHROME_PORT/json/version" >/dev/null 2>&1; then
    if command -v lsof >/dev/null 2>&1; then
      lsof -ti "tcp:$CHROME_PORT" | head -n 1 > "$PID_FILE" || true
    fi
    echo "Chrome is ready on http://127.0.0.1:$CHROME_PORT"
    echo "Profile: $CHROME_USER_DATA_DIR/$SOURCE_PROFILE"
    echo "Playlist: $PLAYLIST_URL"
    exit 0
  fi
  sleep 0.5
done

echo "Chrome did not expose CDP on port $CHROME_PORT. See /tmp/netease-music-automation-chrome.log" >&2
exit 1
