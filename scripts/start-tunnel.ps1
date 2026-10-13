# scripts/start-tunnel.ps1
$ErrorActionPreference = "SilentlyContinue"
$projectDir = "C:\Users\pande\Documents\antigravity\zealous-hubble"
Set-Location $projectDir

# 1. Ensure Vite dev server is running on port 5173
$viteListening = Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue
if (-not $viteListening) {
    Write-Output "Starting Vite dev server..."
    Start-Process -FilePath "cmd.exe" -ArgumentList "/c npm.cmd run dev" -WorkingDirectory $projectDir -WindowStyle Hidden
    Start-Sleep -Seconds 3
}

# 2. Check if cloudflared is already running
$cfProc = Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue
if (-not $cfProc) {
    Write-Output "Starting Cloudflare tunnel..."
    $cloudflaredPath = "C:\Program Files (x86)\cloudflared\cloudflared.exe"
    $logPath = "$projectDir\tunnel.log"
    if (Test-Path $logPath) { Remove-Item $logPath -Force }

    $procInfo = New-Object System.Diagnostics.ProcessStartInfo
    $procInfo.FileName = $cloudflaredPath
    $procInfo.Arguments = "tunnel --url http://localhost:5173 --logfile `"$logPath`""
    $procInfo.WorkingDirectory = $projectDir
    $procInfo.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden
    $procInfo.CreateNoWindow = $true
    $procInfo.UseShellExecute = $false

    [System.Diagnostics.Process]::Start($procInfo) | Out-Null

    # Wait for tunnel URL to appear in log
    for ($i = 0; $i -lt 20; $i++) {
        Start-Sleep -Seconds 1
        if (Test-Path $logPath) {
            $logContent = Get-Content $logPath -Raw
            if ($logContent -match 'https://[a-zA-Z0-9-]+\.trycloudflare\.com') {
                $url = $matches[0]
                Set-Content -Path "$projectDir\tunnel-url.txt" -Value $url -Force
                Write-Output "TUNNEL_URL: $url"
                break
            }
        }
    }
} else {
    if (Test-Path "$projectDir\tunnel-url.txt") {
        $url = (Get-Content "$projectDir\tunnel-url.txt" -Raw).Trim()
        Write-Output "TUNNEL_URL: $url (already running)"
    } else {
        Write-Output "cloudflared process is running"
    }
}
