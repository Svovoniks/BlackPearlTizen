#Requires -Version 5.1
[CmdletBinding(DefaultParameterSetName='BuiltIn')]
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{32}$')][string]$TvId,
    [Parameter(Mandatory)][ipaddress]$Address,
    [Parameter(Mandatory, ParameterSetName='BuiltIn')][string]$Bundle,
    [Parameter(Mandatory, ParameterSetName='Sdk')][uri]$Feed,
    [Parameter(Mandatory, ParameterSetName='Sdk')][string]$PublicKey,
    [Parameter(ParameterSetName='Sdk')][ValidatePattern('^[a-zA-Z0-9_-]{1,32}$')][string]$Channel = 'private',
    [Parameter(ParameterSetName='Sdk')][string]$Sdb = 'sdb',
    [Parameter(ParameterSetName='Sdk')][string]$Tizen = 'tizen'
)
$ErrorActionPreference = 'Stop'
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) { throw 'Enroll on the Windows PC running BlackPearl.' }
if ($Address.IPAddressToString -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)') { throw 'Use the TV home IPv4 address.' }
$settings = @{ address = $Address.IPAddressToString }
if ($PSCmdlet.ParameterSetName -eq 'BuiltIn') {
    try {
        $profileData = Get-Content -LiteralPath $Bundle -Raw -Encoding UTF8 | ConvertFrom-Json
        $Feed = [uri]$profileData.feed
        $key = [string]$profileData.publicKey
        $readKey = [string]$profileData.feedKey
        if ($Feed.Scheme -ne 'https' -or [Convert]::FromBase64String($readKey).Length -ne 32) { throw }
    } catch { throw 'Expected a private BlackPearlTV enrollment bundle.' }
    $settings.transport = 'builtin'
    $settings.feedKey = $readKey
} else {
    if ($PSVersionTable.PSVersion.Major -lt 7) { throw 'Legacy SDK enrollment requires PowerShell 7.' }
    $key = Get-Content -LiteralPath $PublicKey -Raw
    if ($key -match "PRIVATE KEY") { throw "Only supply the release public key." }
    $rsa = [Security.Cryptography.RSA]::Create()
    try {
        $rsa.ImportFromPem($key)
        if ($rsa.KeySize -lt 2048) { throw 'Use a release key of at least 2048 bits.' }
        $key = $rsa.ExportSubjectPublicKeyInfoPem()
    } finally { $rsa.Dispose() }
    $settings.sdb = (Get-Command $Sdb -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
    $settings.tizen = (Get-Command $Tizen -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
}
if (-not $Feed.IsAbsoluteUri -or $Feed.UserInfo -or $Feed.Fragment -or
    ($Feed.Scheme -ne 'https' -and -not ($Feed.IsFile -and -not $Feed.Host -and -not $Feed.IsUnc))) {
    throw 'Use a direct HTTPS URL or a local file URI for manifest.json.'
}
if ($key -cnotmatch '\A-----BEGIN PUBLIC KEY-----\s+[a-zA-Z0-9+/=\s]+\s+-----END PUBLIC KEY-----\s*\z') {
    throw 'Only supply the release public key.'
}
$settings.feed = $Feed.AbsoluteUri
$settings.channel = $Channel
$settings.publicKey = $key
$root = Join-Path $env:LOCALAPPDATA BlackPearlTV
New-Item -ItemType Directory -Force -Path $root | Out-Null
$file = Join-Path $root ($TvId.ToLowerInvariant() + '.json')
[IO.File]::WriteAllText("$file.tmp", ($settings | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
Move-Item -LiteralPath "$file.tmp" -Destination $file -Force
Write-Output "Enrolled. In BlackPearl choose Check for TV update. Remove $file to disable."
