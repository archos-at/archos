#!/bin/bash
# Arguments: the add-on bundles and the connector folders. SIGNING_IDENTITY names a Developer ID Application certificate.
set -euo pipefail
entitlements="$(cd "$(dirname "$0")/../installer/macos" && pwd)/connector.entitlements"

sign() {
    codesign --force --timestamp --options runtime --sign "$SIGNING_IDENTITY" "$@"
}

for item in "$@"; do
    case "$item" in
        *.bundle) sign "$item" ;;
        *)
            find "$item" -type f ! -path "$item/cad-connector" -print0 | while IFS= read -r -d '' file; do
                if [[ "$(file -b "$file")" == Mach-O* ]]; then
                    sign "$file"
                fi
            done
            find "$item" -type d -name '*.framework' -prune -print0 | while IFS= read -r -d '' framework; do
                sign "$framework"
            done
            sign --entitlements "$entitlements" "$item/cad-connector"
            codesign --verify --strict "$item/cad-connector"
            ;;
    esac
done
