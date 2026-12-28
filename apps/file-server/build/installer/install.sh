#!/bin/sh
# Downloads the file server program, checks it, connects this server and has the system start the program.
#
#   sudo sh install.sh                                              asks for the folders and the code
#   sudo sh install.sh --code CODE --folder NAME=/path/to/folder    asks nothing (more: file-server help)
#
# On a server that is connected already it renews the program and asks nothing.
# Without administrator rights it is set up for the person who runs it.
set -eu

export FILE_SERVER_INSTALLS_NEXT=yes
version='@VERSION@'
address='@ADDRESS@'

main() {
  words
  case "$(uname -s)" in
    Linux) system=linux ;;
    Darwin) system=macos ;;
    *) stop "$unsupported $(uname -s)" ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) arch=x64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) stop "$unsupported $(uname -m)" ;;
  esac
  case "$system-$arch" in
@PROGRAMS@
    *) stop "$unsupported $system-$arch" ;;
  esac
  if [ "$system" = linux ] && [ ! -d /run/systemd/system ]; then stop "$no_systemd"; fi

  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  trap 'exit 1' HUP INT TERM
  program="$work/file-server"

  echo "$downloading file-server $version ($system-$arch)"
  fetch "$address/$file" "$program"
  if [ "$(sha256 "$program")" != "$expected" ]; then stop "$other_file"; fi
  chmod 755 "$program"
  "$program" --version >/dev/null || stop "$does_not_start"

  if [ "$#" -gt 0 ]; then
    "$program" connect "$@"
  elif ! is_connected; then
    ask_and_connect
  fi
  "$program" install
}

is_connected() {
  "$program" status --json >/dev/null && return 0
  # 4: connected, the service only does not run. 5: the workspace cannot be reached now. Otherwise it has said what is wrong.
  case $? in 3) return 1 ;; 4 | 5) return 0 ;; *) stop "$nothing_installed" ;; esac
}

ask_and_connect() {
  if ! (: </dev/tty) 2>/dev/null; then stop "$nobody_to_ask"; fi
  if [ "$("$program" folders list --json)" = '[]' ]; then
    echo "$which_folders"
    while ask "$folder_or_done"; do
      if [ -z "$answer" ]; then
        if [ "$#" -gt 0 ]; then break; else continue; fi
      fi
      if [ -d "${answer#*=}" ] || [ -d "$answer" ]; then set -- "$@" --folder "$answer"; else echo "$no_such_folder"; fi
    done
  fi
  for try in 1 2 3; do
    ask "$which_code"
    if "$program" connect "$@" --code "$answer"; then return; fi
    if [ "$try" = 3 ]; then stop "$nothing_installed"; fi
  done
}

ask() {
  printf '%s ' "$1" >/dev/tty
  IFS= read -r answer </dev/tty
}

fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl -fL --retry 3 --progress-bar -o "$2" "$1" || stop "$no_download $1"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$2" "$1" || stop "$no_download $1"
  else
    stop "$no_curl"
  fi
}

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1
}

stop() {
  echo "$1" >&2
  exit 1
}

words() {
  case "${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}" in
    de*)
      unsupported='Dieses System wird nicht unterstuetzt:'
      no_systemd='Dieser Server hat kein systemd. Nehmen Sie das Container-Image.'
      downloading='Lade'
      no_download='Der Download ging nicht:'
      no_curl='Es braucht curl oder wget.'
      other_file='Die geladene Datei ist nicht die veroeffentlichte. Nichts wurde installiert.'
      does_not_start='Das Programm startet hier nicht. Erlaubt /tmp keine Programme, setzen Sie TMPDIR auf einen anderen Ordner.'
      nobody_to_ask='Hier kann niemand gefragt werden. Geben Sie --code CODE und --folder NAME=/pfad an.'
      which_folders='Welche Ordner sollen sichtbar sein? Zum Beispiel /srv/Projekte oder Projekte=/volume1/Projekte'
      folder_or_done='Ordner (leer: fertig):'
      no_such_folder='Diesen Ordner gibt es hier nicht.'
      which_code='Code:'
      nothing_installed='Nichts wurde installiert.'
      ;;
    *)
      unsupported='This system is not supported:'
      no_systemd='This server has no systemd. Use the container image.'
      downloading='Downloading'
      no_download='The download did not work:'
      no_curl='curl or wget is needed.'
      other_file='The downloaded file is not the one that was published. Nothing was installed.'
      does_not_start='The program does not start here. If /tmp allows no programs, set TMPDIR to another folder.'
      nobody_to_ask='There is nobody to ask here. Give --code CODE and --folder NAME=/path.'
      which_folders='Which folders are to be visible? For example /srv/Projects or Projects=/volume1/Projects'
      folder_or_done='Folder (empty: done):'
      no_such_folder='There is no such folder here.'
      which_code='Code:'
      nothing_installed='Nothing was installed.'
      ;;
  esac
}

main "$@"
