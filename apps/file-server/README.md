# File server

One program that lets the workspace and its agent look things up in chosen folders of an office's own file server: list, glob, grep, read, send and, where allowed, save. It keeps its own connection to the workspace, so the office opens no port. The files stay where they are. What the two say to each other is in `contracts/file-server.json`.

## Install

The workspace shows the line for each system under Organization, Office server, with the code in it. It names the office, then asks which folders to share.

```bash
sudo sh install.sh --code CODE --workspace ADDRESS
.\install.ps1 -Code CODE -Workspace ADDRESS
```

With the folders in the line it asks nothing: `--folder Projekte=/srv/projekte --hide 99_Intern --saves Protokolle`, in PowerShell `-Folder 'Projekte=D:\Projekte' -Hide 99_Intern`. Without a code it renews an installed program and keeps its connection.

| System | Runs as | Settings, log, list of texts |
| --- | --- | --- |
| Windows Server 2016 and later | scheduled task, starts with the computer | `%ProgramFiles%\PRODUCT\File Server\data` |
| Linux with systemd | the user `file-server`, everything read-only but folders with saving | `/var/lib/file-server` |
| macOS with `sudo`, or the app after its administrator question | launchd as root, starts with the computer | `/Library/Application Support/PRODUCT/File Server` |
| Linux without `sudo`, macOS without an administrator | whoever installs it, on a Mac only while they are signed in | `~/.local/share/file-server`, `~/Library/Application Support/PRODUCT/File Server` |

`PRODUCT` is the product's name from `src/config/identity.json`.

**NAS.** Paste the text the workspace shows (`build/container/compose.yaml`), set the user and the folders (Synology: `/volume1/…`, QNAP: `/share/…`), start it. The user itself needs the right to read; a right it has through a group counts only when `group_add` names that group. With a path that does not exist nothing starts. Every folder mounted under `/folders` is shared by that name, `FILE_SERVER_HIDE` takes names with commas between them. A container never updates itself: pull the new image. To connect it again, put in a new code.

**Folders on another machine (Windows).** The service signs in as LocalSystem, which other machines know only as this computer's account. Either give `OFFICE\SERVER$` read access to the share, or name an account that has it: `-Account OFFICE\files` asks for the password; `file-server install --account` takes it from `FILE_SERVER_PASSWORD`. A drive letter belongs to whoever is signed in, so it is kept as the address of its share.

**macOS.** One app for Intel and Apple silicon. When the administrator question is refused, it runs for the person; `sudo ~/.local/lib/file-server/file-server install` then has it serve the computer, with the connection and the folders it has. Folders on a second disk or a network volume need Full Disk Access (System Settings, Privacy & Security) for `/usr/local/lib/file-server/file-server`.

## Use

```bash
file-server folders hide 99_Intern    # never shown, at any depth, in any spelling; says where it was found
file-server folders add Archiv=/srv/archiv
file-server log -f                    # what was looked at and what left the office
file-server status                    # exit code 0 connected, 3 not connected, 4 not running, 5 workspace away, 6 no rights
```

Changes take effect within seconds. The service is started anew only when the folders it may write to change on Linux. The log of what was looked at stays on the server, in five files of 5 MB at most. `FILE_SERVER_DATA` names another data folder; a command that has one never touches a service installed with a different one.

## Update

The workspace offers a version; the program takes it only if it is later, the release is signed by a key pinned in `contracts/file-server-release.json` and the file has the hash the release names. The installed program supervises: it starts the new version beside the old one and goes back if that one does not reach the workspace within ten minutes or ends three times. A version that failed is left alone for a week. How it stands with the offered version goes to the workspace with every sync, and the server's card shows it. The signature and the hash are checked again at every start, by the installed program with the keys it was built with: after a key is rotated, an office that is to follow runs the installer once.

## Remove

"Remove program" on the page `file-server setup` opens, `file-server uninstall`, or "Apps" on Windows. It ends the connection and takes away the program, its settings and the list of texts. The office's files are never touched.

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

`.github/workflows/file-server.yml` builds, installs and tries it on Windows, Linux and macOS, and signs every release. While the repository is public, a pull request runs what Linux can, plus the tests on one Windows and one Mac machine (Windows installs it too), and everything runs once a night on develop if the program changed since the last run that passed. Private, Mac, Windows, and on Linux the installation and the container (they need root and Docker, so GitHub's machines) run only when the workflow is started by hand on develop ([`ci/native_builds.py`](../../ci/native_builds.py), [the table](../archicad-addon/README.md#build-and-test)); a pull request still tests the program and opens its setup window on our runners. Only a run of everything on develop publishes. The container image goes to `ghcr.io` beside it; `release.json` names it as `image`.

The first release takes one command, by somebody who administers the repository and is signed in to `gh`:

```bash
task file-server:release-key -- --backup ~/file-server-release-key.pem
```

It makes the key, hands it to GitHub, switches publishing on and pins the public half in the contract and in `apps/workspace/bff/file-server/release-keys.ts`. Move the backup to a password safe, then merge the two changed files: a run started by hand on develop (or, while the repository is public, the next nightly one) builds, signs and publishes. What the workflow reads, in the environment `file-server-release`:

| Name | What | Without it |
| --- | --- | --- |
| secret `FILE_SERVER_RELEASE_SIGNING_KEY` | ECDSA P-256 private key (PEM) of `file-server-release-1`; its public half goes into `keys` of the contract and into `apps/workspace/bff/file-server/release-keys.ts` | signed with a throwaway key, which no computer takes |
| variables `WINDOWS_SIGNING_ACCOUNT`, `WINDOWS_SIGNING_PROFILE`, `WINDOWS_SIGNING_ENDPOINT` | the Azure Artifact Signing account, its public-trust certificate profile and the address of its region, such as `https://weu.codesigning.azure.net/` | Windows warns before the setup |
| variables `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | the Entra application that may sign: role Artifact Signing Certificate Profile Signer, federated credential for this repository and the environment `file-server-release`. There is no password to keep | as above |
| secrets `MACOS_SIGNING_P12_BASE64`, `MACOS_SIGNING_P12_PASSWORD` | the Developer ID Application certificate with its key | a Mac opens the app only after it is allowed in the system settings |
| secrets `MACOS_NOTARY_KEY_BASE64`, `MACOS_NOTARY_KEY_ID`, `MACOS_NOTARY_ISSUER_ID` | the App Store Connect key that has the programs notarized | nothing is signed for the Mac |
| variable `FILE_SERVER_RELEASE_PUBLISH` = `true` (of the repository) | publishes to the releases of `archos-at/downloads` with the secret `DOWNLOADS_TOKEN` of the environment `file-server-release`, newest as `file-server-develop` | kept as a build artifact |

GitHub keeps the first container image private: make the package public once, or the publishing job stops before it releases a program.

The workspace reads the address of `release.json` from `FILE_SERVER_RELEASE_URL`.
