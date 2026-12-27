# Real Windows PowerShell, with a scratch profile and no Tizen installations.
$ErrorActionPreference = 'Stop'
$root = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
$oldRoot = $env:LOCALAPPDATA
$oldPath = $env:PATH
try {
    New-Item -ItemType Directory -Path $root | Out-Null
    $env:LOCALAPPDATA = $root
    $env:PATH = ''
    $id = '0123456789abcdef0123456789abcdef'
    $bundle = Join-Path $root 'input.json'
    $file = Join-Path $root "BlackPearlTV\$id.json"
    $key = [Convert]::ToBase64String((New-Object byte[] 32))
    $data = @{
        publicKey = "-----BEGIN PUBLIC KEY-----`nYWJj`n-----END PUBLIC KEY-----"
        feed = 'https://example.org/manifest.json'
        feedKey = $key
        tizen = 'ignored'
    }
    function Enroll-TestTv {
        $data | ConvertTo-Json | Set-Content -LiteralPath $bundle -Encoding UTF8
        & "$PSScriptRoot/../tools/enroll-updates.ps1" -Bundle $bundle -TvId $id -Address '192.168.1.10'
    }
    $output = Enroll-TestTv
    $raw = [IO.File]::ReadAllBytes($file)
    $result = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
    if ($raw[0] -ne 123 -or $result.transport -ne 'builtin' -or $result.channel -ne 'private' -or
        $result.sdb -or $result.tizen -or $result.publicKey -ne $data.publicKey -or
        $result.address -ne '192.168.1.10' -or $result.feedKey -ne $key -or $result.feed -ne $data.feed -or
        ($output -join '').Contains($key)) { throw 'Incorrect built-in enrollment' }
    $data.feedKey = 'YWJj'
    $rejected = $false
    try { Enroll-TestTv } catch { $rejected = $true }
    if (-not $rejected -or (Get-Content -LiteralPath $file -Raw | ConvertFrom-Json).feedKey -ne $key) {
        throw 'Invalid key changed enrollment'
    }
} finally {
    $env:LOCALAPPDATA = $oldRoot
    $env:PATH = $oldPath
    Remove-Item -LiteralPath $root -Recurse -Force
}
