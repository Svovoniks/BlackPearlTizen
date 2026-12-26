#Requires -Version 7.0
param(
    [Parameter(Mandatory)][string]$Profile,
    [string]$Tizen = 'tizen'
)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    & npm run build
    if ($LASTEXITCODE) { throw 'Build failed' }
    $version = (Get-Content package.json -Raw | ConvertFrom-Json).version
    $destination = Join-Path $PWD "artifacts/BlackPearl-$version.wgt"
    if (Test-Path $destination) { throw "Already packaged $version. Choose a higher version." }
    $stage = Join-Path $PWD ("artifacts/stage-" + [guid]::NewGuid())
    Copy-Item -Recurse dist $stage
    try {
        & $Tizen package -t wgt -s $Profile -- $stage
        if ($LASTEXITCODE) { throw 'Tizen signing failed' }
        $widget = @(Get-ChildItem $stage -Filter *.wgt)
        if ($widget.Count -ne 1) { throw 'Expected one signed widget' }
        Move-Item -LiteralPath $widget[0].FullName -Destination $destination
        Write-Output "Signed package saved in $destination"
    } finally { Remove-Item -LiteralPath $stage -Recurse -Force }
} finally { Pop-Location }
