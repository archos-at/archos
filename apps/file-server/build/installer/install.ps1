<#
  .\install.ps1 -Code CODE -Workspace ADDRESS                     opens the setup, or asks for the folders where there is no screen
  .\install.ps1 -Code CODE -Folder 'Projekte=D:\Projekte'         asks nothing

-Saves NAME allows new files in a folder, -Hide NAME never shows folders of that name.
-Account OFFICE\name lets the service sign in as that account, for folders on another machine; its password is asked for.
Without -Code on a connected server it renews the program.
#>
param(
    [string] $Code,
    [string] $Workspace,
    [string[]] $Folder = @(),
    [string[]] $Saves = @(),
    [string[]] $Hide = @(),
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
    passwordOf      = 'Password of'
    notConnected    = 'The server could not be connected. Nothing was installed.'
    notInstalled    = 'The program could not be installed.'
}
if ((Get-UICulture).TwoLetterISOLanguageName -eq 'de') {
    $words = @{
        administrator   = 'Starten Sie PowerShell als Administrator, und geben Sie die Zeile dort noch einmal ein.'
        downloading     = 'Lade'
        otherFile       = 'Die geladene Datei ist nicht die, die dort liegen soll. Nichts wurde installiert.'
        passwordOf      = 'Kennwort von'
        notConnected    = 'Der Server wurde nicht verbunden. Nichts wurde installiert.'
        notInstalled    = 'Das Programm wurde nicht installiert.'
    }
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

    $connects = [bool] $Code
    if (-not $connects) {
        & $program status --json | Out-Null
        # 0 connected, 4 connected but the service does not run, 5 the workspace cannot be reached now, 3 not connected.
        if ($LASTEXITCODE -notin 0, 3, 4, 5) { throw $words.notConnected }
        $connects = $LASTEXITCODE -eq 3
    }
    if ($connects) {
        $given = @()
        if ($Code) { $given += @('--code', $Code) }
        if ($Workspace) { $given += @('--workspace', $Workspace) }
        # Neither Server Core nor a remote session can show a window.
        $screen = [Environment]::UserInteractive -and -not $env:SSH_CONNECTION -and (Test-Path "$env:SystemRoot\explorer.exe")
        if ($screen -and -not $Folder -and -not $Account) {
            & $program setup @given
            if ($LASTEXITCODE -ne 0) { throw $words.notInstalled }
            return
        }
        # Windows PowerShell quotes a value with a space, and a backslash before that quote would swallow it.
        foreach ($one in $Folder) { $given += @('--folder', ($one -replace '(\s.*\\)$', '$1\')) }
        foreach ($one in $Saves) { $given += @('--saves', $one) }
        foreach ($one in $Hide) { $given += @('--hide', $one) }
        $env:FILE_SERVER_INSTALLS_NEXT = 'yes'
        & $program connect @given
        if ($LASTEXITCODE -ne 0) { throw $words.notConnected }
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
