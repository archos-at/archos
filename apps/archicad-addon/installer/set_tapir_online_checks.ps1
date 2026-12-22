param([string] $Documents = [Environment]::GetFolderPath('MyDocuments'))

$ErrorActionPreference = 'Stop'
$folder = Join-Path $Documents 'Tapir'
$path = Join-Path $folder 'config.json'

if (Test-Path -LiteralPath $path) {
    $config = [IO.File]::ReadAllText($path) | ConvertFrom-Json
    if ($config -isnot [pscustomobject]) { throw "$path does not hold a JSON object" }
    $config | Add-Member -NotePropertyName onlineChecks -NotePropertyValue 'onRequest' -Force
} else {
    New-Item -ItemType Directory -Force -Path $folder | Out-Null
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

$json = ConvertTo-Json -InputObject $config -Depth 20
[IO.File]::WriteAllText($path, $json, (New-Object Text.UTF8Encoding $false))
