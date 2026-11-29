#!/usr/bin/env bash
# ==============================================================================
#  ZOTH APPIMAGES - Universal AppImage & Standalone Tool Installer
# ==============================================================================
set -euo pipefail

APP_ID="${1:-}"
if [[ -z "$APP_ID" ]]; then
    echo "Usage: $0 <app_id>"
    echo "Example: $0 obsidian"
    exit 1
fi

# P0: the id is interpolated nowhere near a shell or a python source string —
# it travels as argv and must match this charset first. Anything else exits
# before sudo, python, curl, or the filesystem are ever touched.
if [[ ! "$APP_ID" =~ ^[A-Za-z0-9._-]+$ ]]; then
    echo "[!] Invalid app id '$APP_ID' (allowed: A–Z a–z 0–9 . _ -)." >&2
    exit 1
fi

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CATALOG="$HERE/catalog.json"

GREEN="\e[1;32m"
CYAN="\e[1;36m"
YELLOW="\e[1;33m"
RED="\e[1;31m"
RESET="\e[0m"

# Override points for tests (defaults are the live system paths).
TARGET_DIR="${APPIMAGES_TARGET_DIR:-/opt/appimages}"
LAUNCH_DIR="${APPIMAGES_LAUNCH_DIR:-/usr/share/applications}"
BIN_DIR="${APPIMAGES_BIN_DIR:-/usr/local/bin}"
PIXMAP_DIR="${APPIMAGES_PIXMAP_DIR:-/usr/share/pixmaps}"
THEME_ICON_DIR="${APPIMAGES_THEME_ICON_DIR:-/usr/share/icons/Zoth-Hermetic/scalable/apps}"

# argv-pinned extraction: the id never enters python source text.
APP_META=$(python3 - "$CATALOG" "$APP_ID" <<'PYEOF'
import json, sys
with open(sys.argv[1]) as f:
    cat = json.load(f)
app = cat.get('apps', {}).get(sys.argv[2])
if app:
    print("|".join(str(app.get(k, "")) for k in
          ("id", "name", "url", "filename", "runner", "icon", "comment", "desktop_name")))
else:
    print('NOT_FOUND')
PYEOF
)

if [[ "$APP_META" == "NOT_FOUND" ]]; then
    echo -e "${RED}[!] AppImage '$APP_ID' not found in catalog.${RESET}"
    exit 1
fi

IFS="|" read -r ID NAME URL FILENAME RUNNER ICON COMMENT DESKTOP_NAME <<< "$APP_META"

# Catalog-integrity allowlists: these fields become root-owned filesystem paths
# and .desktop/launcher contents, so they must be provably inert. A hostile or
# typo'd catalog entry fails closed here instead of writing outside its dirs.
valid_name() { [[ "$1" =~ ^[A-Za-z0-9._-]+$ ]] && [[ "$1" != *".."* ]] && [[ "$1" != *"/"* ]]; }
for field in ID FILENAME DESKTOP_NAME ICON; do
    val="${!field}"
    if ! valid_name "$val"; then
        echo -e "${RED}[!] Catalog field '$field' has unsafe value '$val' — refusing.${RESET}"
        exit 1
    fi
done
if [[ "$RUNNER" == *$'\n'* || "$NAME" == *$'\n'* || "$COMMENT" == *$'\n'* ]]; then
    echo -e "${RED}[!] Catalog entry '$ID' contains a newline in a .desktop field — refusing.${RESET}"
    exit 1
fi
if [[ "$RUNNER" == *'$('* || "$RUNNER" == *'`'* ]]; then
    echo -e "${RED}[!] Catalog entry '$ID' has a command substitution in runner — refusing.${RESET}"
    exit 1
fi

sudo mkdir -p "$TARGET_DIR"

echo -e "${CYAN}[+] Installing AppImage: $NAME ($ID)...${RESET}"

if [[ "$URL" == local:* ]]; then
    echo -e "${GREEN}[*] Using local component: $URL${RESET}"
elif [[ "$URL" == system:* ]]; then
    PKG="${URL#system:}"
    if [[ ! "$PKG" =~ ^[A-Za-z0-9._+-]+$ ]]; then
        echo -e "${RED}[!] Unsafe system package name '$PKG' — refusing.${RESET}"
        exit 1
    fi
    echo -e "${YELLOW}[*] Installing system package: $PKG...${RESET}"
    sudo apt-get update -y && sudo apt-get install -y "$PKG"
