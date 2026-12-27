param([string] $Documents = [Environment]::GetFolderPath('MyDocuments'), [switch] $Restore)

$ErrorActionPreference = 'Stop'
$folder = Join-Path $Documents 'Tapir'
$path = Join-Path $folder 'config.json'
$memory = 'HKCU:\Software\WorkspacePanel'
$before = (Get-ItemProperty $memory -ErrorAction SilentlyContinue).OnlineChecksBefore

function Read-Config {
    $config = [IO.File]::ReadAllText($path) | ConvertFrom-Json
    if ($config -isnot [pscustomobject]) { throw "$path does not hold a JSON object" }
    $config
}

function Write-Config($config) {
    [IO.File]::WriteAllText($path, (ConvertTo-Json -InputObject $config -Depth 20), (New-Object Text.UTF8Encoding $false))
}

if ($Restore) {
    if ($null -eq $before) { exit 0 }
    if (Test-Path -LiteralPath $path) {
        $config = Read-Config
        if ($before -eq 'no file' -and (Get-FileHash -LiteralPath $path).Hash -eq (Get-ItemProperty $memory).Written) {
            Remove-Item -LiteralPath $path
            if (-not (Get-ChildItem -LiteralPath $folder -Force)) { Remove-Item -LiteralPath $folder }
        } elseif ($before -eq 'no setting' -and $config.onlineChecks -eq 'onRequest') {
            $config.PSObject.Properties.Remove('onlineChecks')
            Write-Config $config
        } elseif ($before -notin 'no file', 'no setting' -and $config.onlineChecks -eq 'onRequest') {
            $config.onlineChecks = $before
            Write-Config $config
        }
    }
    Remove-Item $memory -Recurse
    exit 0
}

if (Test-Path -LiteralPath $path) {
    $config = Read-Config
    $found = if ($config.PSObject.Properties['onlineChecks']) { [string] $config.onlineChecks } else { 'no setting' }
    $config | Add-Member -NotePropertyName onlineChecks -NotePropertyValue 'onRequest' -Force
} else {
    New-Item -ItemType Directory -Force -Path $folder | Out-Null
    $found = 'no file'
    $config = [ordered]@{
        repositories = @([ordered]@{
            displayName = 'Tapir'
            repoOwner = 'ENZYME-APD'
            repoName = 'tapir-archicad-automation'
            relativeLoc = 'builtin-scripts'
            token = ''
            excludeFromDownloadPattern = ''
        })
        localFolders = @()
        askUpdatingAddOnBeforeEachExecution = $false
        uvLocation = ''
        pythonLocation = ''
        onlineChecks = 'onRequest'
    }
}

Write-Config $config
if ($null -eq $before) {
    New-Item $memory -Force | Out-Null
    Set-ItemProperty $memory OnlineChecksBefore $found
    Set-ItemProperty $memory Written (Get-FileHash -LiteralPath $path).Hash
}
