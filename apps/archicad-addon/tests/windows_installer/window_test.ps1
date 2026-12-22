param(
    [Parameter(Mandatory)] [string] $Setup,
    [Parameter(Mandatory)] [string] $Pictures
)

$ErrorActionPreference = 'Stop'
$product = (Get-Content (Join-Path $PSScriptRoot '..\..\..\..\packages\brand\identity.json') -Raw -Encoding UTF8 | ConvertFrom-Json).name
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
$graphisoft = Join-Path $env:ProgramFiles 'GRAPHISOFT'
if (Test-Path $graphisoft) { throw "Run this on a computer without Archicad: $graphisoft exists" }
$archicad = Join-Path $graphisoft 'Archicad 30'
$panel = Join-Path $archicad 'Add-Ons\WorkspacePanel'
$remover = Join-Path $env:ProgramFiles "$product for Archicad\remove.exe"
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
    $named = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), "$product for Archicad"
    [Windows.Automation.AutomationElement]::RootElement.FindAll('Children', $named)
}

function Says([string] $Text) {
    foreach ($window in Windows) {
        $named = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), $Text
        $found = $window.FindFirst('Descendants', $named)
        if ($found) { return $found }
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

Start-Process $Setup
See 'Where is your Archicad?'
Start-Process $Setup -Wait
Assert (@(Windows).Count -eq 1) 'started twice, there is one window'

New-Item -ItemType Directory (Join-Path $archicad 'Add-Ons') | Out-Null
Copy-Item "$env:SystemRoot\System32\PING.EXE" (Join-Path $archicad 'Archicad.exe')
See 'Found Archicad 30'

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
Assert (Test-Path (Join-Path $panel 'WorkspacePanel_AC30.apx')) 'it went on by itself and the add-on is there'
Assert ([bool] (Says 'Open Archicad 30')) 'and it offers to open Archicad'
Press 'Close'
Start-Sleep 1

Start-Process $Setup
See "$product is installed"
Press 'Repair'
See 'Done' 60
Press 'Close'
Start-Sleep 1

Start-Process $remover
See "Remove $($product)?"
Press 'Remove'
See "$product is removed"
Press 'Close'
Assert (@(Get-ChildItem (Join-Path $archicad 'Add-Ons')).Count -eq 0) 'nothing of the installation remains'
Assert (-not (Test-Path (Split-Path $remover))) 'and nothing of the program'

Remove-Item $graphisoft -Recurse -Force
Write-Host 'window: passed'
