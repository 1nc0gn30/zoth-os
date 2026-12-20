#!/bin/sh
# Desktop entry for Zoth Studio. The ISO build stages server/ and dist/
# next to this script. Without them, fall back to the static launcher.
ROOT=/opt/zoth-studio
URL=http://127.0.0.1:3000/index.html

studio_up() {
    python3 - "$URL" <<'PY'
import sys
import urllib.request
try:
    urllib.request.urlopen(sys.argv[1], timeout=1)
except Exception:
    sys.exit(1)
PY
}

open_url() {
    url=$1
    if command -v google-chrome-stable >/dev/null 2>&1; then
        exec google-chrome-stable --no-sandbox --app="$url" --start-maximized --class=zoth-studio
    fi
    if command -v google-chrome >/dev/null 2>&1; then
        exec google-chrome --no-sandbox --app="$url" --start-maximized --class=zoth-studio
    fi
    if command -v chromium >/dev/null 2>&1; then
        exec chromium --no-sandbox --app="$url" --start-maximized --class=zoth-studio
    fi
    if command -v firefox-esr >/dev/null 2>&1; then
        exec firefox-esr --new-window "$url"
    fi
    if command -v firefox >/dev/null 2>&1; then
        exec firefox --new-window "$url"
    fi
    if command -v xdg-open >/dev/null 2>&1; then
        exec xdg-open "$url"
    fi
    echo "Zoth Studio is at $url" >&2
    exit 1
}

if [ -f "$ROOT/server/serve.mjs" ] && [ -f "$ROOT/dist/index.html" ] && command -v node >/dev/null 2>&1; then
    if ! studio_up; then
        mkdir -p /var/tmp
        nohup node "$ROOT/server/serve.mjs" --port 3000 >/var/tmp/zoth-studio-launch.log 2>&1 &
        i=0
        while [ "$i" -lt 40 ]; do
            if studio_up; then
                break
            fi
            i=$((i + 1))
            sleep 0.25
        done
    fi
    open_url "$URL"
fi

exec /usr/local/bin/zoth-studio "$@"
