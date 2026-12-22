#ifndef OutputName
  #error Build this with tools/build_installer.py
#endif

#define SetupName ProductName + " for Archicad"
#define OwnKey "Software\WorkspacePanel"

[Setup]
AppId={{5C0F6B0E-92B7-4B52-8E0F-3A9D1B7E4C26}
AppName={#SetupName}
AppVersion={#Version}
AppVerName={#SetupName} {#Version}{#Mark}
AppPublisher={#ProductName}
VersionInfoVersion={#Version}
DefaultDirName={autopf}\{#SetupName}
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableWelcomePage=no
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
CloseApplications=no
SetupMutex=WorkspacePanelSetup
SetupLogging=yes
UninstallLogging=yes
OutputDir={#Out}
OutputBaseFilename={#OutputName}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
#ifdef Sign
SignTool=build
SignedUninstaller=yes
#endif

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "de"; MessagesFile: "compiler:Languages\German.isl"

[CustomMessages]
en.NoArchicad=No Archicad from {#FirstArchicad} to {#LastArchicad} was found on this computer.
de.NoArchicad=Auf diesem Computer wurde kein Archicad von {#FirstArchicad} bis {#LastArchicad} gefunden.
en.Running=Archicad is running. Save your work, close Archicad and continue.
de.Running=Archicad ist geöffnet. Speichern Sie Ihre Arbeit, schließen Sie Archicad und fahren Sie fort.
en.BadWorkspace=The address given with /WORKSPACE is not valid. Use an address such as https://office.example.com, without a path.
de.BadWorkspace=Die mit /WORKSPACE angegebene Adresse ist ungültig. Verwenden Sie eine Adresse wie https://office.example.com, ohne Pfad.
en.FoundArchicad=Installs into:
de.FoundArchicad=Wird installiert in:
en.OldTapir=The Tapir add-on already installed here is not version {#TapirMajor}, so {#ProductName} cannot connect to this Archicad yet. Update Tapir from its menu in Archicad:
de.OldTapir=Das hier bereits installierte Tapir-Add-On hat nicht die Version {#TapirMajor}. {#ProductName} kann sich deshalb noch nicht mit diesem Archicad verbinden. Aktualisieren Sie Tapir über sein Menü in Archicad:

[Files]
Source: "{#Notices}"; DestDir: "{app}"; Flags: ignoreversion
Source: "set_tapir_online_checks.ps1"; DestDir: "{app}"; Flags: ignoreversion

#include "entries.iss"

[Code]
#include "archicad.pas"
#include "tapir.pas"
#include "steps.pas"
