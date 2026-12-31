$root = Split-Path $PSScriptRoot -Parent
try {
    Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:43110/api/control' -ContentType 'application/json' -Body '{"action":"shutdown"}' -TimeoutSec 6 | Out-Null
} catch { }
Start-Sleep -Seconds 3
$pidFile = Join-Path $root 'data\server.pid'
if (Test-Path $pidFile) {
    try { Stop-Process -Id ([int](Get-Content $pidFile)) -Force -ErrorAction SilentlyContinue } catch { }
    Remove-Item $pidFile -ErrorAction SilentlyContinue
}
