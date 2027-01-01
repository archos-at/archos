param(
    [Parameter(Mandatory)] [string] $Setup,
    [Parameter(Mandatory)] [string] $Older,
    [Parameter(Mandatory)] [string] $Pictures
)

$ErrorActionPreference = 'Stop'
$product = (Get-Content (Join-Path $PSScriptRoot '..\..\..\..\packages\brand\identity.json') -Raw -Encoding UTF8 | ConvertFrom-Json).name
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
$graphisoft = Join-Path $env:ProgramFiles 'GRAPHISOFT'
if (Test-Path $graphisoft) { throw "Run this on a computer without Archicad: $graphisoft exists" }
$archicad = Join-Path $graphisoft 'Archicad 30'
$panel = Join-Path $archicad 'Add-Ons\WorkspacePanel'
$remover = Join-Path $env:ProgramFiles "$product in Archicad\remove.exe"
$shortcut = Join-Path ([Environment]::GetFolderPath('CommonPrograms')) "$product in Archicad 30 (Demo).lnk"
$uninstallKey = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{5C0F6B0E-92B7-4B52-8E0F-3A9D1B7E4C26}_is1'
New-Item -ItemType Directory -Force $Pictures | Out-Null
$script:step = 0

function Assert([bool] $Condition, [string] $What) {
    if (-not $Condition) { Save 'failed'; throw "FAILED: $What" }
    Write-Host "ok: $What"
}

function Save([string] $Name) {
    $bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds
    $picture = New-Object Drawing.Bitmap $bounds.Width, $bounds.Height
    [Drawing.Graphics]::FromImage($picture).CopyFromScreen($bounds.Location, [Drawing.Point]::Empty, $bounds.Size)
    $script:step++
    $picture.Save((Join-Path (Resolve-Path $Pictures) ('{0:00}-{1}.png' -f $script:step, $Name)))
}

function Windows {
    $named = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), "$product in Archicad"
    [Windows.Automation.AutomationElement]::RootElement.FindAll('Children', $named)
}

function Says([string] $Text) {
    foreach ($window in Windows) {
        $named = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), $Text
        $found = $window.FindFirst('Descendants', $named)
        if ($found) { return $found }
    }
}

function Mentions([string] $Part) {
    foreach ($window in Windows) {
        foreach ($found in $window.FindAll('Descendants', [Windows.Automation.Condition]::TrueCondition)) {
            if ($found.Current.Name -like "*$Part*") { return $found }
        }
    }
}

function See([string] $Text, [int] $Seconds = 30) {
    for ($try = 0; $try -lt $Seconds * 10 -and -not (Says $Text); $try++) { Start-Sleep -Milliseconds 100 }
    Assert ([bool] (Says $Text)) "the window says '$Text'"
    Start-Sleep -Milliseconds 1200
    Save ($Text -replace '[^A-Za-z0-9]+', '-').ToLower()
}

function Press([string] $Button) {
    (Says $Button).GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
}

function VersionOf([string] $Program) { [regex]::Match((Split-Path $Program -Leaf), '(?<=-)\d+(\.\d+)+(?=\.exe$)').Value }
function InstalledVersion { (Get-ItemProperty $uninstallKey).DisplayVersion }

Start-Process $Setup
See 'Where is your Archicad?'
Start-Process $Setup -Wait
Assert (@(Windows).Count -eq 1) 'started twice, there is one window'

New-Item -ItemType Directory (Join-Path $archicad 'Add-Ons') | Out-Null
Copy-Item "$env:SystemRoot\System32\PING.EXE" (Join-Path $archicad 'Archicad.exe')
See 'Found Archicad 30'
Assert ([bool] (Mentions 'Includes the free add-on Tapir')) 'it says without being asked that Tapir comes along'
Press 'Details'
See "$product and, for the connection, the free add-on Tapir"
Assert ([bool] (Mentions "Settings*Installed apps*$product in Archicad*, Tapir goes with it")) 'its details say where both are removed again'
$entry = [IO.Path]::GetFileNameWithoutExtension($shortcut)
$namesEntry = [bool] (Mentions "In the start menu with*$entry*")

$running = Start-Process (Join-Path $archicad 'Archicad.exe') -ArgumentList '-n', '600', '127.0.0.1' -PassThru -WindowStyle Hidden
Press 'Install'
See 'Archicad is still open'
Assert (-not $running.HasExited -and -not (Test-Path $panel)) 'and leaves Archicad alone'
Press 'Close'
Start-Sleep 4
Stop-Process $running -Force
$running.WaitForExit()
Start-Sleep 2
Assert (-not (Test-Path $panel)) 'closed while it waits, it changes nothing'

