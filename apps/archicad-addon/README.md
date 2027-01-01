# archicad-addon

A small Archicad add-on for Windows and macOS, for Archicad 25 to 30. It shows the
workspace in a dockable palette, starts and supervises the connector
([`apps/cad-connector`](../cad-connector)), and carries the messages of
[`contracts/cad-addon-pipe.json`](../../contracts/cad-addon-pipe.json) between
the two. It adds no Archicad JSON commands, opens no port and holds no
credential. Reading and changing the model is the job of the official
[Tapir add-on](https://github.com/ENZYME-APD/tapir-archicad-automation), which
the installer puts beside it unmodified.

Its menu in Archicad starts the lists, the stamps and the check of the model: such an item opens the palette with a
task from the contract (`places.tasks`), and the workspace asks what the tile of the same name in the chat asks. The
menu also docks the palette left or right of the plan or lets it float, and reloads the chat.

A proxy's error page (502 and above) loads without an error the DevKit would report. So the same question that asks the
page whether it is alive also looks at the status it came with, and the palette then shows its own page, which goes on by
itself. "Reload chat" leaves a page that is none of the workspace and opens what was asked last.

Files are saved by Archicad's own browser: the DevKit's `onBeforeDownload` shows its save dialog unless an add-on says
otherwise, and this one does not. The browser has no second tab, so a file from another origin is fetched from the page
itself, and a page of the workspace meant for a second tab opens in the system browser.

On a Mac the palette refuses Bluetooth to every page. Archicad's `Info.plist` has no `NSBluetoothAlwaysUsageDescription`,
so macOS ends Archicad the moment a page asks, and the hosted sign-in page asks by itself
(`navigator.bluetooth.getAvailability`, part of its bot detection).

The browser inside Archicad (Chromium 118 in Archicad 30) can lose the process behind the page, and the DevKit does not
say so: the palette stays blank. So the palette asks the page every few seconds whether it is alive, and opens it anew
where it was after about 25 seconds of silence. Known cause: a click after the workspace was updated makes the page
load itself again, and Chromium 118 crashes when it reuses a stylesheet with a bare `@starting-style`. The workspace wraps
that rule in `@supports`, which Chromium 118 does not look into
([`guarded-starting-style.cjs`](../workspace/config/postcss/guarded-starting-style.cjs)).

| Folder | What is in it |
|---|---|
| `core/` | Protocol, address check, restart policy, dialogs and pages: C++14 without the DevKit, tested on Linux |
| `platform/` | `platform.hpp` is all the rest needs from the operating system; `windows/` and `macos/` implement it, `posix/` is the part of macOS that is also tested on Linux |
| `palette/` | The only code that uses the Archicad API |
| `installer/` | `windows/` is the Windows installer, one C#/WPF program on the .NET Framework every Windows 10 and 11 has; `macos/` holds the scripts and pages of the macOS package |
| `addon.json` | Release, default workspace address, and the pinned RapidJSON, DevKits and Tapir release, with the SHA-256 of the schema files Tapir publishes, which the connector's simulator holds itself to. A build's version is the release and its `--build` number, the CI run's or 0 for one of your own, so a later build counts as newer to both installers and to the workspace; the add-on itself carries the release |

## Build and test

```bash
cmake -S . -B build && cmake --build build && ctest --test-dir build   # the core, anywhere
```

The add-on itself needs MSVC or Xcode and one DevKit per Archicad version, so
[`archicad-addon.yml`](../../.github/workflows/archicad-addon.yml) builds it,
the connector and the installers, and installs the results silently beside a
stand-in Archicad. No job opens a real Archicad. On macOS the add-on for 25 is for Intel only, as its DevKit is; the
others hold both processors. The core is C++14 because the DevKits of 25 and 26 are.

Once the repository is private, Mac and Windows minutes are billed and Linux jobs run on our own runners (`CI_RUNNER`,
`RELEASE_RUNNER` for what publishes or holds a secret), so what runs depends on
`github.event.repository.private` ([`ci/native_builds.py`](../../ci/native_builds.py) decides, for this workflow and
[`file-server.yml`](../../.github/workflows/file-server.yml)):

| | Public | Private |
|---|---|---|
| Pull request | Linux, one Windows job, one Mac job (newest version) when the change can differ on a Mac | Linux only |
| Nightly on develop | Everything, when an input changed, and publishes | Nothing |
| Started by hand on develop | Everything, and publishes | Everything, and publishes: this is a release |
| Started by hand on a branch | Everything, never publishes | Linux only |

A private release is `gh workflow run archicad-addon.yml --ref develop`. If a job fails, use "Re-run failed jobs"
within three days: it keeps the Mac and Windows jobs that passed.

The file server's Linux installation and container need root or Docker, which only GitHub's machines give: private,
they run with a release only. The release runners take no branch or pull request: their job guard ends every run but
a push, schedule, hand or follow-up run of `develop`, `prod` or `release/*` (#3409).

On Linux a pull request tests the core with the macOS installer's scripts on a stand-in disk, freezes the connector
and runs it, compiles the Windows installer around stand-ins for the add-ons and runs the Windows updater's checks.
It does not compile the add-on for any Archicad version, run any PowerShell script or install anything.

## Our own Mac and Windows later

Register the machine on the private repository only and name its label in `runs-on` of the jobs it takes over. The
Team plan cannot limit a runner group to workflows, so give it the rule of the release runners' job guard
(`release-job-guard.sh`, #3409) as its job-started hook. It needs a fresh system for every job (the
installation tests install and remove for the whole computer) and administrator rights without a password; Windows
also Visual Studio 2022 with the 14.29 and 14.4 toolsets where `VCVARSALL` points, a Mac Xcode. A Mac mini is arm64:
the Intel jobs stay on GitHub's runners.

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

Every run of everything signs a `release.json` (`tools/release.py`, the formats in `contracts/cad-release.json`) and
uploads it with the installers and connector archives as the artifact `release`; a nightly run, or one started by
hand on develop, signs it with the `cad-release` environment's `CAD_RELEASE_SIGNING_KEY`, any other with a key of its
own that no workspace trusts. With the repository variable `CAD_RELEASE_PUBLISH` set to `true`, such a develop run
also publishes it in the public repository `archos-at/downloads`, with the `DOWNLOADS_TOKEN` of that environment, as the prerelease `cad-<version>` and as the rolling `cad-develop`. A workspace whose `CAD_RELEASE_URL` names
`https://github.com/archos-at/downloads/releases/download/cad-develop/release.json` offers that release in place of the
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

`/UPDATE` only updates: where nothing is installed it ends with 7 and installs
nothing, and it keeps the workspace address, so it does not take `/WORKSPACE`.
A deployment tool that should never install on a computer that lacks it passes
`/UPDATE`.

| Exit code | Meaning |
|---|---|
| 0 | Installed, or with `/UPDATE` this version already is |
| 4 | Failed and taken back. The log says why |
| 5 | No administrator rights |
| 6 | A file stayed in use, for example by antivirus. Taken back |
| 7 | Nothing was changed: no Archicad 25 to 30 was found, `/WORKSPACE` is not valid, or with `/UPDATE` nothing is installed or `/WORKSPACE` was given. The log says which |
| 9 | The disk is full. Nothing was changed |
| 20 | Installed, but a Tapir that is not version 3 was already there. It was left alone and must be updated before the connection works |
| 1618 | Nothing was changed: Archicad or another setup is running. Intune and Configuration Manager try again later by themselves |

The window speaks the language of the newest Archicad it finds, German for the
`germanEditions` in `addon.json` as the palette does, and that of Windows when
none is known. `remove.exe` in the installation folder takes the same switches, and ends with 1618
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

## Updates on the computer

The installation brings an updater that acts for the whole computer: on Windows the task
`<product> in Archicad updater` in the Task Scheduler, running `updater.exe` from the program folder as SYSTEM; on macOS
the LaunchDaemon `<package id>.updater`, running the connector as root. It runs at start-up, every hour, and as soon as
a person's connection leaves it an offer or Archicad closes. The removal takes it away with its folders.

A person's connection learns of a newer release from the workspace and leaves it as an offer, a file per person, in a
folder anyone may add to: `%ProgramData%\WorkspacePanel\Offers`, or `/Library/Application Support/WorkspacePanel/offers`.
The updater trusts no offer and no folder, only the release's signature, so an offer can at most name a genuinely
signed release later than the installed one. Before it installs anything it checks

- the signature of the release with the key built into it,
- that the release is later than the installed version and nobody withdrew it,
- the installer's size and sha256 against the release, after downloading it over https into a folder only SYSTEM or
  root and the administrators write,
- on Windows, once the installed version was signed, that the new installer is signed by the same publisher; on macOS
  `pkgutil --check-signature` and the installed package's team,
- what IT set (below), and that neither Archicad nor another setup runs.

Then it runs the whole installer silently with `/UPDATE` (`installer -pkg … -target /` on macOS). It replaces only what
belongs to the computer: each person's settings, `installation.json` and connection stay. While Archicad is open the
release waits, downloaded; a release that failed is tried again after an hour, then after ever longer, at most a day.

What it did is in `Updater\outcomes.jsonl` beside the offers (`updater/outcomes.jsonl` on macOS), readable by everyone,
the last 20, one line each: `{"version", "part": "installer", "outcome", "reason", "at"}`, with the outcomes and reasons
of `contracts/cad-machine-update.json`. Each person's connection tells the workspace of them, so the office sees which
computer took which version. The updater writes its own log, `updater.log`, and the installer's as `setup.log`, in the
same folder.

### What IT sets

Three settings, the same on both systems, in `contracts/cad-machine-policy.json`. What IT sets for the computer, a
person cannot undo; a setting that is missing or not valid counts as its default.

| Setting | Values | Default |
|---|---|---|
| `Updates` | `automatic`: the updater installs a newer version; `notify`: the office is told and a person installs it; `off`: nothing is fetched and nothing is said | `automatic` |
| `UpdateDelayDays` | 0 to 365: days a release must have been out before the updater takes it | 0 |
| `Telemetry` | `on`, `errors`, `off`: what the connection reports of itself | `on` |

On Windows they are values in `HKLM\SOFTWARE\Policies\<product>\WorkspacePanel` (or under `HKCU` for one person),
`REG_SZ` for text and `REG_DWORD` for numbers. The Group Policy template for them, an `.admx` with English and German
`.adml`, is in the `policy` folder of the installation and in the build's `deployment-templates` artifact: copy it into
the `PolicyDefinitions` of the domain, or import it into Intune as an imported administrative template.

On macOS they are managed preferences in the domain `<package id>`, as a configuration profile delivers them. The
package brings an example with every setting at its default, `policy/<package id>.mobileconfig` beside the offers;
upload it to Jamf or another device management and change the values there.

### Deploying with Intune, Configuration Manager or Jamf

On Windows, install with the command line above and remove with
`"%ProgramFiles%\<product> in Archicad\remove.exe" /VERYSILENT /SUPPRESSMSGBOXES /NORESTART`. Detect the installation
by the uninstall entry `{5C0F6B0E-92B7-4B52-8E0F-3A9D1B7E4C26}_is1` and its `DisplayVersion`. Return codes 0 and 20 are
success, 1618 is "retry" (the default in Intune and Configuration Manager), and every other is a failure. With the
updater on, a computer runs a later version than the one deployed; detect "this version or later" so that the
deployment does not take it back.

A removal ends the sign-in and deletes what the connector kept (`dataFolder` in `contracts/cad-addon-pipe.json`) for the
person who starts it, on macOS for the person at the screen. A removal as SYSTEM reaches no person: their sign-in ends
when the office ends the connection, and their folder stays.

On macOS, deploy the package with Jamf as it is, and the address as in "Installing silently on macOS". A computer is
recognised by the receipt `pkgutil --pkg-info <package id>`.
