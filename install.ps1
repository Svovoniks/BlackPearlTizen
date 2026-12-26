#Requires -Version 5.1
[CmdletBinding()]
param(
    [string]$Address = '',
    [string]$Profile = '',
    [string]$Widget = '',
    [string]$Sdb = '',
    [string]$Tizen = '',
    [switch]$NonInteractive,
    [switch]$Help
)
$ErrorActionPreference = 'Stop'
if ($Help) {
    Write-Output @'
Install BlackPearl on a Samsung TV
  ./install.ps1 [-Address TV_IP] [-Profile NAME | -Widget FILE.wgt]
                [-Sdb PATH] [-Tizen PATH] [-NonInteractive]
Missing inputs are prompted for. With -NonInteractive supply a private IPv4
address and either a Samsung TV profile name or an already signed BlackPearl WGT.
The SDK must be on PATH, under TIZEN_STUDIO, or supplied explicitly.
'@
    return
}

function Read-RequiredValue([string]$Label) {
    $answer = Read-Host $Label
    if ([string]::IsNullOrWhiteSpace($answer)) { throw "$Label is required." }
    return $answer.Trim()
}

function Find-SdkTool([string]$Name, [string]$Path, [string]$RelativePath) {
    if (!$Path) {
        $found = Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($found) { return $found.Source }
        foreach ($root in @($env:TIZEN_STUDIO, "$HOME/tizen-studio", "$env:SystemDrive/tizen-studio", '/opt/tizen-studio')) {
            if (!$root) { continue }
            $candidate = Join-Path $root $RelativePath
            foreach ($suffix in @('', '.exe', '.bat', '.cmd')) {
                if (Test-Path -LiteralPath ($candidate + $suffix) -PathType Leaf) {
                    return (Get-Item -LiteralPath ($candidate + $suffix)).FullName
                }
            }
        }
        Write-Host "Install Tizen Studio with Web CLI, Samsung TV Extension and Samsung Certificate Extension or supply -$Name."
        if ($NonInteractive) { throw "Missing $Name." }
        $Path = Read-RequiredValue "Full path to $Name"
    }
    if (Test-Path -LiteralPath $Path -PathType Leaf) { return (Get-Item -LiteralPath $Path).FullName }
    $found = Get-Command $Path -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (!$found) { throw "Cannot execute $Name. Check -$Name." }
    return $found.Source
}

function Assert-BlackPearlWidget([string]$Path) {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead($Path)
    try {
        foreach ($name in @('author-signature.xml', 'signature1.xml')) {
            if ($archive.GetEntry($name).Length -lt 1) { throw 'A Samsung-signed widget is required.' }
        }
        $config = $archive.GetEntry('config.xml')
        if (!$config -or $config.Length -gt 65536) { throw 'Invalid widget config.xml.' }
        $stream = $config.Open()
        try {
            $settings = New-Object System.Xml.XmlReaderSettings
            $settings.DtdProcessing = 'Prohibit'
            $reader = [Xml.XmlReader]::Create($stream, $settings)
            $doc = New-Object Xml.XmlDocument
            try { $doc.Load($reader) } finally { $reader.Dispose() }
            $app = $doc.DocumentElement.GetElementsByTagName('application', 'http://tizen.org/ns/widgets')
            if ($app.Count -ne 1 -or $app[0].GetAttribute('id') -cne 'BPearlTV01.BlackPearl' -or
                $app[0].GetAttribute('package') -cne 'BPearlTV01') { throw 'This is not a BlackPearl TV widget.' }
        } finally { $stream.Dispose() }
    } finally { $archive.Dispose() }
}

Write-Host 'BlackPearl for Samsung TV'
if ($Widget -and $Profile) { throw 'Choose -Profile or -Widget, not both.' }
if (!$Address) {
    if ($NonInteractive) { throw 'Missing -Address.' }
    Write-Host 'On the TV, open Apps > App Settings and enter 12345. Enable Developer Mode.'
    Write-Host 'Enter the LAN IP of this computer in the TV dialog, then restart the TV.'
    Write-Host 'Find the TV address in Network Status > IP Settings.'
    $Address = Read-RequiredValue 'TV IPv4 address'
}
$ip = $null
if ($Address -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)' -or
    ![ipaddress]::TryParse($Address, [ref]$ip) -or $ip.IPAddressToString -cne $Address) {
    throw 'Use the private IPv4 address of the TV.'
}
if ($Widget) {
    if ($Widget -notlike '*.wgt' -or !(Test-Path -LiteralPath $Widget -PathType Leaf)) {
        throw 'Supply an existing signed .wgt file.'
    }
    $Widget = (Get-Item -LiteralPath $Widget).FullName
} else {
    if ($NonInteractive -and !$Profile) { throw 'Missing -Profile or -Widget.' }
    $npm = Get-Command npm -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (!$npm -or !(Get-Command node -CommandType Application -ErrorAction SilentlyContinue) -or
        [int](& node -p 'process.versions.node.split(String.fromCharCode(46))[0]') -lt 22) {
        throw 'Install Node.js 22 or newer with npm from https://nodejs.org/ or supply -Widget.'
    }
}
$Sdb = Find-SdkTool 'sdb' $Sdb 'tools/sdb'
$Tizen = Find-SdkTool 'tizen' $Tizen 'tools/ide/bin/tizen'
$serial = $Address + ':26101'
Write-Host "Connecting to $serial. Accept any connection request on the TV."
& $Sdb connect $serial
if ($LASTEXITCODE) { throw 'Connection failed. Check Developer Mode and the computer address.' }
$devices = @(& $Sdb devices)
if ($LASTEXITCODE -or !($devices -match ('^\s*' + [regex]::Escape($serial) + '\s+device(\s|$)'))) {
    throw 'The selected TV is offline. Check Developer Mode, restart the TV and try again.'
}

