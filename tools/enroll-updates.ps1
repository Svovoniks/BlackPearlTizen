#Requires -Version 7.0
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{32}$')][string]$TvId,
    [Parameter(Mandatory)][ipaddress]$Address,
    [Parameter(Mandatory)][uri]$Feed,
    [Parameter(Mandatory)][string]$PublicKey,
    [ValidatePattern('^[a-zA-Z0-9_-]{1,32}$')][string]$Channel = 'private',
    [string]$Sdb = 'sdb',
    [string]$Tizen = 'tizen'
)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Private enrollment needs the Windows PC running BlackPearl.' }
if ($Address.IPAddressToString -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)') { throw 'Use the TV home IPv4 address.' }
if (-not $Feed.IsAbsoluteUri -or $Feed.UserInfo -or $Feed.Fragment -or
    ($Feed.Scheme -ne 'https' -and -not ($Feed.IsFile -and -not $Feed.Host -and -not $Feed.IsUnc))) {
    throw 'Use a direct HTTPS URL or a local file URI for manifest.json.'
}
$key = Get-Content -LiteralPath $PublicKey -Raw
if ($key -notmatch '-----BEGIN PUBLIC KEY-----' -or $key -match 'PRIVATE KEY') { throw 'Only supply the release public key.' }
$rsa = [Security.Cryptography.RSA]::Create()
try {
    $rsa.ImportFromPem($key)
    if ($rsa.KeySize -lt 2048) { throw 'Use a release key of at least 2048 bits.' }
    $key = $rsa.ExportSubjectPublicKeyInfoPem()
} finally { $rsa.Dispose() }
$root = Join-Path $env:LOCALAPPDATA BlackPearlTV
New-Item -ItemType Directory -Force -Path $root | Out-Null
$file = Join-Path $root ($TvId.ToLowerInvariant() + '.json')
$settings = @{
    address = $Address.IPAddressToString
    feed = $Feed.AbsoluteUri
    channel = $Channel
    publicKey = $key
    sdb = (Get-Command $Sdb -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
    tizen = (Get-Command $Tizen -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
}
$settings | ConvertTo-Json | Set-Content -LiteralPath "$file.tmp" -Encoding utf8NoBOM
Move-Item -LiteralPath "$file.tmp" -Destination $file -Force
Write-Output "Enrolled. In BlackPearl choose Check for TV update. Remove $file to disable."
