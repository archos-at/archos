# Sourced by preinstall, postinstall and uninstall.sh, after `root` (empty for this Mac) is set. Runs with the bash 3.2 of macOS.
state="$root/Library/Application Support/WorkspacePanel"
tapir_record="$state/tapir-installed-here"
workspace_file="$state/workspace-address"
replaced="$state/replaced-tapir"
earlier_version="$state/earlier-version"
unpacked="$state/unpacked"
updater_label="$package_id.updater"

lowercase() {
    LC_ALL=C tr '[:upper:]' '[:lower:]'
}

# macOS may give the same letters decomposed.
composed() {
    iconv -f UTF-8-MAC -t UTF-8
}

is_add_ons_name() {
    case "$(printf '%s' "$1" | composed | lowercase)" in
        add-ons | extensões | 'doplnky archicadu' | archicad-laajennukset | extensions | kiegészítök | kiegészítők | 애드온 | dodatki | \
            'Расширения archicad' | 'extensiones archicad' | "add-on'lar") return 0 ;;
    esac
    return 1
}

version_in_name() {
    local name
    name="$(printf '%s' "$1" | lowercase)"
    if [[ "$name" =~ archicad\ *([0-9]+) ]]; then
        echo "${BASH_REMATCH[1]}"
    fi
}

holds_program() {
    [ -n "$(find "$1" -maxdepth 4 -type f -ipath '*.app/Contents/MacOS/archicad')" ]
}

add_ons_folder_in() {
    local name depth marker
    for name in "$1"/*/; do
        name="${name%/}"
        if [ -d "$name" ] && is_add_ons_name "$(basename "$name")"; then
            echo "$name"
            return
        fi
    done
    for depth in 2 3 4; do
        marker="$(find "$1" -mindepth "$depth" -maxdepth "$depth" -name XReadCfg.txt -not -path '*.app/*' | LC_ALL=C sort | sed -n 1p)"
        if [ -n "$marker" ]; then
            marker="${marker#"$1"/}"
            echo "$1/${marker%%/*}"
            return
        fi
    done
}

# Prints nothing when no address was given.
given_workspace() {
    local address
    if [ -f "$workspace_file" ]; then
        address="$(lowercase < "$workspace_file")"
        echo "${address%/}"
    fi
}

is_workspace_address() {
    [[ "$1" =~ ^https://[a-z0-9.:-]+$ ]]
}

# Fills the arrays versions, folders and add_ons, one entry for each installed Archicad.
find_archicads() {
    local folder version found
    versions=()
    folders=()
    add_ons=()
    archicads_found=()
    unsuitable_archicad=""
    for folder in "$root/Applications"/* "$root/Applications"/*/*; do
        case "$folder" in *.app | *.app/*) continue ;; esac
        version="$(version_in_name "$(basename "$folder")")"
        if [ ! -d "$folder" ] || [ -z "$version" ] || ! holds_program "$folder"; then
            continue
        fi
        archicads_found+=("$version")
        if [ "$version" -lt "$first_archicad" ] || [ "$version" -gt "$last_archicad" ]; then
            if [ "$version" -gt "${unsuitable_archicad:-0}" ]; then unsuitable_archicad="$version"; fi
            continue
        fi
        found="$(add_ons_folder_in "$folder")"
        if [ -z "$found" ]; then
            echo "No Add-Ons folder in $folder"
            continue
        fi
        echo "Found Archicad $version: $found"
        versions+=("$version")
        folders+=("$folder")
        add_ons+=("$found")
    done
}

is_any_archicad_running() {
    local programs folder
    programs="$(ps -axwwo comm= | grep -i '\.app/Contents/MacOS/archicad$' || true)"
    for folder in "${folders[@]}"; do
        if [[ "$programs" == *"$folder/"* ]]; then
            echo "In use: $folder"
            return 0
        fi
    done
    return 1
}

fingerprint() {
    (cd "$1" && find . -type f | LC_ALL=C sort | while IFS= read -r file; do shasum -a 256 "$file"; done) | shasum -a 256 | cut -d ' ' -f 1
}

is_own_tapir() {
    [ -d "$1" ] && [ -f "$tapir_record" ] && grep -Fxq "$(fingerprint "$1") $1" "$tapir_record"
}

# Arguments: the Add-Ons folder and the version. Prints the place of an older Tapir that this installer renewed.
renewed_tapir() {
    local entry path
    for entry in "$replaced"/*/; do
        path="$(cat "$entry/path" 2> /dev/null || true)"
        case "$path" in
            "$1"/* | "$root"/Users/*"/Tapir/AC$2/"*)
                if is_own_tapir "$path" || [ ! -e "$path" ]; then echo "$path"; fi
                ;;
        esac
    done | sed -n 1p
}

forget_tapir() {
    local kept
    if [ -f "$tapir_record" ]; then
        kept="$(while IFS= read -r line; do [ "${line#* }" = "$1" ] || printf '%s\n' "$line"; done < "$tapir_record")"
        printf '%s' "${kept:+$kept
}" > "$tapir_record"
    fi
}

remember_tapir() {
    forget_tapir "$1"
    echo "$(fingerprint "$1") $1" >> "$tapir_record"
}

# Arguments: the Add-Ons folder and the version. Prints a Tapir that this installer did not put there.
foreign_tapir() {
    local found
    while IFS= read -r found; do
        if [ -n "$found" ] && ! is_own_tapir "$found"; then
            echo "$found"
            return
        fi
    done <<< "$(find "$1" -name 'TapirAddOn*.bundle' -prune)"
    for found in "$root"/Users/*/"Library/Application Support/Tapir/AC$2/TapirAddOn_AC$2_Mac.bundle"; do
        if [ -d "$found" ]; then
            echo "$found"
            return
        fi
    done
}

