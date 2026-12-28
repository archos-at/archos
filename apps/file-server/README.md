# File server

One program that lets the workspace and its agent look things up in chosen folders of an office's own file server: list, glob, grep, read, send and, where allowed, save. It keeps its own connection to the workspace, so the office opens no port. The files stay where they are. What the two say to each other is in `contracts/file-server.json`.

## Install

The workspace shows the code and the line under Organization, File server. The line loads the script, checks it and runs it.

| System | How | Runs as | Program | Settings, log, list of texts |
| --- | --- | --- | --- | --- |
| Windows Server 2016 and later | double-click the program, or `install.ps1` as administrator | scheduled task, starts with the computer | `%ProgramFiles%\PRODUCT\File Server` | `%ProgramFiles%\PRODUCT\File Server\data` |
| Linux with systemd | `sudo sh install.sh` | the user `file-server`, everything read-only but folders with saving | `/opt/file-server` | `/var/lib/file-server` |
| macOS | `sudo sh install.sh` | launchd, starts with the computer | `/usr/local/lib/file-server` | `/Library/Application Support/PRODUCT/File Server` |
| Linux or macOS without administrator rights | `sh install.sh` | whoever installs it | `~/.local/lib/file-server` | `~/.local/share/file-server`, `~/Library/Application Support/PRODUCT/File Server` |
| NAS, or any server with containers | `build/container/compose.yaml` | the user named there | the image | `./data` |

`PRODUCT` is the product's name from `src/config/identity.json`.

Without questions, for a fleet or a script:

```bash
sudo sh install.sh --code CODE --folder Projekte=/srv/projekte --folder Protokolle=/srv/protokolle --saves Protokolle
.\install.ps1 -Code CODE -Folder 'Projekte=D:\Projekte'
```

Running the installer again renews the program and keeps the connection. `file-server help` lists everything else.

**Folders that stay with the office.** The setup page asks for the names of folders nobody outside may see, such as `99_Intern`; without a screen it is `file-server folders hide 99_Intern` (and `unhide`), or `--hide 99_Intern` with `connect`. A folder of that name, at any depth of any shared folder and in any spelling, is not listed, searched, read, sent or saved into. The running program takes a change over within seconds; `file-server status` shows the names.

**Folders on another machine (Windows).** The service signs in as LocalSystem, which other machines know only as this computer's account. Either give the computer account (`OFFICE\SERVER$`) read access to the share, or name an account that has it: `-Account OFFICE\files` asks for the password; `file-server install --account` takes it from `FILE_SERVER_PASSWORD`. The account gets the right to run without anybody signed in and needs no others.

**macOS.** Folders on a second disk or a network volume need Full Disk Access for the program: System Settings, Privacy & Security.

**NAS.** Load the image with `docker load -i file-server-container-x64-VERSION.tar.gz`, change the user, code and folders in the compose file, create `data` for that user, then `docker compose up -d`. Every folder mounted under `/folders` is shared by that name. To renew it, load the new image and run the last line again: a container never updates itself.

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

`.github/workflows/file-server.yml` builds, installs and tries it on Windows, Linux and macOS, and signs every release. What it needs, in the environment `file-server-release`:

| Name | What | Without it |
| --- | --- | --- |
| secret `FILE_SERVER_RELEASE_SIGNING_KEY` | ECDSA P-256 private key (PEM) of `file-server-release-1`; its public half goes into `keys` of the contract and into `apps/workspace/bff/file-server/release-keys.ts` | signed with a throwaway key, which no computer takes |
| secrets `WINDOWS_SIGNING_PFX_BASE64`, `WINDOWS_SIGNING_PFX_PASSWORD` | the certificate for the Windows program | Windows warns before the setup |
| variable `FILE_SERVER_RELEASE_PUBLISH` = `true` (of the repository) | publishes to GitHub releases, newest as `file-server-develop` | kept as a build artifact |

The workspace reads the address of `release.json` from `FILE_SERVER_RELEASE_URL`.
