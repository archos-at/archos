# File server

One program that lets the workspace and its agent look things up in chosen folders of an office's own file server: list, glob, grep, read, send and, where allowed, save. It keeps its own connection to the workspace, so the office opens no port. The files stay where they are. What the two say to each other is in `contracts/file-server.json`.

## Install

The workspace shows the line for each system under Organization, Office server, with the code in it. The line asks only which folders to share.

```bash
sudo sh install.sh --code CODE --workspace ADDRESS
.\install.ps1 -Code CODE -Workspace ADDRESS
```

With the folders in the line it asks nothing: `--folder Projekte=/srv/projekte --hide 99_Intern --saves Protokolle`, in PowerShell `-Folder 'Projekte=D:\Projekte' -Hide 99_Intern`. Without a code it renews an installed program and keeps its connection.

| System | Runs as | Settings, log, list of texts |
| --- | --- | --- |
| Windows Server 2016 and later | scheduled task, starts with the computer | `%ProgramFiles%\PRODUCT\File Server\data` |
| Linux with systemd | the user `file-server`, everything read-only but folders with saving | `/var/lib/file-server` |
| macOS | launchd, starts with the computer | `/Library/Application Support/PRODUCT/File Server` |
| Linux or macOS without `sudo` | whoever installs it | `~/.local/share/file-server`, `~/Library/Application Support/PRODUCT/File Server` |

`PRODUCT` is the product's name from `src/config/identity.json`.

**NAS.** Paste the text the workspace shows (`build/container/compose.yaml`), set the user and the folders, start it. Every folder mounted under `/folders` is shared by that name, `FILE_SERVER_HIDE` takes names with commas between them. A container never updates itself: pull the new image. To connect it again, put in a new code.

**Folders on another machine (Windows).** The service signs in as LocalSystem, which other machines know only as this computer's account. Either give `OFFICE\SERVER$` read access to the share, or name an account that has it: `-Account OFFICE\files` asks for the password; `file-server install --account` takes it from `FILE_SERVER_PASSWORD`.

**macOS.** Folders on a second disk or a network volume need Full Disk Access for the program: System Settings, Privacy & Security.

## Use

```bash
file-server folders hide 99_Intern    # never shown, at any depth, in any spelling; says where it was found
file-server folders add Archiv=/srv/archiv
file-server log -f                    # what was looked at and what left the office
file-server status                    # exit code 0 connected, 3 not connected, 4 not running, 5 workspace away, 6 no rights
```

Changes take effect within seconds. The service is started anew only when the folders it may write to change on Linux. The log of what was looked at stays on the server, in five files of 5 MB at most. `FILE_SERVER_DATA` names another data folder; a command that has one never touches a service installed with a different one.

## Update

The workspace offers a version; the program takes it only if it is later, the release is signed by a key pinned in `contracts/file-server-release.json` and the file has the hash the release names. The installed program supervises: it starts the new version beside the old one and goes back if that one does not reach the workspace within ten minutes or ends three times. A version that failed is left alone for a week. The signature and the hash are checked again at every start, by the installed program with the keys it was built with: after a key is rotated, an office that is to follow runs the installer once.

## Remove

`file-server uninstall`, or "Apps" on Windows. It ends the connection and takes away the program, its settings and the list of texts. The office's files are never touched.

## Work on it

```bash
task file-server:install
task file-server:test
task file-server:build -- --for all        # dist/: one program per system, from Linux
task file-server:e2e                       # installs it here for you, kills, updates and removes it
task file-server:image:test ENGINE=podman
```

Programs are Node.js 24 single executables; the archives they are made from are pinned by hash in `build/node-binaries.mjs`. A process this program starts carries `FILE_SERVER_HELPER`. Marked, it takes a known helper role or ends at once, so the program can never start more and more of itself; `tests/helpers.test.ts` holds the real executable to that.

## Release

`.github/workflows/file-server.yml` builds, installs and tries it on Windows, Linux and macOS, and signs every release. The container image goes to `ghcr.io` beside it; `release.json` names it as `image`. What it needs, in the environment `file-server-release`:

| Name | What | Without it |
| --- | --- | --- |
| secret `FILE_SERVER_RELEASE_SIGNING_KEY` | ECDSA P-256 private key (PEM) of `file-server-release-1`; its public half goes into `keys` of the contract and into `apps/workspace/bff/file-server/release-keys.ts` | signed with a throwaway key, which no computer takes |
| secrets `WINDOWS_SIGNING_PFX_BASE64`, `WINDOWS_SIGNING_PFX_PASSWORD` | the certificate for the Windows program | Windows warns before the setup |
| variable `FILE_SERVER_RELEASE_PUBLISH` = `true` (of the repository) | publishes to GitHub releases, newest as `file-server-develop` | kept as a build artifact |

The workspace reads the address of `release.json` from `FILE_SERVER_RELEASE_URL`.
