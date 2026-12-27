param([Parameter(Mandatory, ValueFromRemainingArguments)] [string[]] $Files)

$ErrorActionPreference = 'Stop'
$signtool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" |
    Sort-Object { [version] $_.Directory.Parent.Name } | Select-Object -Last 1
& $signtool.FullName sign /sha1 $env:SIGNING_THUMBPRINT /fd SHA256 /td SHA256 /tr http://timestamp.digicert.com @Files
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
