$root = Split-Path $PSScriptRoot -Parent

# kill the supervisor first: once it is gone nothing can respawn the server mid-stop
$launchPidFile = Join-Path $root 'data\launch.pid'
if (Test-Path $launchPidFile) {
    $supervisorPid = 0
    try { $supervisorPid = [int](Get-Content $launchPidFile) } catch { }
    if ($supervisorPid -gt 0) {
        $sproc = Get-CimInstance Win32_Process -Filter "ProcessId=$supervisorPid" -ErrorAction SilentlyContinue
        if ($sproc -and $sproc.CommandLine -match 'scripts[\\/]launch\.mjs') {
            try { Stop-Process -Id $supervisorPid -Force -ErrorAction SilentlyContinue } catch { }
        }
    }
    Remove-Item $launchPidFile -ErrorAction SilentlyContinue
}

try {
    Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:43110/api/control' -ContentType 'application/json' -Body '{"action":"shutdown"}' -TimeoutSec 6 | Out-Null
} catch { }
Start-Sleep -Seconds 3

$pidFile = Join-Path $root 'data\server.pid'
if (Test-Path $pidFile) {
    $targetPid = 0
    try { $targetPid = [int](Get-Content $pidFile) } catch { }
    if ($targetPid -gt 0) {
        # only kill the PID when it is still our server process (guards against PID reuse)
        $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$targetPid" -ErrorAction SilentlyContinue
        if ($proc -and $proc.CommandLine -match 'server[\\/]main\.mjs') {
            try { Stop-Process -Id $targetPid -Force -ErrorAction SilentlyContinue } catch { }
        }
    }
    Remove-Item $pidFile -ErrorAction SilentlyContinue
}

# a server that was mid-boot when the supervisor died reports its real pid here; stop it too
try {
    $h = Invoke-RestMethod 'http://127.0.0.1:43110/api/health' -TimeoutSec 2
    if ($h.pid) {
        $hproc = Get-CimInstance Win32_Process -Filter "ProcessId=$([int]$h.pid)" -ErrorAction SilentlyContinue
        if ($hproc -and $hproc.CommandLine -match 'server[\\/]main\.mjs') {
            try { Stop-Process -Id ([int]$h.pid) -Force -ErrorAction SilentlyContinue } catch { }
        }
    }
} catch { }
