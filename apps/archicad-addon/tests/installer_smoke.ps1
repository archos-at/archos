param(
    [Parameter(Mandatory)] [string] $Setup,
    [Parameter(Mandatory)] [string] $Tapir,
    [switch] $WithConnector
)

$ErrorActionPreference = 'Stop'
$graphisoft = Join-Path $env:ProgramFiles 'GRAPHISOFT'
if (Test-Path $graphisoft) { throw "Run this on a computer without Archicad: $graphisoft exists" }
$config = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Tapir\config.json'
$log = Join-Path ([IO.Path]::GetTempPath()) 'workspace-panel-setup.log'
$uninstallKey = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{5C0F6B0E-92B7-4B52-8E0F-3A9D1B7E4C26}_is1'

function Assert([bool] $Condition, [string] $What) {
    if (-not $Condition) {
        if (Test-Path $log) { Get-Content $log | Select-Object -Last 60 | Out-Host }
        throw "FAILED: $What"
    }
    Write-Host "ok: $What"
}

function Install([string[]] $More = @()) {
    $arguments = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=`"$log`"") + $More
    (Start-Process $Setup -ArgumentList $arguments -Wait -PassThru).ExitCode
}

function Uninstall {
    $program = (Get-ItemProperty $uninstallKey).UninstallString.Split('"')[1]
    $code = (Start-Process $program -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=`"$log`"" -Wait -PassThru).ExitCode
    for ($try = 0; $code -eq 0 -and (Test-Path $program) -and $try -lt 50; $try++) { Start-Sleep -Milliseconds 200 }
    $code
}

function NewArchicad([int] $Version, [string] $AddOns) {
    $folder = Join-Path $graphisoft "Archicad $Version"
    New-Item -ItemType Directory -Force (Join-Path $folder $AddOns) | Out-Null
    Copy-Item "$env:SystemRoot\System32\PING.EXE" (Join-Path $folder 'Archicad.exe')
    Join-Path $folder $AddOns
}

function Sha([string] $Path) { (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash }
function OwnTapir([int] $Version) { Join-Path $Tapir "TapirAddOn_AC${Version}_Win.apx" }

Assert ((Install) -eq 7) 'without Archicad the setup ends with 7'

$first = NewArchicad 27 'Add-Ons'
$second = NewArchicad 29 'Erweiterungen'
New-Item -ItemType File (Join-Path $second 'XReadCfg.txt') | Out-Null
$third = NewArchicad 30 'Расширения ArchiCAD'
$panel = Join-Path $first 'WorkspacePanel'
$tapir27 = Join-Path $first 'Tapir\TapirAddOn_AC27_Win.apx'

Assert ((Install '/WORKSPACE=https://office.example.com/path') -eq 7) 'an address with a path ends with 7'

$running = Start-Process (Join-Path (Split-Path $first) 'Archicad.exe') -ArgumentList '-n', '600', '127.0.0.1' -PassThru -WindowStyle Hidden
Assert ((Install) -eq 7) 'while Archicad runs the setup ends with 7'
Assert (-not (Test-Path $panel)) 'and installs nothing'
Stop-Process $running -Force
$running.WaitForExit()

New-Item -ItemType Directory -Force (Split-Path $config) | Out-Null
[IO.File]::WriteAllText($config, '{"repositories":[{"displayName":"Büro"}],"localFolders":[],"onlineChecks":"daily"}')
Assert ((Install '/WORKSPACE=https://office.example.com') -eq 0) 'a silent installation ends with 0'
Assert (Test-Path (Join-Path $panel 'WorkspacePanel_AC27.apx')) 'the add-on for 27 is in its Add-Ons folder'
Assert (Test-Path (Join-Path $second 'WorkspacePanel\WorkspacePanel_AC29.apx')) 'a renamed Add-Ons folder is found'
Assert (Test-Path (Join-Path $third 'WorkspacePanel\WorkspacePanel_AC30.apx')) 'a translated Add-Ons folder is found'
Assert ((Sha $tapir27) -eq (Sha (OwnTapir 27))) 'Tapir for 27 is byte-identical to the release'
Assert ((Sha (Join-Path $second 'Tapir\TapirAddOn_AC29_Win.apx')) -eq (Sha (OwnTapir 29))) 'Tapir for 29 is byte-identical to the release'
if ($WithConnector) { Assert (Test-Path (Join-Path $panel 'cad-connector\cad-connector.exe')) 'the connector is beside the add-on' }
$workspace = (Get-Content (Join-Path $panel 'installation.json') -Raw | ConvertFrom-Json).workspaceUrl
Assert ($workspace -eq 'https://office.example.com') 'the workspace address is stored'
$settings = [IO.File]::ReadAllText($config) | ConvertFrom-Json
Assert ($settings.onlineChecks -eq 'onRequest') 'Tapir no longer updates itself'
Assert (@($settings.repositories).Count -eq 1 -and $settings.repositories[0].displayName -eq 'Büro') 'the other Tapir settings stay'

Assert ((Install) -eq 0) 'installing again ends with 0'
Assert (Test-Path (Join-Path $panel 'installation.json')) 'and keeps the workspace address'

[IO.File]::AppendAllText((Join-Path $second 'Tapir\TapirAddOn_AC29_Win.apx'), 'updated')
Assert ((Uninstall) -eq 0) 'the silent removal ends with 0'
Assert (@(Get-ChildItem $first -Recurse).Count -eq 0) 'nothing of the installation remains in 27'
Assert (Test-Path (Join-Path $second 'Tapir\TapirAddOn_AC29_Win.apx')) 'a Tapir changed since then stays'
Assert (-not (Test-Path (Join-Path $second 'WorkspacePanel'))) 'and the add-on beside it is gone'

$foreign = Join-Path $first 'Tools\TapirAddOn_AC27_Win.apx'
New-Item -ItemType Directory (Split-Path $foreign) | Out-Null
Set-Content $foreign 'an old Tapir'
$before = Sha $foreign
Assert ((Install) -eq 20) 'an unsuitable Tapir is reported with 20'
Assert (-not (Test-Path $tapir27)) 'and gets no second Tapir beside it'
Assert ((Uninstall) -eq 0) 'the removal ends with 0'
Assert ((Sha $foreign) -eq $before) 'and leaves that Tapir as it was'

Remove-Item $config
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot '..\installer\set_tapir_online_checks.ps1')
$settings = [IO.File]::ReadAllText($config) | ConvertFrom-Json
Assert ($settings.onlineChecks -eq 'onRequest' -and @($settings.repositories).Count -eq 1) 'without Tapir settings its defaults are written'

Remove-Item $graphisoft -Recurse -Force
Write-Host 'installer: passed'
