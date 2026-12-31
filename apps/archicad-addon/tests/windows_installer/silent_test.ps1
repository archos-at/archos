param(
    [Parameter(Mandatory)] [string] $Setup,
    [Parameter(Mandatory)] [string] $Older,
    [Parameter(Mandatory)] [string] $Tapir,
    [switch] $WithConnector
)

$ErrorActionPreference = 'Stop'
$product = (Get-Content (Join-Path $PSScriptRoot '..\..\..\..\packages\brand\identity.json') -Raw -Encoding UTF8 | ConvertFrom-Json).name
$graphisoft = Join-Path $env:ProgramFiles 'GRAPHISOFT'
if (Test-Path $graphisoft) { throw "Run this on a computer without Archicad: $graphisoft exists" }
$config = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Tapir\config.json'
$log = Join-Path ([IO.Path]::GetTempPath()) 'workspace-panel-setup.log'
$uninstallKey = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{5C0F6B0E-92B7-4B52-8E0F-3A9D1B7E4C26}_is1'

$failures = @()
function Assert([bool] $Condition, [string] $What) {
    if (-not $Condition) {
        if (Test-Path $log) { Get-Content $log | Select-Object -Last 60 | Out-Host }
        $script:failures += @($What)
        Write-Host "FAILED: $What"
        return
    }
    Write-Host "ok: $What"
}

function Install([string[]] $More = @(), [string] $Program = $Setup) {
    $arguments = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=`"$log`"") + $More
    (Start-Process $Program -ArgumentList $arguments -Wait -PassThru).ExitCode
}

function VersionOf([string] $Program) { [regex]::Match((Split-Path $Program -Leaf), '(?<=-)\d+(\.\d+)+(?=\.exe$)').Value }
function InstalledVersion { (Get-ItemProperty $uninstallKey).DisplayVersion }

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

function Settings { [IO.File]::ReadAllText($config) | ConvertFrom-Json }

$record = Join-Path $env:ProgramData 'WorkspacePanel\install-outcome.json'
function Recorded([string] $Outcome, [string] $Action = 'install') {
    $was = [IO.File]::ReadAllText($record) | ConvertFrom-Json
    $was.action -eq $Action -and $was.outcome -eq $Outcome -and $was.quiet -eq $true -and $was.version -eq (VersionOf $Setup) -and $was.install -match '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
}
function InstallId { ([IO.File]::ReadAllText($record) | ConvertFrom-Json).install }

$policy = "HKLM:\SOFTWARE\Policies\$product\WorkspacePanel"
function Telemetry([string] $Level) { New-Item -Force $policy | Out-Null; Set-ItemProperty $policy Telemetry $Level }
function Logged([string] $Line) { (Get-Content $log -Raw).Contains($Line) }
Telemetry 'off'

Assert ((Install) -eq 7) 'without Archicad the setup ends with 7'
Assert (Logged "Not reported, as the office's IT set telemetry off") 'and with telemetry off it reports nothing'
Assert (Recorded 'no_archicad') 'and records that no Archicad was found'

NewArchicad 24 'Add-Ons' | Out-Null
Assert ((Install) -eq 7) 'beside an Archicad that is too old the setup ends with 7'
Remove-Item (Join-Path $graphisoft 'Archicad 24') -Recurse

$first = NewArchicad 27 'Add-Ons'
$second = NewArchicad 29 'Erweiterungen'
New-Item -ItemType File (Join-Path $second 'XReadCfg.txt') | Out-Null
$third = NewArchicad 30 'Расширения ArchiCAD'
$panel = Join-Path $first 'WorkspacePanel'
$tapir27 = Join-Path $first 'Tapir\TapirAddOn_AC27_Win.apx'

Assert ((Install '/WORKSPACE=https://office.example.com/path') -eq 7) 'an address with a path ends with 7'
Assert (Recorded 'bad_address') 'and records that the address is not one'
$firstInstall = InstallId

$running = Start-Process (Join-Path (Split-Path $first) 'Archicad.exe') -ArgumentList '-n', '600', '127.0.0.1' -PassThru -WindowStyle Hidden
Telemetry 'errors'
$started = Get-Date
Assert ((Install '/WORKSPACE=https://office.example.com') -eq 1618) 'while Archicad runs the setup ends with 1618, which deployment tools try again'
Assert (Recorded 'archicad_open') 'and records that Archicad was open'
Assert ((InstallId) -eq $firstInstall) 'under the id of the installation it belongs to'
Assert (Logged 'Reporting to https://office.example.com') 'and with telemetry errors it reports the failed run to the address given'
Assert (((Get-Date) - $started).TotalSeconds -lt 20) 'without waiting long for an answer'
Assert (-not (Test-Path $panel)) 'and installs nothing'
Stop-Process $running -Force
$running.WaitForExit()

