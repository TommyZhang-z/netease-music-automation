#!/usr/bin/env bash
set -euo pipefail

CHROME_PORT="${CHROME_PORT:-9222}"
CHROME_USER_DATA_DIR="${CHROME_USER_DATA_DIR:-/tmp/chrome-debug-data}"
PID_FILE="${CHROME_PID_FILE:-/tmp/netease-music-automation-chrome.pid}"

if [[ -f "$PID_FILE" ]]; then
  PID="$(cat "$PID_FILE")"
  if [[ -n "$PID" ]] && kill -0 "$PID" >/dev/null 2>&1; then
    kill "$PID" >/dev/null 2>&1 || true

    for _ in {1..20}; do
      if ! kill -0 "$PID" >/dev/null 2>&1; then
        break
      fi
      sleep 0.2
    done

    if kill -0 "$PID" >/dev/null 2>&1; then
      kill -9 "$PID" >/dev/null 2>&1 || true
    fi
  fi
  rm -f "$PID_FILE"
fi

if command -v lsof >/dev/null 2>&1; then
  PIDS="$(lsof -ti "tcp:$CHROME_PORT" || true)"
  if [[ -n "$PIDS" ]]; then
    kill $PIDS >/dev/null 2>&1 || true
  fi
fi

rm -rf "$CHROME_USER_DATA_DIR"
rm -f /tmp/netease-music-automation-chrome.log

echo "Cleaned Chrome automation profile."
