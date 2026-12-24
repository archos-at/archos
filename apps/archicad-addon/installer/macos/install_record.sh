# Sourced by preinstall, postinstall and uninstall.sh after archicad.sh: on exit, how the run ended goes into
# contracts/cad-install-outcome.json's record, for the connector to tell its office once. Codes and versions only.
record_path="$state/install-outcome.json"

# Why a run stopped, asked again in the order preinstall and uninstall.sh ask it.
stopped_because() {
    if [ "$1" = remove ] && [ ! -w "$state" ]; then
        echo no_rights
    elif [ "$1" = install ] && [ -n "${installed:-}" ] && ! is_unattended && is_later_version "$installed" "$package_version"; then
        echo newer_installed
    elif [ "$1" = install ] && [ -f "$workspace_file" ] && ! is_workspace_address "$(given_workspace)"; then
        echo bad_address
    elif declare -p folders > /dev/null 2>&1 && [ "${#folders[@]}" -eq 0 ]; then
        echo no_archicad
    elif is_any_archicad_running > /dev/null; then
        echo archicad_open
    else
        echo failed
    fi
}

# Arguments: the action and the outcome.
write_install_record() {
    local installed_now quiet=false
    installed_now="$(installed_package_version)"
    if is_unattended; then
        quiet=true
    fi
    if [ -n "$installed_now" ]; then
        installed_now="\"$installed_now\""
    else
        installed_now=null
    fi
    mkdir -p "$state" &&
        printf '{"schema":1,"version":"%s","action":"%s","outcome":"%s","installed":%s,"quiet":%s,"at":"%s"}\n' \
            "$package_version" "$1" "$2" "$installed_now" "$quiet" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$record_path.new" &&
        chmod 644 "$record_path.new" && mv -f "$record_path.new" "$record_path"
}

record_run() {
    local code=$? run action=install
    set +e
    run="$(basename "$0")"
    if [ "$run" = uninstall.sh ]; then
        action=remove
    fi
    if [ "$code" -ne 0 ]; then
        write_install_record "$action" "$(stopped_because "$action")"
    elif [ "$run" = postinstall ] && [ -n "${unsuitable:-}" ]; then
        write_install_record install unsuitable_tapir
    elif [ "$run" = postinstall ]; then
        write_install_record install done
    fi
    exit "$code"
} 2> /dev/null

trap record_run EXIT