else
    if [[ ! "$URL" =~ ^https:// ]]; then
        echo -e "${RED}[!] Refusing non-HTTPS download URL for '$ID'.${RESET}"
        exit 1
    fi
    DEST="$TARGET_DIR/$FILENAME"
    if [[ -f "$DEST" ]]; then
        echo -e "${GREEN}[✓] $FILENAME is already cached at $DEST.${RESET}"
    else
        echo -e "${YELLOW}[*] Downloading from $URL...${RESET}"
        sudo curl -fsSL -L --retry 3 -C - "$URL" -o "$DEST.tmp"
        sudo mv "$DEST.tmp" "$DEST"
    fi

    # Handle archives (owner/perms are never taken from the archive).
    if [[ "$FILENAME" == *.tar.gz ]]; then
        sudo tar --no-same-owner --no-same-permissions -xzf "$DEST" -C "$TARGET_DIR/"
    elif [[ "$FILENAME" == *.zip ]]; then
        sudo unzip -q -o "$DEST" -d "$TARGET_DIR/"
    fi
    sudo chmod +x "$DEST" 2>/dev/null || true
    RUNNER_BIN="${RUNNER%% *}"
    [[ -f "$RUNNER_BIN" ]] && sudo chmod +x "$RUNNER_BIN" 2>/dev/null || true
fi

# Setup Desktop Launcher
LAUNCHER_PATH="$LAUNCH_DIR/$DESKTOP_NAME"
TARGET_USER="${SUDO_USER:-$(id -un)}"
[[ "$TARGET_USER" == "root" ]] && TARGET_USER="zoth"
TARGET_HOME=$(getent passwd "$TARGET_USER" | cut -d: -f6 2>/dev/null)
[[ -z "$TARGET_HOME" ]] && TARGET_HOME="/home/$TARGET_USER"
DESKTOP_DIR="${APPIMAGES_DESKTOP_DIR:-$TARGET_HOME/Desktop}"
SKEL_DESKTOP_DIR="${APPIMAGES_SKEL_DIR:-/etc/skel/Desktop}"
sudo mkdir -p "$DESKTOP_DIR" "$SKEL_DESKTOP_DIR"

# Install Icon if present
if [[ -f "$HERE/icons/$ICON" ]]; then
    sudo cp "$HERE/icons/$ICON" "$THEME_ICON_DIR/$ICON" 2>/dev/null || true
    sudo cp "$HERE/icons/$ICON" "$PIXMAP_DIR/$ICON" 2>/dev/null || true
fi

# Create .desktop file via a temp file (no field ever enters a shell string).
TMP_DESK="$(mktemp)"
cat > "$TMP_DESK" << EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=$NAME
Comment=$COMMENT
Exec=$RUNNER
Icon=$ICON
Terminal=false
Categories=Application;Development;Security;
StartupNotify=true
EOF
sudo install -m 644 "$TMP_DESK" "$LAUNCHER_PATH"
rm -f "$TMP_DESK"

sudo chmod +x "$LAUNCHER_PATH"
sudo cp -f "$LAUNCHER_PATH" "$DESKTOP_DIR/$DESKTOP_NAME"
sudo cp -f "$LAUNCHER_PATH" "$SKEL_DESKTOP_DIR/$DESKTOP_NAME"
sudo chmod +x "$DESKTOP_DIR/$DESKTOP_NAME" "$SKEL_DESKTOP_DIR/$DESKTOP_NAME"
sudo chown -R "$TARGET_USER:$TARGET_USER" "$DESKTOP_DIR" 2>/dev/null || true

# Add launcher to BIN_DIR (validated id, catalog runner, no shell interpolation).
TMP_BIN="$(mktemp)"
printf '#!/usr/bin/env bash\nexec %s "$@"\n' "$RUNNER" > "$TMP_BIN"
sudo install -m 755 "$TMP_BIN" "$BIN_DIR/$ID"
rm -f "$TMP_BIN"

echo -e "${GREEN}[✓] Successfully installed $NAME!${RESET}"
echo -e "${CYAN}    Desktop shortcut created at ~/Desktop/$DESKTOP_NAME${RESET}"
echo -e "${CYAN}    CLI command available: $ID${RESET}"