$running = Start-Process (Join-Path $archicad 'Archicad.exe') -ArgumentList '-n', '600', '127.0.0.1' -PassThru -WindowStyle Hidden
Start-Process $Setup
See 'Found Archicad 30'
Press 'Install'
See 'Archicad is still open'
Stop-Process $running -Force
See 'Done' 60
Assert (Test-Path (Join-Path $panel "$product.apx")) 'it went on by itself and the add-on is there'
$demo = [bool] (Says 'Open Archicad 30 in demo mode')
Assert ($demo -or (Says 'Open Archicad 30')) 'and it offers to open Archicad'
Assert ((Test-Path $shortcut) -eq $demo) 'only a preview has an entry for the demo mode in the start menu'
Assert ($namesEntry -eq $demo) 'the details of a preview name that entry as the start menu shows it'
if ($demo) {
    Assert ([bool] (Mentions "In the start menu:*$entry*")) 'and by the same name on the last'
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
    Assert ($link.TargetPath -eq (Join-Path $archicad 'Archicad.exe') -and $link.Arguments -eq '-DEMO') 'and it opens this Archicad like that'
}
Press 'Close'
Start-Sleep 1

Start-Process $Setup
See "$product is installed"
if ($demo) {
    Assert ([bool] (Says 'Open Archicad 30 in demo mode')) 'a preview opened again leads to the demo mode'
    Assert ([bool] (Mentions "In the start menu:*$entry*")) 'and names its entry as the start menu shows it'
}
else {
    Press 'Repair'
    See 'Done' 60
}
Press 'Close'
Start-Sleep 1

Start-Process $Older
See "$product is up to date"
Assert ([bool] (Mentions 'A newer version is already installed here.')) 'an older build of this release says a newer one is installed'
Press 'Close'
Start-Sleep 1
Assert ((InstalledVersion) -eq (VersionOf $Setup)) 'and leaves the newer one in place'

Assert ((Start-Process $Older -ArgumentList '/VERYSILENT' -Wait -PassThru).ExitCode -eq 0) 'installed silently, the older build takes its place'
Assert ((InstalledVersion) -eq (VersionOf $Older)) 'and is the version in the list of installed apps'
Start-Process $Setup
See 'Found Archicad 30'
Assert ([bool] (Mentions "$product will be brought up to date.")) 'the newer build over it offers the update'
Press 'Update'
See 'Done' 60
Press 'Close'
Start-Sleep 1
Assert ((InstalledVersion) -eq (VersionOf $Setup)) 'and puts the newer build in place'

function OpenedAddress {
    for ($try = 0; $try -lt 60; $try++) {
        foreach ($process in Get-CimInstance Win32_Process) {
            $address = [regex]::Match([string] $process.CommandLine, 'https://[^\s"]+#cad-connection')
            if ($address.Success) {
                Stop-Process -Name ([IO.Path]::GetFileNameWithoutExtension($process.Name)) -Force -ErrorAction SilentlyContinue
                return $address.Value
            }
        }
        Start-Sleep -Milliseconds 500
    }
    Save 'no-browser'
}
$newerTapir = Join-Path $archicad 'Add-Ons\Tools\TapirAddOn_AC30_Win.apx'
Set-Content (Join-Path $panel 'installation.json') '{"workspaceUrl": "https://office.example.com"}' -Encoding ASCII
Assert ((Start-Process $Older -ArgumentList '/VERYSILENT' -Wait -PassThru).ExitCode -eq 0) 'the older build is there once more'
New-Item -ItemType Directory (Split-Path $newerTapir) | Out-Null
Copy-Item "$env:SystemRoot\System32\PING.EXE" $newerTapir
Start-Process $Setup
See 'Found Archicad 30'
Press 'Update'
See 'Your Tapir is brand new' 60
Press "Open $product"
$opened = OpenedAddress
Assert ($opened -eq 'https://office.example.com/app/profile#cad-connection') "the button leads to the download page of the person's own office, not of another: $opened"
Remove-Item (Split-Path $newerTapir) -Recurse

