<#
Downloads the file server program, checks it, connects this server and has Windows start the program with it.

  .\install.ps1                                                    asks for the folders and the code
  .\install.ps1 -Code CODE -Folder 'Projekte=D:\Projekte'          asks nothing

On a server that is connected already it renews the program and asks nothing.
-Account OFFICE\name lets the service sign in as that account, for folders on another machine; its password is asked for.
#>
param(
    [string] $Code,
    [string[]] $Folder = @(),
    [string[]] $Saves = @(),
    [string] $Workspace,
    [string] $Account,
    [securestring] $Password
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$version = '@VERSION@'
$address = '@ADDRESS@'
$file = '@WINDOWS_FILE@'
$expected = '@WINDOWS_SHA256@'

$words = @{
    administrator   = 'Open PowerShell as administrator and paste the line again.'
    downloading     = 'Downloading'
    otherFile       = 'The downloaded file is not the one that was published. Nothing was installed.'
    whichFolders    = 'Which folders are to be visible? For example D:\Projects or Projects=\\server\Projects'
    folderOrDone    = 'Folder (empty: done)'
    noSuchFolder    = 'There is no such folder here.'
    passwordOf      = 'Password of'
    notConnected    = 'The server could not be connected. Nothing was installed.'
    notInstalled    = 'The program could not be installed.'
}
if ((Get-UICulture).TwoLetterISOLanguageName -eq 'de') {
    $words = @{
        administrator   = 'Starten Sie PowerShell als Administrator, und geben Sie die Zeile dort noch einmal ein.'
        downloading     = 'Lade'
        otherFile       = 'Die geladene Datei ist nicht die, die dort liegen soll. Nichts wurde installiert.'
        whichFolders    = 'Welche Ordner sollen sichtbar sein? Zum Beispiel D:\Projekte oder Projekte=\\server\Projekte'
        folderOrDone    = 'Ordner (leer: fertig)'
        noSuchFolder    = 'Diesen Ordner gibt es hier nicht.'
        passwordOf      = 'Kennwort von'
        notConnected    = 'Der Server wurde nicht verbunden. Nichts wurde installiert.'
        notInstalled    = 'Das Programm wurde nicht installiert.'
    }
}

function Read-Folders {
    Write-Host $words.whichFolders
    $chosen = @()
    while ($true) {
        $answer = (Read-Host $words.folderOrDone).Trim()
        if (-not $answer) { if ($chosen.Count) { return $chosen } else { continue } }
        if ((Test-Path -LiteralPath $answer -PathType Container) -or (Test-Path -LiteralPath ($answer -replace '^[^\\/=]+=', '') -PathType Container)) { $chosen += $answer }
        else { Write-Host $words.noSuchFolder }
    }
}

function Connect-Server([string] $program, [string] $code, [string[]] $folders) {
    $arguments = @('connect', '--code', $code)
    foreach ($one in $folders) { $arguments += @('--folder', $one) }
    foreach ($one in $Saves) { $arguments += @('--saves', $one) }
    if ($Workspace) { $arguments += @('--workspace', $Workspace) }
    & $program @arguments | Out-Host
    return $LASTEXITCODE -eq 0
}

$me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw $words.administrator }
if ($Account -and -not $Password) { $Password = Read-Host "$($words.passwordOf) $Account" -AsSecureString }

$work = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
New-Item -ItemType Directory $work | Out-Null
try {
    $program = Join-Path $work 'file-server.exe'
    Write-Host "$($words.downloading) file-server $version"
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $client = New-Object Net.WebClient
    if ($client.Proxy) { $client.Proxy.Credentials = [Net.CredentialCache]::DefaultCredentials }
    $client.DownloadFile("$address/$file", $program)
    if ((Get-FileHash $program -Algorithm SHA256).Hash -ne $expected) { throw $words.otherFile }

    $env:FILE_SERVER_INSTALLS_NEXT = 'yes'
    if ($Code) {
        if (-not (Connect-Server $program $Code $Folder)) { throw $words.notConnected }
    } else {
        & $program status --json | Out-Null
        # 0 connected, 4 connected but the service does not run, 5 the workspace cannot be reached now, 3 not connected.
        if ($LASTEXITCODE -notin 0, 3, 4, 5) { throw $words.notConnected }
        if ($LASTEXITCODE -eq 3) {
            if (-not $Folder -and (& $program folders list --json | Out-String).Trim() -eq '[]') { $Folder = Read-Folders }
            $connected = $false
            foreach ($try in 1..3) {
                if (-not $connected) { $connected = Connect-Server $program (Read-Host 'Code') $Folder }
            }
            if (-not $connected) { throw $words.notConnected }
        }
    }

    $install = @('install')
    if ($Account) {
        $install += @('--account', $Account)
        $env:FILE_SERVER_PASSWORD = (New-Object Management.Automation.PSCredential($Account, $Password)).GetNetworkCredential().Password
    }
    & $program @install
    if ($LASTEXITCODE -ne 0) { throw $words.notInstalled }
} finally {
    Remove-Item Env:FILE_SERVER_INSTALLS_NEXT -ErrorAction SilentlyContinue
    Remove-Item Env:FILE_SERVER_PASSWORD -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
