param(
    [Parameter(Mandatory)] [string] $Setup,
    [Parameter(Mandatory)] [string] $Older,
    [Parameter(Mandatory)] [string] $Keys,
    [string] $KeyId = 'ci-test-1'
)

# The computer's updater, end to end: the older build, which also trusts the release key of this run, is updated to
# the newer one by its SYSTEM task, from an offer a standard user leaves, once the stand-in Archicad is closed.
$ErrorActionPreference = 'Stop'
$product = (Get-Content (Join-Path $PSScriptRoot '..\..\..\..\packages\brand\identity.json') -Raw -Encoding UTF8 | ConvertFrom-Json).name
$graphisoft = Join-Path $env:ProgramFiles 'GRAPHISOFT'
if (Test-Path $graphisoft) { throw "Run this on a computer without Archicad: $graphisoft exists" }
$helper = Join-Path $PSScriptRoot '..\release_for_test.py'
$data = Join-Path $env:ProgramData 'WorkspacePanel'
$offers, $updater = (Join-Path $data 'Offers'), (Join-Path $data 'Updater')
$outcomes, $updaterLog = (Join-Path $updater 'outcomes.jsonl'), (Join-Path $updater 'updater.log')
$task = "$product in Archicad updater"
$policy = "HKLM:\SOFTWARE\Policies\$product\WorkspacePanel"
$uninstallKey = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{5C0F6B0E-92B7-4B52-8E0F-3A9D1B7E4C26}_is1'
$scratch = Join-Path $env:RUNNER_TEMP 'updater-test'
$served = Join-Path $scratch 'served'
$log = Join-Path $scratch 'setup.log'
New-Item -ItemType Directory -Force $served | Out-Null

function Assert([bool] $Condition, [string] $What) {
    if (-not $Condition) {
        foreach ($shown in $updaterLog, (Join-Path $updater 'setup.log'), $log, $outcomes) {
            if (Test-Path $shown) { Write-Host "--- $shown"; Get-Content $shown | Select-Object -Last 40 | Out-Host }
        }
        throw "FAILED: $What"
    }
    Write-Host "ok: $What"
}

function Install([string[]] $More = @(), [string] $Program = $Setup) {
    $arguments = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=`"$log`"") + $More
    (Start-Process $Program -ArgumentList $arguments -Wait -PassThru).ExitCode
}

function VersionOf([string] $Program) { [regex]::Match((Split-Path $Program -Leaf), '(?<=-)\d+(\.\d+)+(?=\.exe$)').Value }
function InstalledVersion { (Get-ItemProperty $uninstallKey -ErrorAction SilentlyContinue).DisplayVersion }
function Outcomes { if (Test-Path $outcomes) { @(Get-Content $outcomes | ForEach-Object { $_ | ConvertFrom-Json }) } else { @() } }
function Said([string] $Text) { (Test-Path $updaterLog) -and ((Get-Content $updaterLog -Raw) -match [regex]::Escape($Text)) }

function Offer([string] $Name, [string] $Version, [string] $File, [string[]] $More = @(), [string] $Key = (Join-Path $Keys 'release.key')) {
    $published = (Get-Date).ToUniversalTime().AddDays(-1).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")
    $arguments = @('--key', $Key, '--key-id', $KeyId, '--version', $Version, '--system', 'windows')
    $arguments += @('--installer', (Join-Path $served $File), '--address', "https://localhost:8443/$File", '--published-at', $published)
    & python $helper offer @arguments @More --out (Join-Path $offers "$Name.json")
    if ($LASTEXITCODE -ne 0) { throw "no offer $Name" }
}

function ClearOffers { Get-ChildItem $offers -Filter '*.json' | Remove-Item }

function BatchLogon([string] $Line) {
    $given = Join-Path $scratch 'batch.inf'
    Set-Content $given @('[Unicode]', 'Unicode=yes', '[Version]', 'signature="$CHICAGO$"', 'Revision=1', '[Privilege Rights]', $Line) -Encoding Unicode
    & secedit.exe /configure /db (Join-Path $scratch 'batch.sdb') /cfg $given /areas USER_RIGHTS /overwrite /quiet | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "secedit could not set $Line" }
}

function Told([string] $Text) {
    $written = if (Test-Path $results) { Get-Content $results -Raw } else { '' }
    if ($Text) { $written -match [regex]::Escape($Text) } else { $written }
}

function UpdaterStarts { if (Test-Path $updaterLog) { @(Select-String -Path $updaterLog -Pattern ' updater \d+(\.\d+)+ ').Count } else { 0 } }
function UpdaterRunning { [bool](Get-Process -Name updater -ErrorAction SilentlyContinue | Where-Object { -not $_.Path -or $_.Path -eq (Join-Path $env:ProgramFiles "$product in Archicad\updater.exe") }) }