$temp = Join-Path ([IO.Path]::GetTempPath()) ('BlackPearlTV-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp | Out-Null
try {
    if (!$Widget) {
        if (!$Profile) {
            Write-Host 'In Tizen Studio > Certificate Manager, create a Samsung TV profile with the DUID of this TV.'
            Write-Host 'In Device Manager, permit installation on the TV. Keep your author certificate for updates.'
            $Profile = Read-RequiredValue 'Signing profile name (not a password)'
        }
        $source = Join-Path $temp 'app'
        if ($PSScriptRoot -and (Test-Path -LiteralPath "$PSScriptRoot/public/config.xml") -and
            (Test-Path -LiteralPath "$PSScriptRoot/tools/bundle.mjs")) {
            New-Item -ItemType Directory -Path $source | Out-Null
            foreach ($file in 'src','public','tools','package.json','package-lock.json','tsconfig.json','vite.config.ts') {
                Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $source -Recurse
            }
        } else {
            Write-Host 'Downloading BlackPearl TV source from GitHub...'
            $zip = Join-Path $temp 'tv.zip'
            Invoke-WebRequest -UseBasicParsing -Uri 'https://codeload.github.com/Svovoniks/BlackPearlTizen/zip/refs/heads/main' -OutFile $zip
            Expand-Archive -LiteralPath $zip -DestinationPath $temp
            $source = Join-Path $temp 'BlackPearlTizen-main'
        }
        Push-Location -LiteralPath $source
        try {
            & $npm.Source ci --ignore-scripts --include=dev --no-audit --no-fund
            if ($LASTEXITCODE) { throw 'Dependency installation failed. Check npm and your internet connection.' }
            & $npm.Source run build
            if ($LASTEXITCODE) { throw 'TV build failed.' }
        } finally { Pop-Location }
        $stage = Join-Path $source 'dist'
        if ($Tizen -match '\.(bat|cmd)$' -and ($Profile + $stage) -match '[&|<>^%!"\r\n]') {
            throw 'Use a simple profile name and temporary path with the Windows SDK.'
        }
        & $Tizen package -t wgt -s $Profile -- $stage
        if ($LASTEXITCODE) { throw 'Signing failed. Check the Samsung TV profile.' }
        $packages = @(Get-ChildItem -LiteralPath $stage -Filter '*.wgt' -File)
        if ($packages.Count -ne 1) { throw 'Expected one signed widget. Check the profile in Certificate Manager.' }
        $Widget = $packages[0].FullName
    }
    $copy = Join-Path $temp 'BlackPearl.wgt'
    Copy-Item -LiteralPath $Widget -Destination $copy
    Assert-BlackPearlWidget $copy
    Write-Host "Installing BlackPearl on $Address..."
    # Windows PowerShell may treat redirected native stderr as an error record.
    # Inspect both streams together, even when the SDK exits with code zero.
    $priorPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $result = & $Tizen install -s $serial -n BlackPearl.wgt -- $temp 2>&1
        $code = $LASTEXITCODE
    } finally { $ErrorActionPreference = $priorPreference }
    $result | Write-Host
    $output = $result -join ' '
    if ($code -or $output -match 'failed|failure|unsuccessful|install error|not (successfully |yet )?(install|completed)|could not install' -or
        $output -notmatch '\b(successfully installed|install(ed)? successfully|install(ation)? (is )?completed)\b') {
        throw 'The SDK did not confirm installation. Check the TV DUID, installation permission and author certificate.'
    }
    Write-Host 'Installed. Open BlackPearl in TV Apps. Enter the PC address and port from Settings > Profile > Phone remote, then pair the code.'
} finally {
    Remove-Item -LiteralPath $temp -Force -Recurse
}
