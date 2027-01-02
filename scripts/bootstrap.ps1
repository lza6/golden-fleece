$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
$logDir = Join-Path $root 'logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$logFile = Join-Path $logDir 'launch.log'

function Log([string]$msg) {
    Add-Content -Path $logFile -Value ("[" + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + "] " + $msg) -Encoding UTF8
}

try {
    Log 'bootstrap start'

    # 1) locate a usable node (>= 20): PATH first, then the isolated runtime dir
    $node = $null
    $candidates = @()
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd) { $candidates += $cmd.Source }
    $candidates += (Join-Path $root 'runtime\node\node.exe')
    foreach ($c in $candidates) {
        if ($c -and (Test-Path $c)) {
            $ver = $null
            try { $ver = (& $c --version) 2>$null } catch { $ver = $null }
            if ($ver -match '^v(\d+)' -and [int]$Matches[1] -ge 20) { $node = $c; break }
        }
    }

    # 2) download a portable node into runtime\node when nothing usable is installed
    if (-not $node) {
        Log 'node >= 20 not found, downloading portable node...'
        $rt = Join-Path $root 'runtime\node'
        New-Item -ItemType Directory -Force $rt | Out-Null
        $zip = Join-Path $rt 'node.zip'
        $sums = $null
        $mirror = $null
        foreach ($base in @('https://nodejs.org/dist/latest-v24.x', 'https://npmmirror.com/mirrors/node/latest-v24.x')) {
            try {
                $sums = (Invoke-WebRequest "$base/SHASUMS256.txt" -UseBasicParsing -TimeoutSec 20).Content
                if ($sums) { $mirror = $base; break }
            } catch { }
        }
        if (-not $sums) { throw 'cannot fetch Node release manifest (network)' }
        $line = ($sums -split "\r?\n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -match 'win-x64\.zip$' } | Select-Object -First 1)
        if (-not $line) { throw 'no win-x64.zip in manifest' }
        $expected = ($line -split '\s+')[0].Trim().ToLower()
        $file = ($line -split '\s+')[-1].Trim()
        $downloaded = $false
        foreach ($base in @($mirror, 'https://nodejs.org/dist/latest-v24.x', 'https://npmmirror.com/mirrors/node/latest-v24.x')) {
            try {
                Invoke-WebRequest "$base/$file" -OutFile $zip -UseBasicParsing -TimeoutSec 300
                $downloaded = $true
                break
            } catch { }
        }
        if (-not $downloaded) { throw 'Node download failed (network)' }
        $hash = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
        if ($hash -ne $expected) { throw "Node zip sha256 mismatch: $hash" }
        Expand-Archive -Path $zip -DestinationPath $rt -Force
        $inner = Get-ChildItem $rt -Directory | Where-Object { $_.Name -like 'node-v*' } | Select-Object -First 1
        if (-not $inner) { throw 'Node unzip failed' }
        Get-ChildItem $inner.FullName | Move-Item -Destination $rt -Force
        Remove-Item $inner.FullName -Recurse -Force -ErrorAction SilentlyContinue
        $node = Join-Path $rt 'node.exe'
        if (-not (Test-Path $node)) { throw 'Node install failed: node.exe missing' }
        Log ("portable node installed: " + (& $node --version))
    }

    # 3) hand off to the launcher (deps check + server spawn + open dashboard)
    # make npm.cmd next to the chosen node resolvable (portable-node installs live outside PATH)
    $nodeDir = Split-Path $node -Parent
    if ($nodeDir -and ($env:PATH -notlike "*$nodeDir*")) { $env:PATH = "$nodeDir;$env:PATH" }
    & $node (Join-Path $root 'scripts\launch.mjs')
    Log 'bootstrap done'
} catch {
    Log ("ERROR: " + $_.Exception.Message)
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show(("金羊毛启动失败：`n" + $_.Exception.Message + "`n`n详见 logs\launch.log"), "金羊毛") | Out-Null
    } catch {
        Write-Host ("金羊毛启动失败：" + $_.Exception.Message + "（详见 logs\launch.log）")
    }
}