# Starts the task and waits until the updater's own run has ended, as its log and its process tell; a person may start it as well as an administrator.
function RunUpdater([scriptblock] $Start = { Start-ScheduledTask -TaskName $task -TaskPath '\' }) {
    $before = UpdaterStarts
    & $Start
    $until = (Get-Date).AddMinutes(15)
    do { Start-Sleep -Seconds 2 } while ((((UpdaterStarts) -eq $before) -or (UpdaterRunning)) -and (Get-Date) -lt $until)
    $info = Get-ScheduledTaskInfo -TaskName $task -TaskPath '\'
    $state = (Get-ScheduledTask -TaskName $task -TaskPath '\').State
    Assert (((UpdaterStarts) -gt $before) -and -not (UpdaterRunning)) "the updater ran to its end (the task: $state, last run $($info.LastRunTime), result $($info.LastTaskResult))"
}

function NewArchicad([int] $Version, [string] $AddOns) {
    $folder = Join-Path $graphisoft "Archicad $Version"
    New-Item -ItemType Directory -Force (Join-Path $folder $AddOns) | Out-Null
    Copy-Item "$env:SystemRoot\System32\PING.EXE" (Join-Path $folder 'Archicad.exe')
    Join-Path $folder $AddOns
}

function SignedCopy([string] $Program, [string] $Subject, [string] $Name) {
    $certificate = Get-ChildItem Cert:\LocalMachine\My | Where-Object Subject -eq $Subject | Select-Object -First 1
    if (-not $certificate) {
        $certificate = New-SelfSignedCertificate -Type CodeSigningCert -Subject $Subject -CertStoreLocation Cert:\LocalMachine\My
        $public = Join-Path $scratch "$Name.cer"
        Export-Certificate -Cert $certificate -FilePath $public | Out-Null
        Import-Certificate -FilePath $public -CertStoreLocation Cert:\LocalMachine\Root | Out-Null
    }
    $copy = Join-Path $served $Name
    Copy-Item $Program $copy
    $signed = Set-AuthenticodeSignature -FilePath $copy -Certificate $certificate -HashAlgorithm SHA256
    Assert ($signed.Status -eq 'Valid') "$Name is signed by $Subject"
    $copy
}

$built, $before = (VersionOf $Setup), (VersionOf $Older)
Assert ([Version] $before -lt [Version] $built) "the older build $before comes before $built"

Assert ((Install '/UPDATE') -eq 7) 'an update where nothing is installed ends with 7'
$addOns = NewArchicad 27 'Add-Ons'
$archicad = Join-Path (Split-Path $addOns) 'Archicad.exe'
Assert ((Install '/UPDATE') -eq 7) 'and beside an Archicad too'

& python $helper certificate --out $scratch
Import-Certificate -FilePath (Join-Path $scratch 'localhost.pem') -CertStoreLocation Cert:\LocalMachine\Root | Out-Null
$server = Start-Process python -ArgumentList $helper, 'serve', '--folder', $served, '--certificate', (Join-Path $scratch 'localhost.pem'), '--private-key', (Join-Path $scratch 'localhost.key'), '--port', '8443' -PassThru -WindowStyle Hidden

$older = SignedCopy $Older 'CN=Updater Test Publisher' 'older.exe'
$newer = SignedCopy $Setup 'CN=Updater Test Publisher' 'newer.exe'
SignedCopy $Setup 'CN=Someone Else' 'other.exe' | Out-Null
Copy-Item $Setup (Join-Path $served 'unsigned.exe')

Assert ((Install '/WORKSPACE=https://office.example.com' -Program $older) -eq 0) "the older build $before installs"
Assert ((InstalledVersion) -eq $before) 'and is the version installed'
Assert ((Install '/UPDATE' -Program $older) -eq 0) 'an update to the version that is installed ends with 0'
Assert ((Install '/UPDATE', '/WORKSPACE=https://other.example.com') -eq 7) 'an update keeps the workspace address, so /WORKSPACE is refused'
$publisher = (Get-ItemProperty 'HKLM:\SOFTWARE\WorkspacePanel').Publisher
Assert ($publisher -eq 'CN=Updater Test Publisher') 'the installation remembers who signed its installer'

$scheduled = Get-ScheduledTask -TaskName $task -TaskPath '\'
Assert ($scheduled.Principal.UserId -eq 'SYSTEM' -and $scheduled.Principal.RunLevel -eq 'Highest') 'the updater is a task that runs as SYSTEM'
Assert ($scheduled.Actions[0].Execute.Trim('"') -eq (Join-Path $env:ProgramFiles "$product in Archicad\updater.exe")) 'it runs the updater the installation brought'
$kinds = @($scheduled.Triggers | ForEach-Object { $_.CimClass.CimClassName })
Assert (($kinds -contains 'MSFT_TaskBootTrigger') -and ($kinds -contains 'MSFT_TaskTimeTrigger')) 'at start-up and on a schedule'
Assert ((@($scheduled.Triggers | Where-Object { $_.Repetition.Interval -eq 'PT1H' })).Count -eq 1) 'every hour'
$service = New-Object -ComObject Schedule.Service
$service.Connect()
$descriptor = $service.GetFolder('\').GetTask($task).GetSecurityDescriptor(4)
Assert ($descriptor -match '\(A;;[^;]*;;;AU\)') "every signed-in person may start it: $descriptor"
$offersRules = (Get-Acl $offers).Access | Where-Object { $_.IdentityReference -match 'Users$' }
Assert (@($offersRules | Where-Object { $_.FileSystemRights -match 'CreateFiles' }).Count -ge 1) 'everyone may leave an offer'
Assert (-not ((Get-Acl $updater).Access | Where-Object { $_.IdentityReference -match 'Users$' -and $_.FileSystemRights -match 'Write|Modify|FullControl' })) 'but only the updater writes its own folder'

Offer 'person' $built 'newer.exe'
New-Item -ItemType Directory -Force $policy | Out-Null
foreach ($setting in 'off', 'notify') {
    New-ItemProperty $policy -Name Updates -Value $setting -PropertyType String -Force | Out-Null
    RunUpdater
    Assert ((Said "IT set updates to $setting") -and (InstalledVersion) -eq $before) "with Updates=$setting nothing is installed"
}
Remove-ItemProperty $policy -Name Updates
New-ItemProperty $policy -Name UpdateDelayDays -Value 30 -PropertyType DWord -Force | Out-Null
RunUpdater
Assert ((Said "$built comes to this computer from") -and (InstalledVersion) -eq $before) 'a release waits the days IT set'
Remove-Item $policy -Recurse
Assert ((Outcomes).Count -eq 0) 'and none of it was an outcome'

ClearOffers
Offer 'withdrawn' $built 'newer.exe'
Offer 'withdrawing' $before 'older.exe' @('--withdrawn', $built)
RunUpdater
Assert ((Said "Withdrawn: $built") -and (Said "Not later than the installed $before")) 'a withdrawn release and the installed version are passed over'

ClearOffers
& python $helper key --out (Join-Path $scratch 'stranger')
Offer 'stranger' $built 'newer.exe' -Key (Join-Path $scratch 'stranger\release.key')
RunUpdater
Assert ((Said 'A release was refused: the signature does not hold') -and (Outcomes).Count -eq 0) 'a release signed with another key is refused'

$tampered, $foreign, $unsigned = "$built.900", "$built.901", "$built.902"
ClearOffers
Offer 'tampered' $tampered 'newer.exe' @('--sha256', ('0' * 64))
RunUpdater
Assert ((Outcomes)[-1].outcome -eq 'failed' -and (Outcomes)[-1].reason -eq 'checksum') 'an installer other than the release says is refused'
ClearOffers
Offer 'foreign' $foreign 'other.exe'
RunUpdater
Assert ((Outcomes)[-1].version -eq $foreign -and (Outcomes)[-1].reason -eq 'publisher') 'and so is one signed by another publisher'
ClearOffers
Offer 'unsigned' $unsigned 'unsigned.exe'
RunUpdater
Assert ((Outcomes)[-1].version -eq $unsigned -and (Outcomes)[-1].reason -eq 'publisher') 'and one signed by nobody, once the installed one was signed'
ClearOffers
Offer 'again' $foreign 'other.exe'
RunUpdater
Assert ((Said "$foreign is tried again from") -and (Outcomes).Count -eq 3) 'a refused release waits before it is tried again'
Assert (-not (Get-ChildItem (Join-Path $updater 'Downloads') -File)) 'and nothing refused is kept'
Assert ((InstalledVersion) -eq $before) 'none of them was installed'

ClearOffers
Offer 'person' $built 'newer.exe'
$running = Start-Process $archicad -ArgumentList '-n', '900', '127.0.0.1' -PassThru -WindowStyle Hidden
RunUpdater
Assert ((Outcomes)[-1].version -eq $built -and (Outcomes)[-1].outcome -eq 'staged') 'while Archicad is open the release waits, downloaded'
Assert ((InstalledVersion) -eq $before) 'and nothing is installed'
Stop-Process $running -Force
$running.WaitForExit()

$name = 'updatertest'
$password = [Convert]::ToBase64String((1..18 | ForEach-Object { Get-Random -Maximum 256 })) + 'a1!'
$secure = ConvertTo-SecureString $password -AsPlainText -Force
New-LocalUser -Name $name -Password $secure -AccountNeverExpires | Out-Null
$rights = Join-Path $scratch 'rights.inf'
& secedit.exe /export /cfg $rights /areas USER_RIGHTS /quiet | Out-Null
$batchLogon = @(Select-String -Path $rights -Pattern '^SeBatchLogonRight\s*=' | ForEach-Object Line)[0]
if (-not $batchLogon) { $batchLogon = 'SeBatchLogonRight =' }
BatchLogon ($batchLogon.TrimEnd() + $(if ($batchLogon.Trim().EndsWith('=')) { ' ' } else { ',' }) + '*' + (Get-LocalUser -Name $name).SID.Value)
$own = Join-Path $env:SystemDrive 'updater-test-person'
New-Item -ItemType Directory -Force $own | Out-Null
$granted = Get-Acl $own
$granted.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($name, 'Modify', 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
Set-Acl $own $granted
$results, $said, $handed = (Join-Path $own 'results.txt'), (Join-Path $own 'said.txt'), (Join-Path $own 'offer.json')
$asPerson = @"
`$ErrorActionPreference = 'Continue'
Copy-Item '$handed' '$(Join-Path $offers "$name.json")'
'offer=' + (Test-Path '$(Join-Path $offers "$name.json")') | Out-File '$results'
`$(try { Set-Content '$(Join-Path $updater 'outcomes.jsonl')' 'forged' -ErrorAction Stop; 'forged=True' } catch { 'forged=False' }) | Out-File '$results' -Append
`$said = & schtasks.exe /Run /TN '\$task' 2>&1
'started=' + (`$LASTEXITCODE -eq 0) + ' ' + (`$said -join ' ') | Out-File '$results' -Append
"@
Copy-Item (Join-Path $offers 'person.json') $handed
Remove-Item (Join-Path $offers 'person.json')
$script = Join-Path $own 'person.ps1'
Set-Content $script $asPerson -Encoding UTF8
$personTask = 'updater-test-person'
try {
    RunUpdater {
        $action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$script`" > `"$said`" 2>&1"
        Register-ScheduledTask -TaskName $personTask -TaskPath '\' -Action $action -User $name -Password $password -RunLevel Limited | Out-Null
        Start-ScheduledTask -TaskName $personTask -TaskPath '\'
        $until = (Get-Date).AddMinutes(3)
        while (-not (Told 'started=') -and (Get-Date) -lt $until) { Start-Sleep -Seconds 1 }
        $ran = Get-ScheduledTaskInfo -TaskName $personTask -TaskPath '\'
        Assert (Told 'started=True') ("the standard user's task started the updater (its result 0x{0:X8}, it wrote: {1}, and said: {2})" -f $ran.LastTaskResult, (Told ''), $(if (Test-Path $said) { Get-Content $said -Raw } else { 'nothing' }))
    }
    $told = Get-Content $results -Raw
} finally {
    Unregister-ScheduledTask -TaskName $personTask -TaskPath '\' -Confirm:$false -ErrorAction SilentlyContinue
    BatchLogon $batchLogon
    Remove-LocalUser -Name $name
    Remove-Item $own -Recurse
}
Assert ($told -match 'offer=True') 'a standard user may leave an offer'
Assert ($told -match 'forged=False') 'but may not write what the updater tells'
Assert ($told -match 'started=True') 'and may start the updater'
Assert ((InstalledVersion) -eq $built) "with Archicad closed the updater installed $built"
Assert ((Outcomes)[-1].version -eq $built -and (Outcomes)[-1].outcome -eq 'installed') 'and wrote that it did'
Assert ((Get-Item (Join-Path $env:ProgramFiles "$product in Archicad\updater.exe")).VersionInfo.FileVersion -eq $built) 'the new updater took the place of the old one'
$workspace = (Get-Content (Join-Path $addOns 'WorkspacePanel\installation.json') -Raw | ConvertFrom-Json).workspaceUrl
Assert ($workspace -eq 'https://office.example.com') 'and the workspace address stayed'
Assert ((Get-ScheduledTask -TaskName $task -TaskPath '\').State -eq 'Ready') 'and the task is in place for the next one'
Assert (-not (Get-ChildItem (Join-Path $updater 'Downloads') -File)) 'and the installer it ran is gone'

$remover = (Get-ItemProperty $uninstallKey).UninstallString.Split('"')[1]
Assert ((Start-Process $remover -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=`"$log`"" -Wait -PassThru).ExitCode -eq 0) 'the removal ends with 0'
Assert (-not (Get-ScheduledTask -TaskName $task -TaskPath '\' -ErrorAction SilentlyContinue)) 'and takes the updater away'
Assert (-not (Test-Path $data)) 'with its folders'
Assert (-not (Test-Path 'HKLM:\SOFTWARE\WorkspacePanel')) 'and the publisher it held installers to'

Stop-Process $server -Force
Remove-Item $graphisoft -Recurse -Force
Write-Host 'updater: passed'
