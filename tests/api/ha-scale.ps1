<#
.SYNOPSIS
    Scale test (P3-HA-001, NFR-013): a third course-service replica gets traffic without restarting anything,
    and scaling back to two fails no request.

.DESCRIPTION
    Needs the HA stack: .\scripts\lms.ps1 up -Ha (ASSUMPTIONS D-18).
      1. docker compose up --scale course-service=3: starts one more course-service and waits until it is healthy.
         Nothing else is recreated, the gateways keep running.
      2. GET /api/v1/course/info through the edge about twice a second until all three replicas have answered
         ("instance" in the answer; at most 90 s). Prints how long after the new replica was healthy it got its
         first request. The gateway sends each new connection to the next replica in turn and keeps a
         connection at most 5 s, so this should take seconds (ReplicaRotatingResolverGroup, D-18).
      3. Scales back to two while the requests go on, and counts failed requests while it stops.
    Exits 0 only if all three replicas answered and no request failed. Windows PowerShell 5.1 and PowerShell 7.

.PARAMETER Edge
    The edge's URL. Default http://localhost:8080.

.PARAMETER EnvName
    Which .env.<EnvName> the stack was started with. Default dev.

.EXAMPLE
    .\tests\api\ha-scale.ps1
#>
param(
    [string] $Edge = 'http://localhost:8080',
    [int] $TimeoutSeconds = 90,
    [ValidatePattern('^[a-z][a-z-]*$')]
    [string] $EnvName = 'dev'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$composeArgs = @('compose', '-p', 'lms',
    '-f', [System.IO.Path]::Combine($repoRoot, 'infra', 'compose', 'compose.yml'),
    '-f', [System.IO.Path]::Combine($repoRoot, 'infra', 'compose', 'compose.ha.yml'),
    '--env-file', [System.IO.Path]::Combine($repoRoot, ".env.$EnvName"))
$script:failures = 0

function Get-CourseReplicas {
    $ErrorActionPreference = 'Continue'
    $lines = @(& docker ps --filter 'label=com.docker.compose.project=lms' --filter 'label=com.docker.compose.service=course-service' `
        --format '{{.ID}}|{{.Names}}' 2>$null)
    $map = @{}
    foreach ($line in $lines) {
        $parts = ([string] $line).Split('|')
        if ($parts.Count -eq 2) { $map[$parts[0]] = $parts[1] }
    }
    return $map
}

function Invoke-Compose([string[]] $more) {
    $ErrorActionPreference = 'Continue'
    $allArgs = $composeArgs + $more
    & docker @allArgs 2>&1 | ForEach-Object { Write-Host "    $_" }
    if ($LASTEXITCODE -ne 0) { throw "docker compose $($more -join ' ') failed (exit code $LASTEXITCODE)." }
}

Add-Type -AssemblyName System.Net.Http
$client = New-Object System.Net.Http.HttpClient
$client.Timeout = [TimeSpan]::FromSeconds(5)

function Get-Instance([string] $token) {
    $request = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, "$Edge/api/v1/course/info")
    $request.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue('Bearer', $token)
    try {
        $response = $client.SendAsync($request).Result
        $body = $response.Content.ReadAsStringAsync().Result
        $status = [int] $response.StatusCode
        $response.Dispose()
        $instance = $null
        if ($body -match '"instance"\s*:\s*"([^"]+)"') { $instance = $Matches[1] }
        return [pscustomobject]@{ Status = $status; Instance = $instance; Error = $body }
    } catch {
        return [pscustomobject]@{ Status = 0; Instance = $null; Error = $_.Exception.GetBaseException().Message }
    } finally {
        $request.Dispose()
    }
}

Write-Host "Scale test against $Edge"
$before = Get-CourseReplicas
if ($before.Count -ne 2) {
    Write-Host ("FAIL  expected the HA stack with 2 course-service replicas, found {0} (.\scripts\lms.ps1 up -Ha)" -f $before.Count) -ForegroundColor Red
    exit 1
}

& ([System.IO.Path]::Combine($PSScriptRoot, 'reset-rate-limits.ps1')) | Out-Null
$content = New-Object System.Net.Http.StringContent('{"email":"learner1@lms.test","password":"Password123!"}', [System.Text.Encoding]::UTF8, 'application/json')
$login = $client.PostAsync("$Edge/api/v1/auth/login", $content).Result.Content.ReadAsStringAsync().Result
if ($login -notmatch '"accessToken"\s*:\s*"([^"]+)"') { Write-Host "FAIL  could not sign in as learner1: $login" -ForegroundColor Red; exit 1 }
$token = $Matches[1]

# 1. scale up and wait until the new replica is healthy
Write-Host 'Scaling course-service to 3 replicas (waits until healthy):'
$timer = [System.Diagnostics.Stopwatch]::StartNew()
Invoke-Compose @('up', '-d', '--no-recreate', '--no-build', '--no-deps', '--scale', 'course-service=3', '--wait', '--wait-timeout', '180', 'course-service')
$startSeconds = $timer.Elapsed.TotalSeconds
$after = Get-CourseReplicas
$newIds = @($after.Keys | Where-Object { -not $before.ContainsKey($_) })
Write-Host ("  3 replicas, the new one ({0}) healthy after {1:N0} s." -f (($newIds | ForEach-Object { $after[$_] }) -join ', '), $startSeconds)

# 2. traffic until every replica answered
$seen = @{}
$requests = 0
$firstOnNew = $null
$healthyAt = $timer.Elapsed.TotalSeconds
while ($timer.Elapsed.TotalSeconds - $healthyAt -lt $TimeoutSeconds) {
    $r = Get-Instance $token
    $requests++
    if ($r.Status -ne 200) {
        $script:failures++
        Write-Host ("  failed: HTTP {0} {1}" -f $r.Status, $r.Error) -ForegroundColor Red
    } elseif ($r.Instance) {
        if (-not $seen.ContainsKey($r.Instance)) { $seen[$r.Instance] = 0 }
        $seen[$r.Instance]++
        if ($null -eq $firstOnNew -and $newIds -contains $r.Instance) { $firstOnNew = $timer.Elapsed.TotalSeconds - $healthyAt }
    }
    if (@($after.Keys | Where-Object { $seen.ContainsKey($_) }).Count -eq $after.Count) { break }
    Start-Sleep -Milliseconds 500
}
$spread = @($seen.Keys | Sort-Object | ForEach-Object {
    $name = $_
    if ($after.ContainsKey($_)) { $name = $after[$_] }
    '{0} x{1}' -f $name, $seen[$_] }) -join ', '
$allSeen = @($after.Keys | Where-Object { $seen.ContainsKey($_) }).Count -eq 3
if ($allSeen) {
    Write-Host ("PASS  all 3 replicas answered within {0} requests; the new one got its first request {1:N1} s after it was healthy. {2}" -f $requests, $firstOnNew, $spread) -ForegroundColor Green
} else {
    $script:failures++
    Write-Host ("FAIL  not every replica answered within {0} s: {1}" -f $TimeoutSeconds, $spread) -ForegroundColor Red
}

# 3. scale back to 2 while requests go on
Write-Host 'Scaling course-service back to 2 replicas, with requests going on:'
$logDir = [System.IO.Path]::Combine([System.IO.Path]::GetTempPath(), 'lms-ha-scale')
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$downArgs = $composeArgs + @('up', '-d', '--no-recreate', '--no-build', '--no-deps', '--scale', 'course-service=2', 'course-service')
$quoted = @($downArgs | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -join ' '
$process = Start-Process -FilePath 'docker' -ArgumentList $quoted -NoNewWindow -PassThru `
    -RedirectStandardOutput ([System.IO.Path]::Combine($logDir, 'down.out')) -RedirectStandardError ([System.IO.Path]::Combine($logDir, 'down.err'))
# Windows PowerShell 5.1 only reports ExitCode later if the handle was read while the process ran.
$null = $process.Handle
$downRequests = 0
$downFailures = 0
$extra = [System.Diagnostics.Stopwatch]::StartNew()
$doneAt = $null
while ($true) {
    if ($process.HasExited -and $null -eq $doneAt) { $doneAt = $extra.Elapsed.TotalSeconds }
    # Go on for 6 s after the replica is gone: the gateway may still hold its address (5 s) or a connection.
    if ($null -ne $doneAt -and $extra.Elapsed.TotalSeconds - $doneAt -gt 6) { break }
    if ($extra.Elapsed.TotalSeconds -gt 120) { break }
    $r = Get-Instance $token
    $downRequests++
    if ($r.Status -ne 200) {
        $downFailures++
        Write-Host ("  failed: HTTP {0} {1}" -f $r.Status, $r.Error) -ForegroundColor Red
    }
    Start-Sleep -Milliseconds 500
}
$client.Dispose()
$final = Get-CourseReplicas
if ($downFailures -eq 0 -and $final.Count -eq 2) {
    Write-Host ("PASS  back to 2 replicas ({0}); {1} requests while it stopped, 0 failed." -f (($final.Values | Sort-Object) -join ', '), $downRequests) -ForegroundColor Green
} else {
    $script:failures++
    Write-Host ("FAIL  scaling back: {0} replicas left, {1} of {2} requests failed." -f $final.Count, $downFailures, $downRequests) -ForegroundColor Red
}

if ($script:failures -gt 0) { exit 1 }
exit 0