$other = New-Object Threading.Mutex $true, 'Global\WorkspacePanelSetup'
Assert ((Install) -eq 1618) 'while another setup runs it ends with 1618'
Assert (Recorded 'archicad_open') 'and leaves the record of the run before it'
$other.ReleaseMutex()
$other.Dispose()
Assert (-not (Test-Path $panel)) 'and installs nothing'

$program = Join-Path $env:ProgramFiles "$product in Archicad"
New-Item -ItemType Directory $program | Out-Null
Set-Content (Join-Path $program 'unins000.exe') 'the uninstaller of the setup before this one'

New-Item -ItemType Directory -Force (Split-Path $config) | Out-Null
[IO.File]::WriteAllText($config, '{"repositories":[{"displayName":"Büro"}],"localFolders":[],"onlineChecks":"daily"}')
$built, $before = (VersionOf $Setup), (VersionOf $Older)
$sameRelease = ([Version] $before).ToString(3) -eq ([Version] $built).ToString(3)
Assert ($sameRelease -and [Version] $before -lt [Version] $built) "the older build $before is an earlier one of the release of $built"
Assert ((Install '/WORKSPACE=https://office.example.com' -Program $Older) -eq 0) 'the older build installs silently'
Assert ((InstalledVersion) -eq $before) 'and is in the list of installed apps by its version'
Assert ((Install '/WORKSPACE=https://office.example.com') -eq 0) 'a silent installation ends with 0'
Assert ((Recorded 'done') -and ([IO.File]::ReadAllText($record) | ConvertFrom-Json).installed -eq $built) 'and records it'
Assert (Logged "Not reported, as the office's IT set telemetry errors") 'and with telemetry errors does not report a run that went well'
Telemetry 'off'
Assert ((InstalledVersion) -eq $built) 'the newer build takes the place of the older one in the list of installed apps'
Assert ((Get-Item (Join-Path $program 'remove.exe')).VersionInfo.FileVersion -eq $built) 'and puts its own remover in place'
Assert ((Get-Content $log -TotalCount 1) -match "in Archicad $([regex]::Escape($built))[ ,]") 'and names itself in its log'
Assert (Test-Path (Join-Path $panel "$product.apx")) 'the add-on for 27 is in its Add-Ons folder'
Assert (Test-Path (Join-Path $second "WorkspacePanel\$product.apx")) 'a renamed Add-Ons folder is found'
Assert (Test-Path (Join-Path $third "WorkspacePanel\$product.apx")) 'a translated Add-Ons folder is found'
Assert ((Sha $tapir27) -eq (Sha (OwnTapir 27))) 'Tapir for 27 is byte-identical to the release'
Assert ((Sha (Join-Path $second 'Tapir\TapirAddOn_AC29_Win.apx')) -eq (Sha (OwnTapir 29))) 'Tapir for 29 is byte-identical to the release'
if ($WithConnector) {
    $connector = Join-Path $panel 'cad-connector\cad-connector.exe'
    Assert (Test-Path $connector) 'the connector is beside the add-on'
    Assert ((& $connector --version) -eq $built) 'and reports the version of the build that brought it'
}
$workspace = (Get-Content (Join-Path $panel 'installation.json') -Raw | ConvertFrom-Json).workspaceUrl
Assert ($workspace -eq 'https://office.example.com') 'the workspace address is stored'
Assert (-not (Test-Path (Join-Path $program 'unins000.exe'))) 'the uninstaller of the setup before this one is replaced'
$settings = Settings
Assert ($settings.onlineChecks -eq 'onRequest') 'Tapir no longer updates itself'
Assert (@($settings.repositories).Count -eq 1 -and $settings.repositories[0].displayName -eq 'Büro') 'the other Tapir settings stay'

Assert ((Install) -eq 0) 'installing again ends with 0'
Assert (Test-Path (Join-Path $panel 'installation.json')) 'and keeps the workspace address'

$apx = Join-Path $panel "$product.apx"
$held = [IO.File]::Open($apx, 'Open', 'Read', 'Read')
Assert ((Install '/WORKSPACE=https://other.example.com') -eq 6) 'while a file is held the setup ends with 6'
Assert (Recorded 'file_locked') 'and records it'
$held.Dispose()
Assert ((Test-Path $apx) -and (Get-Content (Join-Path $panel 'installation.json') -Raw) -match 'office.example.com') 'and leaves the old state whole'
Assert ((Get-Content (Join-Path $third 'WorkspacePanel\installation.json') -Raw) -match 'office.example.com') 'in every Archicad'
Assert (-not (Get-ChildItem $graphisoft -Recurse -Directory -Filter 'WorkspacePanel.setup')) 'and nothing half done'