function SignedIn { (cmdkey.exe /list:cad-connector | Out-String) -match 'office\.example\.com' }
$connector = Test-Path (Join-Path $panel 'cad-connector\cad-connector.exe')
if ($connector) {
    Set-Content (Join-Path $panel 'installation.json') '{"workspaceUrl": "https://office.example.com"}' -Encoding ASCII
    cmdkey.exe /generic:cad-connector /user:https://office.example.com /pass:stand-in | Out-Null
}

$running = Start-Process (Join-Path $archicad 'Archicad.exe') -ArgumentList '-n', '600', '127.0.0.1' -PassThru -WindowStyle Hidden
Start-Process $remover
See "Remove $($product)?"
Press 'Remove'
See 'Archicad is still open'
Press 'Close'
Start-Sleep 4
Stop-Process $running -Force
$running.WaitForExit()
Start-Sleep 2
Assert (Test-Path (Join-Path $panel "$product.apx")) 'a removal given up while Archicad is open removes nothing'
if ($connector) { Assert (SignedIn) 'and keeps the sign-in of the person' }

Start-Process $remover
See "Remove $($product)?"
Press 'Remove'
See "$product is removed"
Press 'Close'
Assert (@(Get-ChildItem (Join-Path $archicad 'Add-Ons')).Count -eq 0) 'nothing of the installation remains'
if ($connector) { Assert (-not (SignedIn)) 'the sign-in of the person who removed it is gone' }
Assert (-not (Test-Path (Split-Path $remover))) 'and nothing of the program'
Assert (-not (Test-Path $shortcut)) 'nor of its entry in the start menu'

$personal = 'HKCU:\SOFTWARE\GRAPHISOFT'
$apps = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall'
$closing = "Schlie$([char] 0xDF)en"
function Installed([int] $Version, [string] $Edition) {
    $entry = New-Item "$apps\Archicad $Version.0 $Edition FULL R1 1" -Force
    $entry | Set-ItemProperty -Name DisplayName -Value "Archicad $Version R1 $Edition"
    $entry | Set-ItemProperty -Name InstallLocation -Value (Join-Path $env:ProgramFiles "Graphisoft\Archicad $Version\")
}
function Forget { Remove-Item "$apps\Archicad *", $personal -Recurse -ErrorAction SilentlyContinue }
function Greets([string] $Text, [string] $Close, [string] $What) {
    Start-Process $Setup
    See $Text
    Press $Close
    Start-Sleep 1
    Forget
    Write-Host "ok: $What"
}

$german = (Get-Content (Join-Path $PSScriptRoot '..\..\addon.json') -Raw | ConvertFrom-Json).germanEditions
foreach ($edition in $german) {
    Installed 30 $edition
    Greets 'Archicad 30 gefunden' $closing "on an English Windows the window speaks German to Archicad $edition"
}
Installed 30 'INT'
Greets 'Found Archicad 30' 'Close' 'and English to Archicad INT'
Installed 30 'XYZ'
Greets 'Found Archicad 30' 'Close' 'and that of Windows to one it does not know'
$languages = 'en', 'de-AT' | ForEach-Object { New-Item -ItemType Directory (Join-Path $archicad $_) }
Greets 'Archicad 30 gefunden' $closing 'and German when only a folder of the program tells'
$languages | Remove-Item
New-Item "$personal\Archicad\Archicad 30.0.0 AUT R1" -Force | Out-Null
Greets 'Archicad 30 gefunden' $closing 'and German when only the settings of the person tell'
$second = Join-Path $graphisoft 'Archicad 27'
New-Item -ItemType Directory (Join-Path $second 'Add-Ons') | Out-Null
Copy-Item (Join-Path $archicad 'Archicad.exe') $second
Installed 30 'INT'
Installed 27 'AUT'
Greets 'Found Archicad 27 and 30' 'Close' 'of several the newest decides'
Remove-Item $second -Recurse

Installed 30 'AUT'
Start-Process $Setup
See 'Archicad 30 gefunden'
Press 'Details'
See "$product und, f$([char] 0xFC)r die Verbindung, das freie Add-on Tapir"
Assert ([bool] (Mentions "Installierte Apps*$product in Archicad*, Tapir geht mit")) 'it says in German where both are removed again'
Press 'Installieren'
See 'Fertig' 60
Press $closing
Start-Sleep 1
Start-Process $remover
See "$product entfernen?"
Press 'Entfernen'
See "$product ist entfernt"
Press $closing
Forget

Remove-Item $graphisoft -Recurse -Force
Write-Host 'window: passed'
