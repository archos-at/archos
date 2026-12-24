# archicad-addon

A small Archicad add-on for Windows and macOS, for Archicad 25 to 30. It shows the
workspace in a dockable palette, starts and supervises the connector
([`apps/cad-connector`](../cad-connector)), and carries the messages of
[`contracts/cad-addon-pipe.json`](../../contracts/cad-addon-pipe.json) between
the two. It adds no Archicad JSON commands, opens no port and holds no
credential. Reading and changing the model is the job of the official
[Tapir add-on](https://github.com/ENZYME-APD/tapir-archicad-automation), which
the installer puts beside it unmodified.

| Folder | What is in it |
|---|---|
| `core/` | Protocol, address check, restart policy, dialogs and pages: C++14 without the DevKit, tested on Linux |
| `platform/` | `platform.hpp` is all the rest needs from the operating system; `windows/` and `macos/` implement it, `posix/` is the part of macOS that is also tested on Linux |
| `palette/` | The only code that uses the Archicad API |
| `installer/` | `windows/` is the Windows installer, one C#/WPF program on the .NET Framework every Windows 10 and 11 has; `macos/` holds the scripts and pages of the macOS package |
| `addon.json` | Release, default workspace address, and the pinned RapidJSON, DevKits and Tapir release. A build's version is the release and its `--build` number, the CI run's or 0 for one of your own, so a later build counts as newer to both installers and to the workspace; the add-on itself carries the release |

## Build and test

```bash
cmake -S . -B build && cmake --build build && ctest --test-dir build   # the core, anywhere
```

The add-on itself needs MSVC or Xcode and one DevKit per Archicad version, so
[`archicad-addon.yml`](../../.github/workflows/archicad-addon.yml) builds it,
the connector and the installers, and installs the results silently beside a
stand-in Archicad. No job opens a real Archicad. On macOS the add-on for 25 is
for Intel only, as its DevKit is; the others hold both processors. The core is C++14 because the DevKits of 25 and 26 are.

## Identity and signing

| Setting in the repository | Without it |
|---|---|
| Variables `GRAPHISOFT_DEVELOPER_ID`, `GRAPHISOFT_ADDON_ID`: registered with Graphisoft | The add-on carries the development id 1/1, says so in its description and in the name of the installer's folder, and loads only in Archicad's demo mode. The installer says so and opens Archicad in that mode. Not for release |
| Secrets `WINDOWS_SIGNING_PFX_BASE64`, `WINDOWS_SIGNING_PFX_PASSWORD` | Nothing is signed, and the installer lies in a folder named `unsigned`. Keep that folder in the download's address: the workspace reads from it that Windows will warn, and stops saying so once the address has no such folder. A certificate kept in a cloud service needs another `tools/sign.ps1` |
| Secrets `MACOS_SIGNING_P12_BASE64` (a Developer ID Application and a Developer ID Installer certificate), `MACOS_SIGNING_P12_PASSWORD`, and the App Store Connect key `MACOS_NOTARY_KEY_BASE64`, `MACOS_NOTARY_KEY_ID`, `MACOS_NOTARY_ISSUER_ID` | The macOS package is neither signed nor notarized and lies in a folder named `unsigned`, as on Windows. macOS then opens it only after it is allowed in the system settings |

The workspace offers a file by its address, in `CAD_INSTALLER_WINDOWS_URL` and `CAD_INSTALLER_MACOS_URL`, and reads
the version on offer from the file's name, so keep the name the build gives it. Add the file's checksum to it as
`#sha256=…` (`sha256sum <file>`), and the text for an office's IT shows it with the command to compare.

## Updates that arrive by themselves

Every build signs a `release.json` (`tools/release.py`, the formats in `contracts/cad-release.json`) and uploads it
with the installers and connector archives as the artifact `release`; a push to develop signs it with the
`cad-release` environment's `CAD_RELEASE_SIGNING_KEY`, any other build with a key of its own that no workspace
trusts. With the repository variable `CAD_RELEASE_PUBLISH` set to `true`, a develop build also publishes it as the
GitHub prerelease `cad-<version>` and as the rolling `cad-develop`. A workspace whose `CAD_RELEASE_URL` names
`https://github.com/<repository>/releases/download/cad-develop/release.json` offers that release in place of the
`CAD_INSTALLER_*` addresses, and a connector that may update itself takes it, as `contracts/cad-addon-pipe.json`
says under `versions`.

## Installing silently on Windows

The Windows installer builds on Linux too, with the .NET SDK 8:
`python tools/build_installer.py --help`. With `--pictures` it also builds a
program that draws every screen of the window, in both languages and looks.

```
<installer>.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /WORKSPACE=https://office.example.com /LOG=setup.log
```

`/WORKSPACE` is an https address without a path. Left out, an update keeps the
address it finds and a first installation uses the default in `addon.json`.

| Exit code | Meaning |
|---|---|
| 0 | Installed |
| 4 | Failed and taken back. The log says why |
| 5 | No administrator rights |
| 6 | A file stayed in use, for example by antivirus. Taken back |
| 7 | Nothing was changed: Archicad is running, another setup is running, no Archicad 25 to 30 was found, or `/WORKSPACE` is not valid. The log says which |
| 9 | The disk is full. Nothing was changed |
| 20 | Installed, but a Tapir that is not version 3 was already there. It was left alone and must be updated before the connection works |

The window speaks the language of the newest Archicad it finds, German for the
`germanEditions` in `addon.json` as the palette does, and that of Windows when
none is known. `remove.exe` in the installation folder takes the same switches, and ends with 1
while Archicad runs. An interrupted run is repaired by the next one.

A Tapir of version 3 that is already installed, for everyone or for one person,
is never replaced or removed. An older one is renewed by the installer's window,
and silently only with `/RENEWTAPIR`; the removal puts it back. Where the installer adds Tapir, it also sets Tapir's
`onlineChecks` to `onRequest`, so that Tapir does not update itself, and the
removal sets it back. That
setting belongs to a person (`Documents\Tapir\config.json`): the installer sets
it for whoever started it. For everyone else, run `set_tapir_online_checks.ps1`
from the installation folder at sign-in.

## Installing silently on macOS

```bash
support="/Library/Application Support/WorkspacePanel"
sudo mkdir -p "$support"
echo https://office.example.com | sudo tee "$support/workspace-address"
sudo installer -pkg <installer>.pkg -target /
sudo "$support/uninstall.sh"   # removes it again
```

The file `workspace-address` takes the place of `/WORKSPACE` and follows the
same rules. `installer` ends with 0 or 1 only: `/var/log/install.log` gives the
reason, and also names a Tapir that is not version 3. Tapir is treated as on
Windows, where `sudo touch "$support/renew-tapir"` stands for `/RENEWTAPIR`; its settings are in `~/Documents/Tapir/config.json`, and the script for
everyone else is run with
`osascript -l JavaScript "$support/set_tapir_online_checks.js"`.