is_suitable_tapir() {
    local version
    version="$(defaults read "$1/Contents/Info" CFBundleShortVersionString 2> /dev/null || true)"
    [[ "$version" =~ ^$tapir_major\.[0-9]+\.[0-9]+$ ]]
}

is_older_tapir() {
    local version
    version="$(defaults read "$1/Contents/Info" CFBundleShortVersionString 2> /dev/null || true)"
    ! is_suitable_tapir "$1" && ! [[ "$version" =~ ^([0-9]+)\.[0-9]+\.[0-9]+$ && "${BASH_REMATCH[1]}" -gt "$tapir_major" ]]
}

person_at_the_screen() {
    local person
    person="$(stat -f %Su /dev/console)"
    case "$person" in root | loginwindow | _*) return 1 ;; esac
    echo "$person"
}

as_person() {
    local person="$1"
    shift
    launchctl asuser "$(id -u "$person")" sudo -H -u "$person" "$@"
}

is_unattended() {
    [ -n "${COMMAND_LINE_INSTALL:-}" ] || ! person_at_the_screen > /dev/null
}

# Prints nothing before the first installation.
installed_package_version() {
    sed -n 's/^package_version=//p' "$state/settings.sh" 2> /dev/null || true
}

# The payload brings the new version's settings before anything else is in place: until all of it is,
# the version installed stays the one before, or none, so that an update that broke off is tried again.
note_earlier_version() {
    mkdir -p "$state"
    installed_package_version > "$earlier_version"
}

# Argument: the version installed, or nothing for none.
set_installed_version() {
    local line="unfinished_package_version=$package_version"
    if [ -n "$1" ]; then
        line="package_version=$1"
    fi
    sed "s/^\(unfinished_\)\{0,1\}package_version=.*/$line/" "$state/settings.sh" > "$state/settings.sh.new"
    chmod 644 "$state/settings.sh.new"
    mv -f "$state/settings.sh.new" "$state/settings.sh"
}

# Arguments: two versions of dotted numbers. Succeeds when the first is the later one; a missing part counts as 0.
is_later_version() {
    local index first second
    IFS=. read -r -a first <<< "$1"
    IFS=. read -r -a second <<< "$2"
    for ((index = 0; index < ${#first[@]} || index < ${#second[@]}; index++)); do
        if [ "${first[index]:-0}" -gt "${second[index]:-0}" ]; then return 0; fi
        if [ "${first[index]:-0}" -lt "${second[index]:-0}" ]; then return 1; fi
    done
    return 1
}

# Arguments: the person, the text in English and in German.
in_language_of() {
    case "$(as_person "$1" defaults read -g AppleLanguages | tr -d '[:space:]("')" in
        de*) echo "$3" ;;
        *) echo "$2" ;;
    esac
}

# Arguments: the text in English and in German. The installer itself shows no reason, so without a command line a dialog does.
tell_person() {
    local person
    echo "$1"
    if is_unattended; then
        return
    fi
    person="$(person_at_the_screen)"
    as_person "$person" osascript - "$(in_language_of "$person" "$1" "$2")" > /dev/null << 'SCRIPT' || true
on run argv
    display alert (item 1 of argv) giving up after 300
end run
SCRIPT
}

# Asks for Archicad to be closed and goes on by itself once it is. Fails when the person cancels or nobody closes it.
wait_until_closed() {
    local person dialog mark=workspace-panel-waits-for-archicad seconds=0
    if is_unattended; then
        return 1
    fi
    person="$(person_at_the_screen)"
    as_person "$person" osascript - \
        "$(in_language_of "$person" "Archicad is still open" "Archicad ist noch offen")" \
        "$(in_language_of "$person" "Take your time to save, then close Archicad. The installation continues by itself." \
            "Speichern Sie in Ruhe und schließen Sie Archicad. Danach geht die Installation von selbst weiter.")" \
        "$(in_language_of "$person" "Cancel" "Abbrechen")" "$mark" > /dev/null 2>&1 << 'SCRIPT' &
on run argv
    display alert (item 1 of argv) message (item 2 of argv) buttons {item 3 of argv}
end run
SCRIPT
    dialog=$!
    while is_any_archicad_running > /dev/null; do
        if ! kill -0 "$dialog" 2> /dev/null; then
            is_any_archicad_running || return 0
            return 1
        fi
        if [ "$seconds" -ge 540 ]; then
            pkill -f "$mark" || true
            return 1
        fi
        sleep 1
        seconds=$((seconds + 1))
    done
    pkill -f "$mark" || true
    wait "$dialog" 2> /dev/null || true
}
