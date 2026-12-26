#Requires -Version 7.0
param(
    [Parameter(Mandatory)][ipaddress]$Address,
    [Parameter(Mandatory)][string]$Widget,
    [string]$Sdb = 'sdb',
    [string]$Tizen = 'tizen'
)
$ErrorActionPreference = 'Stop'
if ($Address.IPAddressToString -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)') { throw 'Use the TV home IPv4 address.' }
$file = Get-Item -LiteralPath $Widget
if ($file.Name -notmatch '^BlackPearl-\d+\.\d+\.\d+\.wgt$') { throw 'Use the signed widget produced by package.ps1.' }
$serial = $Address.IPAddressToString + ':26101'
& $Sdb connect $serial
if ($LASTEXITCODE) { throw 'Could not connect to the TV' }
& $Tizen install -s $serial -n $file.Name -- $file.DirectoryName
if ($LASTEXITCODE) { throw 'TV installation failed. Check the Samsung certificate and Developer Mode.' }
