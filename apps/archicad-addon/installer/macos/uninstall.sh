#!/bin/bash
set -euo pipefail

main() {
    local here root path index panel
    here="$(cd "$(dirname "$0")" && pwd)"
    root="${here%/Library/Application Support/WorkspacePanel}"
    . "$here/settings.sh"
    . "$here/archicad.sh"
    if [ ! -w "$state" ]; then
        echo "Start this with sudo." >&2
        exit 1
    fi
    find_archicads
    if [ "${#folders[@]}" -gt 0 ] && is_any_archicad_running; then
        echo "Archicad is running. Close it, then start this again." >&2
        exit 1
    fi
    for ((index = 0; index < ${#folders[@]}; index++)); do
        panel="${add_ons[$index]}/WorkspacePanel"
        rm -rf "$panel/WorkspacePanel_AC${versions[$index]}.bundle" "$panel/cad-connector" "$panel/installation.json"
        rmdir "$panel" 2> /dev/null || true
    done
    if [ -f "$tapir_record" ]; then
        while IFS= read -r path; do
            path="${path#* }"
            if is_own_tapir "$path"; then
                echo "Removing the Tapir installed with this add-on: $path"
                rm -rf "$path"
                rmdir "$(dirname "$path")" 2> /dev/null || true
            else
                echo "Changed since it was installed, so it stays: $path"
            fi
        done < "$tapir_record"
    fi
    rm -rf "$state"
    if [ -z "$root" ]; then
        pkgutil --forget "$package_id"
    fi
}

main "$@"
exit
