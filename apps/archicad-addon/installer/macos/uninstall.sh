#!/bin/bash
set -euo pipefail

main() {
    local here root path index panel entry person
    here="$(cd "$(dirname "$0")" && pwd)"
    root="${here%/Library/Application Support/WorkspacePanel}"
    . "$here/settings.sh"
    . "$here/archicad.sh"
    . "$here/install_record.sh"
    if [ ! -w "$state" ]; then
        echo "Start this with sudo." >&2
        exit 1
    fi
    find_archicads
    if [ "${#folders[@]}" -gt 0 ] && is_any_archicad_running; then
        echo "Archicad is running. Close it, then start this again." >&2
        exit 1
    fi
    workspace_at_start="$(report_workspace)"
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
                grep -Fxqs "$path" "$replaced"/*/path || rmdir "$(dirname "$path")" 2> /dev/null || true
            else
                echo "Changed since it was installed, so it stays: $path"
            fi
        done < "$tapir_record"
    fi
    for entry in "$replaced"/*/; do
        path="$(cat "$entry/path" 2> /dev/null || true)"
        if [ -n "$path" ] && [ ! -e "$path" ] && [ -d "$(dirname "$(dirname "$path")")" ]; then
            echo "Putting back the Tapir that was here before: $path"
            mkdir -p "$(dirname "$path")"
            ditto "$entry/bundle" "$path"
        fi
    done
    if person="$(person_at_the_screen)"; then
        as_person "$person" "$state/cad-connector/cad-connector" disconnect --workspace "$workspace_at_start" ||
            echo "The connection of $person could not be ended here; it ends when the office ends it"
        as_person "$person" osascript -l JavaScript "$state/set_tapir_online_checks.js" restore ||
            echo "Tapir's onlineChecks could not be set back for $person"
        as_person "$person" bash -c 'cd "$HOME/Library/Application Support/$1" 2> /dev/null || exit 0
            rm -rf Connector && cd .. && { rmdir "$1" 2> /dev/null || true; }' remove "$product_name" ||
            echo "What the connector kept for $person could not be removed"
    fi
    if [ -z "$root" ]; then
        launchctl bootout "system/$updater_label" 2> /dev/null || true
    fi
    rm -f "$root/Library/LaunchDaemons/$updater_label.plist"
    rm -rf "$state"
    if [ -z "$root" ]; then
        pkgutil --forget "$package_id"
    fi
}

main "$@"
exit
