# Sourced by preinstall, postinstall and uninstall.sh after archicad.sh: on exit, how the run ended goes into
# contracts/cad-install-outcome.json's record, for the connector to tell its office once, and into its `report`,
# which the installer sends itself as far as the office's IT allows. Codes, versions and a random id only.
record_path="$state/install-outcome.json"
managed_preferences="$root/Library/Managed Preferences"
report_route=/api/cad/installer/reports
failed_at=""
package_version="${package_version:-${unfinished_package_version:-}}"

# The id of this installation: kept from the record before, new once a removal took the record away.
kept_install() {
    local kept
    kept="$(sed -n 's/.*"install":"\([0-9a-f-]\{36\}\)".*/\1/p' "$record_path" 2> /dev/null || true)"
    if [ -n "$kept" ]; then
        echo "$kept"
    else
        uuidgen | tr '[:upper:]' '[:lower:]'
    fi
}
install_id="$(kept_install)"
workspace_at_start="$(given_workspace)"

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

# Arguments: the action, the outcome, whether nobody was asked and when it ended.
write_install_record() {
    local installed_now
    installed_now="$(installed_package_version)"
    if [ -n "$installed_now" ]; then
        installed_now="\"$installed_now\""
    else
        installed_now=null
    fi
    mkdir -p "$state" &&
        printf '{"schema":1,"version":"%s","action":"%s","outcome":"%s","installed":%s,"quiet":%s,"at":"%s","install":"%s"}\n' \
            "$package_version" "$1" "$2" "$installed_now" "$3" "$4" "$install_id" > "$record_path.new" &&
        chmod 644 "$record_path.new" && mv -f "$record_path.new" "$record_path"
}

# contracts/cad-machine-policy.json: the machine's managed preferences before the person's; the first valid value decides.
it_telemetry() {
    local place said person
    person="$(person_at_the_screen || true)"
    for place in "$managed_preferences/$package_id" ${person:+"$managed_preferences/$person/$package_id"}; do
        said="$(defaults read "$place" Telemetry 2> /dev/null || true)"
        case "$said" in on | errors | off)
            echo "$said"
            return
            ;;
        esac
    done
    echo on
}

# The address the run was given, else the one a panel already uses, else the one the package was built with.
report_workspace() {
    local address add_on
    address="$(given_workspace)"
    address="${address:-$workspace_at_start}"
    if is_workspace_address "$address"; then
        echo "$address"
        return
    fi
    for add_on in ${add_ons[@]+"${add_ons[@]}"}; do
        address="$(sed -n 's/.*"workspaceUrl": *"\([^"]*\)".*/\1/p' "$add_on/WorkspacePanel/installation.json" 2> /dev/null || true)"
        if is_workspace_address "$address"; then
            echo "$address"
            return
        fi
    done
    echo "$default_workspace"
}

# Arguments: the action, the part that ran, the outcome, whether nobody was asked and when it ended.
send_install_report() {
    local telemetry reason=null found body workspace
    telemetry="$(it_telemetry)"
    if [ "$telemetry" = off ] || { [ "$telemetry" = errors ] && [ "$3" = done ]; }; then
        echo "Not reported, as the office's IT set telemetry $telemetry"
        return
    fi
    if [ "$3" = failed ] && [ -n "$failed_at" ]; then
        reason="\"$failed_at\""
    fi
    found="$(printf '%s\n' ${archicads_found[@]+"${archicads_found[@]}"} | sed '/^$/d' | sort -nu | paste -sd , -)"
    body="$(printf '{"schema":1,"install":"%s","version":"%s","system":"macos","action":"%s","part":"%s","outcome":"%s","reason":%s,"archicad":[%s],"quiet":%s,"at":"%s"}' \
        "$install_id" "$package_version" "$1" "$2" "$3" "$reason" "$found" "$4" "$5")"
    workspace="$(report_workspace)"
    echo "Reporting to $workspace"
    (curl --silent --max-time 2 --proto =https --output /dev/null --header 'Content-Type: application/json' \
        --data-binary "$body" "$workspace$report_route" < /dev/null > /dev/null 2>&1 &)
}

record_run() {
    local code=$? run action=install outcome="" quiet=false at
    set +e
    trap - ERR
    rm -rf "$unpacked"
    run="$(basename "$0")"
    if [ "$run" = uninstall.sh ]; then
        action=remove
    fi
    if [ "$code" -ne 0 ]; then
        outcome="$(stopped_because "$action")"
    elif [ "$run" = postinstall ] && [ -n "${unsuitable:-}" ]; then
        outcome=unsuitable_tapir
    elif [ "$run" = postinstall ] || [ "$run" = uninstall.sh ]; then
        outcome=done
    fi
    if [ -z "$outcome" ]; then
        exit "$code"
    fi
    if is_unattended; then
        quiet=true
    fi
    at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    if [ "$action" = install ] || [ "$outcome" != done ]; then
        write_install_record "$action" "$outcome" "$quiet" "$at"
    fi
    send_install_report "$action" "${run%.sh}" "$outcome" "$quiet" "$at"
    exit "$code"
} 2> /dev/null

note_failure() {
    failed_at="$(basename "${BASH_SOURCE[1]:-$0}"):${BASH_LINENO[0]}"
}

set -E
trap note_failure ERR
trap record_run EXIT
