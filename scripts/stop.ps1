$root = Split-Path $PSScriptRoot -Parent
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
