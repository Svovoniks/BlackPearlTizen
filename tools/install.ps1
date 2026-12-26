# Compatibility entry point for existing local commands.
param([string]$Address, [string]$Widget, [string]$Sdb, [string]$Tizen, [switch]$NonInteractive)
& (Join-Path $PSScriptRoot '../install.ps1') @PSBoundParameters