$workshop = Join-Path (Split-Path $first) 'WorkspacePanel.setup'
New-Item -ItemType Directory $workshop | Out-Null
Move-Item $panel (Join-Path $workshop 'previous')
Assert ((Install) -eq 0) 'after a power cut in the middle the next run ends with 0'
Assert ((Get-Content (Join-Path $panel 'installation.json') -Raw) -match 'office.example.com') 'and brings back what was there'

$cut = Start-Process $Setup -ArgumentList '/VERYSILENT' -PassThru
while (-not (Test-Path $workshop) -and -not $cut.HasExited) { Start-Sleep -Milliseconds 20 }
Stop-Process $cut -Force
$cut.WaitForExit()
Assert (Test-Path $workshop) 'the setup was ended in the middle'
Assert ((Install) -eq 0) 'and the next run ends with 0'
Assert (-not (Test-Path $workshop)) 'and leaves nothing half done'
Assert (Test-Path $apx) 'and the add-on is there'

function SignedIn { (cmdkey.exe /list:cad-connector | Out-String) -match 'office\.example\.com' }
if ($WithConnector) { cmdkey.exe /generic:cad-connector /user:https://office.example.com /pass:stand-in | Out-Null }

$running = Start-Process (Join-Path (Split-Path $first) 'Archicad.exe') -ArgumentList '-n', '600', '127.0.0.1' -PassThru -WindowStyle Hidden
Assert ((Uninstall) -eq 1618) 'while Archicad runs the removal ends with 1618'
Assert (Recorded 'archicad_open' 'remove') 'and records why'
Assert (Test-Path $apx) 'and removes nothing'
if ($WithConnector) { Assert (SignedIn) 'and keeps the sign-in of the person' }
Stop-Process $running -Force
$running.WaitForExit()

if ($WithConnector) {
    $remover = (Get-ItemProperty $uninstallKey).UninstallString.Split('"')[1]
    $rules = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'
    $asked = (Get-ItemProperty $rules).ConsentPromptBehaviorUser
    $secure = ConvertTo-SecureString ([Convert]::ToBase64String((1..18 | ForEach-Object { Get-Random -Maximum 256 })) + 'a1!') -AsPlainText -Force
    New-LocalUser -Name 'setuptest' -Password $secure -AccountNeverExpires | Out-Null
    $credential = New-Object Management.Automation.PSCredential 'setuptest', $secure
    $listed = Join-Path $env:PUBLIC 'setuptest-credentials.txt'
    function AsPerson([string] $Program, [string[]] $Arguments) {
        $started = Start-Process $Program -ArgumentList $Arguments -Credential $credential -LoadUserProfile -WorkingDirectory $env:SystemRoot -PassThru
        $started.Handle | Out-Null
        if (-not $started.WaitForExit(120000)) { Stop-Process $started -Force; return 'no end' }
        $started.ExitCode
    }
    function PersonSignedIn {
        AsPerson 'cmd.exe' '/c', "cmdkey.exe /list:cad-connector > `"$listed`"" | Out-Null
        (Get-Content $listed -Raw) -match 'office\.example\.com'
    }
    try {
        Set-ItemProperty $rules ConsentPromptBehaviorUser 0
        AsPerson 'cmdkey.exe' '/generic:cad-connector', '/user:https://office.example.com', '/pass:stand-in' | Out-Null
        Assert (PersonSignedIn) 'a person without the rights of an administrator is signed in'
        $ended = AsPerson $remover '/VERYSILENT'
        Assert ($ended -notin 0, 'no end') "their silent removal, which Windows does not let through, fails ($ended)"
        Assert (Test-Path $apx) 'and removes nothing'
        Assert (PersonSignedIn) 'and keeps them signed in'
    } finally {
        if ($null -eq $asked) { Remove-ItemProperty $rules ConsentPromptBehaviorUser } else { Set-ItemProperty $rules ConsentPromptBehaviorUser $asked }
        Remove-LocalUser -Name 'setuptest'
        Remove-Item $listed -ErrorAction SilentlyContinue
    }
}

[IO.File]::AppendAllText((Join-Path $second 'Tapir\TapirAddOn_AC29_Win.apx'), 'updated')
$removedInstall = InstallId
$kept = Join-Path $env:LOCALAPPDATA "$product\Connector\versions\0.1.0.9"
New-Item -ItemType Directory -Force $kept | Out-Null
Set-Content (Join-Path $kept 'verified.json') '{}'
Telemetry 'on'
Assert ((Uninstall) -eq 0) 'the silent removal ends with 0'
Assert (Logged 'Reporting to https://office.example.com') 'and reports to the address the panel used, although the panel is gone by then'
Assert (Logged "Reporting to https://office.example.com as $removedInstall") 'as the installation it removed'
Telemetry 'off'
Assert (-not (Test-Path (Join-Path $env:LOCALAPPDATA "$product\Connector"))) 'what the connector kept for the person who removed it is gone'
if ($WithConnector) { Assert (-not (SignedIn)) 'the sign-in of the person who removed it is gone' }
Assert (@(Get-ChildItem $first -Recurse).Count -eq 0) 'nothing of the installation remains in 27'
Assert (Test-Path (Join-Path $second 'Tapir\TapirAddOn_AC29_Win.apx')) 'a Tapir changed since then stays'
Assert (-not (Test-Path (Join-Path $second 'WorkspacePanel'))) 'and the add-on beside it is gone'
Assert (-not (Test-Path $program)) 'the program folder is gone'
Assert (-not (Test-Path $uninstallKey) -and -not (Test-Path 'HKLM:\SOFTWARE\WorkspacePanel')) 'and so is what it remembered'
Assert (-not (Test-Path (Split-Path $record))) 'and the record of its runs'
Assert ((Settings).onlineChecks -eq 'daily') 'Tapir updates itself again as before'

$foreign = Join-Path $first 'Tools\TapirAddOn_AC27_Win.apx'
New-Item -ItemType Directory (Split-Path $foreign) | Out-Null
Set-Content $foreign 'an old Tapir'
$before = Sha $foreign
Assert ((Install) -eq 20) 'an unsuitable Tapir is reported with 20'
Assert (Recorded 'unsuitable_tapir') 'and recorded'
Assert ((InstallId) -ne $removedInstall) 'as a new installation once the one before was removed'
Assert (-not (Test-Path $tapir27)) 'and gets no second Tapir beside it'
Assert ((Uninstall) -eq 0) 'the removal ends with 0'
Assert ((Sha $foreign) -eq $before) 'and leaves that Tapir as it was'

$written = (Get-Item $foreign).LastWriteTimeUtc
Assert ((Install '/RENEWTAPIR') -eq 0) 'an old Tapir is renewed when asked'
Assert ((Sha $foreign) -eq (Sha (OwnTapir 27))) 'where it was'
Assert ((Install '/RENEWTAPIR') -eq 0) 'installing again ends with 0'
Assert ((Uninstall) -eq 0) 'the removal ends with 0'
Assert ((Sha $foreign) -eq $before -and (Get-Item $foreign).LastWriteTimeUtc -eq $written) 'and puts the old Tapir back'

$disk = Join-Path $env:RUNNER_TEMP 'small.vhd'
function EditDisk([string[]] $Lines) { ($Lines -join "`r`n") | diskpart.exe | Out-Host }
EditDisk "create vdisk file=`"$disk`" maximum=64", "select vdisk file=`"$disk`"", 'attach vdisk', 'create partition primary', 'format fs=ntfs quick', 'assign letter=X'
$small = 'X:\GRAPHISOFT\Archicad 28'
New-Item -ItemType Directory (Join-Path $small 'Add-Ons') | Out-Null
Copy-Item "$env:SystemRoot\System32\PING.EXE" (Join-Path $small 'Archicad.exe')
Assert ((Install) -eq 9) 'on a full disk the setup ends with 9'
Assert (@(Get-ChildItem (Join-Path $small 'Add-Ons')).Count -eq 0 -and -not (Test-Path $panel)) 'and changes no Archicad'
Assert (-not (Test-Path $uninstallKey)) 'and is not in the list of installed apps'
EditDisk "select vdisk file=`"$disk`"", 'detach vdisk'

Remove-Item $config
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot '..\..\installer\set_tapir_online_checks.ps1')
$settings = Settings
Assert ($settings.onlineChecks -eq 'onRequest' -and @($settings.repositories).Count -eq 1) 'without Tapir settings its defaults are written'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot '..\..\installer\set_tapir_online_checks.ps1') -Restore
Assert (-not (Test-Path $config)) 'and taken away again'

Remove-Item $graphisoft -Recurse -Force
Remove-Item $policy -Recurse
if ($failures) { throw "FAILED: $($failures -join '; ')" }
Write-Host 'installer: passed'
