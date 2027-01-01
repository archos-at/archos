/** For Windows PowerShell 5.1. Every value arrives as an environment variable: nothing a person typed is part of a script. */
const COMMON = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$registry = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\' + $env:FS_TITLE
$menu = Join-Path ([Environment]::GetFolderPath('CommonPrograms')) ($env:FS_TITLE + '.lnk')
$programs = Split-Path -Parent $env:FS_PROGRAM

function Get-ServiceProcess {
  $folders = @(($programs + '\'), ($env:FS_DATA + '\'))
  Get-CimInstance Win32_Process | Where-Object {
    $path = $_.ExecutablePath
    $path -and ($folders | Where-Object { $path.StartsWith($_, 'OrdinalIgnoreCase') }) -and $_.CommandLine -match '\s"?(supervise|run)"?(\s|$)'
  }
}

function Stop-Service-Processes {
  $task = Get-ScheduledTask -TaskName $env:FS_TITLE -ErrorAction SilentlyContinue
  if ($task) {
    $task | Disable-ScheduledTask | Out-Null
    $task | Stop-ScheduledTask
  }
  foreach ($try in 1..40) {
    $running = @(Get-ServiceProcess)
    if ($running.Count -eq 0) { return }
    $running | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Milliseconds 500
  }
  throw 'The running program did not end.'
}
`

const STOP = `${COMMON}
Stop-Service-Processes
`

const RESUME = `${COMMON}${String.raw`
$task = Get-ScheduledTask -TaskName $env:FS_TITLE -ErrorAction SilentlyContinue
if ($task) {
  $task | Enable-ScheduledTask | Out-Null
  $task | Start-ScheduledTask
}
`}`

const INSTALL = `${COMMON}${String.raw`
$system = 'S-1-5-18'
$administrators = 'S-1-5-32-544'
$sid = $null
$before = Get-ScheduledTask -TaskName $env:FS_TITLE -ErrorAction SilentlyContinue
# Its password is not known here, so a task under an account of the office stays as it is.
$keeps = -not $env:FS_ACCOUNT -and $before -and $before.Principal.LogonType -eq 'Password'
$account = if ($keeps) { $before.Principal.UserId } else { $env:FS_ACCOUNT }

if ($account) {
  try {
    $sid = if ($account -like 'S-1-*') { $account } else { (New-Object Security.Principal.NTAccount($account)).Translate([Security.Principal.SecurityIdentifier]).Value }
  } catch { [Console]::Error.WriteLine('account'); exit 3 }
}

$list = New-Object Security.AccessControl.DirectorySecurity
$list.SetAccessRuleProtection($true, $false)
$list.SetOwner((New-Object Security.Principal.SecurityIdentifier($administrators)))
$allowed = @{ $system = 'FullControl'; $administrators = 'FullControl' }
if ($sid) { $allowed[$sid] = 'Modify' }
foreach ($who in $allowed.Keys) {
  $reader = New-Object Security.Principal.SecurityIdentifier($who)
  $list.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($reader, $allowed[$who], 'ContainerInherit, ObjectInherit', 'None', 'Allow')))
}
New-Item -ItemType Directory -Force $env:FS_DATA | Out-Null
[IO.Directory]::SetAccessControl($env:FS_DATA, $list)
# .NET leaves what is in the folder already as it was; icacls hands the list down, so another account can open what the one before it wrote.
& (Join-Path ([Environment]::SystemDirectory) 'icacls.exe') $env:FS_DATA /grant "*$($system):(OI)(CI)F" | Out-Null
if ($LASTEXITCODE -ne 0) { throw ('icacls answered ' + $LASTEXITCODE) }

if ($sid -and -not $keeps) {
  $secedit = Join-Path ([Environment]::SystemDirectory) 'secedit.exe'
  $work = Join-Path $env:FS_DATA ([guid]::NewGuid().ToString())
  New-Item -ItemType Directory $work | Out-Null
  try {
    & $secedit /export /cfg (Join-Path $work 'now.inf') /areas USER_RIGHTS /quiet | Out-Null
    $line = Get-Content (Join-Path $work 'now.inf') | Where-Object { $_ -like 'SeBatchLogonRight*' } | Select-Object -First 1
    if (-not $line) { $line = 'SeBatchLogonRight = *S-1-5-32-544' }
    if ($line -notmatch [regex]::Escape($sid)) {
      @('[Unicode]', 'Unicode=yes', '[Version]', 'signature="$CHICAGO$"', 'Revision=1', '[Privilege Rights]', ($line + ',*' + $sid)) |
        Set-Content -Encoding Unicode (Join-Path $work 'next.inf')
      & $secedit /configure /db (Join-Path $work 'rights.sdb') /cfg (Join-Path $work 'next.inf') /areas USER_RIGHTS /quiet | Out-Null
      if ($LASTEXITCODE -ne 0) { throw ('secedit answered ' + $LASTEXITCODE) }
    }
  } finally { Remove-Item -Recurse -Force $work }
}

$task = @{ TaskName = $env:FS_TITLE; Xml = $env:FS_TASK; Force = $true }
if ($keeps) { $before | Enable-ScheduledTask | Out-Null }
elseif ($sid) {
  try { Register-ScheduledTask @task -User $env:FS_ACCOUNT -Password $env:FS_PASSWORD | Out-Null }
  catch { [Console]::Error.WriteLine($_.Exception.Message); exit 3 }
} else { Register-ScheduledTask @task | Out-Null }

New-Item -Force $registry | Out-Null
$program = '"' + $env:FS_PROGRAM + '"'
$values = @{
  DisplayName = $env:FS_TITLE
  DisplayVersion = $env:FS_VERSION
  Publisher = $env:FS_PUBLISHER
  URLInfoAbout = $env:FS_WEBSITE
  DisplayIcon = $env:FS_PROGRAM
  InstallLocation = $programs
  UninstallString = $program + ' uninstall'
  QuietUninstallString = $program + ' uninstall --yes'
}
foreach ($name in $values.Keys) { New-ItemProperty -Path $registry -Name $name -Value $values[$name] -Force | Out-Null }
$size = [int]((Get-Item $env:FS_PROGRAM).Length / 1KB)
foreach ($number in @(@('NoModify', 1), @('NoRepair', 1), @('EstimatedSize', $size))) {
  New-ItemProperty -Path $registry -Name $number[0] -Value $number[1] -PropertyType DWord -Force | Out-Null
}

$link = (New-Object -ComObject WScript.Shell).CreateShortcut($menu)
$link.TargetPath = $env:FS_PROGRAM
$link.WorkingDirectory = $programs
$link.Save()

Start-ScheduledTask -TaskName $env:FS_TITLE
foreach ($try in 1..60) {
  if (@(Get-ServiceProcess).Count -ge 2) { exit 0 }
  Start-Sleep -Milliseconds 500
}
throw ('The task was registered but the program does not run. Last result: ' + (Get-ScheduledTaskInfo -TaskName $env:FS_TITLE).LastTaskResult)
`}`

const REMOVE = `${COMMON}${String.raw`
Stop-Service-Processes
Get-ScheduledTask -TaskName $env:FS_TITLE -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false
Remove-Item -Recurse -Force $registry -ErrorAction SilentlyContinue
Remove-Item -Force $menu -ErrorAction SilentlyContinue
if (Test-Path -LiteralPath $env:FS_DATA) { Remove-Item -LiteralPath $env:FS_DATA -Recurse -Force }
`}`

/** A program cannot delete itself while it runs: this waits until it has ended, in a console of its own, without which PowerShell ends at once. */
const REMOVE_PROGRAM = String.raw`
$programs = Split-Path -Parent $env:FS_PROGRAM
foreach ($try in 1..240) {
  Remove-Item -LiteralPath $programs -Recurse -Force -ErrorAction SilentlyContinue
  if (-not (Test-Path -LiteralPath $programs)) { break }
  Start-Sleep -Milliseconds 500
}
$above = Split-Path -Parent $programs
if ((Split-Path -Leaf $above) -eq $env:FS_PRODUCT -and (Test-Path -LiteralPath $above) -and -not (Get-ChildItem -Force -LiteralPath $above)) { Remove-Item -LiteralPath $above -Force }
`

const SWEEP = String.raw`
$ErrorActionPreference = 'Stop'
$script = '${Buffer.from(REMOVE_PROGRAM, 'utf16le').toString('base64')}'
$shell = Join-Path ([Environment]::SystemDirectory) 'WindowsPowerShell\v1.0\powershell.exe'
Start-Process -FilePath $shell -WindowStyle Hidden -WorkingDirectory ([Environment]::SystemDirectory) -ArgumentList '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $script
`

/** Whatever goes wrong here leaves the word unsaid. */
const WHOSE = String.raw`
$ErrorActionPreference = 'Stop'
$list = Get-Acl -LiteralPath $env:FS_DATA
$owner = $list.GetOwner([Security.Principal.SecurityIdentifier]).Value
if ($list.AreAccessRulesProtected -and $owner -in 'S-1-5-18', 'S-1-5-32-544') { 'closed' }
`

const ELEVATE = String.raw`
$ErrorActionPreference = 'Stop'
try { $started = Start-Process -FilePath $env:FS_PROGRAM -ArgumentList $env:FS_ARGUMENTS -Verb RunAs -Wait -PassThru } catch { exit 223 }
exit $started.ExitCode
`

const START = String.raw`
$ErrorActionPreference = 'Stop'
try { Start-Process -FilePath $env:FS_PROGRAM -ArgumentList $env:FS_ARGUMENTS -Verb RunAs -WindowStyle $env:FS_WINDOW } catch { exit 223 }
`

export const WINDOWS_SCRIPTS = { stop: STOP, resume: RESUME, install: INSTALL, remove: REMOVE, removeProgram: REMOVE_PROGRAM, sweep: SWEEP, whose: WHOSE, elevate: ELEVATE, start: START } as const
