#!/bin/sh
#   sudo sh install.sh --code CODE --workspace ADDRESS                asks for the folders
#   sudo sh install.sh --code CODE --folder NAME=/path                asks nothing (more: file-server connect --help)
# Without --code on a connected server it renews the program. Without administrator rights it is set up for the person who runs it.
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

  if [ "$#" -gt 0 ] || ! is_connected; then connect "$@" || stop "$nothing_installed"; fi
  "$program" install
}

is_connected() {
  "$program" status --json >/dev/null && return 0
  # 4: connected, the service only does not run. 5: the workspace cannot be reached now. Otherwise it has said what is wrong.
  case $? in 3) return 1 ;; 4 | 5) return 0 ;; *) stop "$nothing_installed" ;; esac
}

connect() {
  if (: </dev/tty) 2>/dev/null; then "$program" connect "$@" </dev/tty; else "$program" connect "$@"; fi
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
      no_systemd='Dieser Server hat kein systemd. Waehlen Sie beim Verbinden NAS: Dort steht der Text fuer einen Container.'
      downloading='Lade'
      no_download='Der Download ging nicht:'
      no_curl='Es braucht curl oder wget.'
      other_file='Die geladene Datei ist nicht die veroeffentlichte. Nichts wurde installiert.'
      does_not_start='Das Programm startet hier nicht. Erlaubt /tmp keine Programme, setzen Sie TMPDIR auf einen anderen Ordner.'
      nothing_installed='Nichts wurde installiert.'
      ;;
    *)
      unsupported='This system is not supported:'
      no_systemd='This server has no systemd. Choose NAS when you connect it: the text for a container is there.'
      downloading='Downloading'
      no_download='The download did not work:'
      no_curl='curl or wget is needed.'
      other_file='The downloaded file is not the one that was published. Nothing was installed.'
      does_not_start='The program does not start here. If /tmp allows no programs, set TMPDIR to another folder.'
      nothing_installed='Nothing was installed.'
      ;;
  esac
}

main "$@"
