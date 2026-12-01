#!/usr/bin/env bash
# Regenerates every raster app icon from the SVG masters in branding/ (macOS only).
set -euo pipefail
cd "$(dirname "$0")/.."
r() { swift scripts/render-icons.swift "$1" "$2" "$3"; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT

for s in 16 32 128 256 512; do
	r branding/dev3-app-icon.svg "icon.iconset/icon_${s}x${s}.png" "$s"
	r branding/dev3-app-icon.svg "icon.iconset/icon_${s}x${s}@2x.png" "$((s * 2))"
done

r branding/dev3-mark.svg docs/icon.png 1024
r branding/dev3-mark.svg docs/icon-192.png 192
r branding/dev3-mark.svg src/mainview/public/favicon.png 256
r branding/dev3-mark.svg src/mainview/public/favicon-32.png 32
r branding/dev3-mark.svg src/mainview/public/favicon-16.png 16
r branding/dev3-mark.svg src/assets/artifact-template/dev3-icon.png 128

# iOS rounds the touch icon itself, so it gets an opaque square tile.
sed 's/rx="23"/rx="0"/' branding/dev3-mark.svg > "$tmp/square.svg"
r "$tmp/square.svg" src/mainview/public/apple-touch-icon.png 180
