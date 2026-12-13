<#
.SYNOPSIS
    HA drill (P3-HA-001, NFR-001): steady GET traffic through the edge while replicas are killed and brought
    back. Passes only if not one request fails.

.DESCRIPTION
    Needs the HA stack: .\scripts\lms.ps1 up -Ha (ASSUMPTIONS D-18). Then, for about 40 s:
      - about 10 GET requests per second through the edge (http://localhost:8080), sent on a fixed clock (a slow
        answer does not slow the sending down), taking turns over five reads:
          /api/v1/identity/info, /api/v1/course/info, /api/v1/enrolment/info, /api/v1/courses?size=5, /api/v1/users/me
        all with one token: learner1 signs in once. 10 req/s is 600/min, over the default per-user limit
        (100/min, D-17), so the drill checks that the gateways run with a raised LMS_RATE_LIMIT_USER_PER_MINUTE
        and says how to raise it if not (see the example);
      - at 10 s: docker kill one identity-service and one course-service replica (SIGKILL: no clean shutdown);
      - at 20 s: docker kill one api-gateway replica;
      - at 30 s: docker compose up -d brings the killed containers back (no rebuild, nothing else recreated).
    A request fails if it gets anything but 200, or no answer within 5 s.

    Prints totals, failures and latency per phase, which replica answered (from "instance" in /info, matched to
    container names), how the edge spread requests over the gateways (from its access log), and how long the
    killed containers took to be healthy again. Exits 0 only with 0 failed requests and every replica healthy at
    the end. Windows PowerShell 5.1 and PowerShell 7.

.PARAMETER Edge
    The edge's URL. Default http://localhost:8080.

.PARAMETER DurationSeconds
    How long traffic runs. Default 40.

.PARAMETER RequestsPerSecond
    Default 10.

.PARAMETER EnvName
    Which .env.<EnvName> the stack was started with (for the compose call that restores). Default dev.

.EXAMPLE
    $env:LMS_RATE_LIMIT_USER_PER_MINUTE = '1000'; .\scripts\lms.ps1 up -Ha
    .\tests\api\ha-drill.ps1
    Remove-Item Env:LMS_RATE_LIMIT_USER_PER_MINUTE; .\scripts\lms.ps1 up -Ha    # back to the normal limit
#>
param(
    [string] $Edge = 'http://localhost:8080',
    [int] $DurationSeconds = 40,
    [double] $RequestsPerSecond = 10,
    [int] $KillServicesAt = 10,
    [int] $KillGatewayAt = 20,
    [int] $RestoreAt = 30,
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

# Containers of one compose service in the lms project, running or not: Id (12 chars, = HOSTNAME = "instance"
# in /info), Name, State, Health, Number (the replica number at the end of the name). No double quotes in the
# --format templates: Windows PowerShell 5.1 does not pass them on to native commands intact.
function Get-Replicas([string] $service) {
    $ErrorActionPreference = 'Continue'
    $lines = @(& docker ps -a --filter 'label=com.docker.compose.project=lms' --filter "label=com.docker.compose.service=$service" `
        --format '{{.ID}}|{{.Names}}|{{.State}}|{{.Status}}' 2>$null)
    $replicas = @()
    foreach ($line in $lines) {
        $parts = ([string] $line).Split('|')
        if ($parts.Count -lt 4) { continue }
        $health = 'none'
        if ($parts[3] -match '\((healthy|unhealthy|health: starting)\)') { $health = $Matches[1] -replace 'health: ', '' }
        $replicas += [pscustomobject]@{ Id = $parts[0]; Name = $parts[1]; State = $parts[2]; Number = [int] ($parts[1] -replace '^.*-(\d+)$', '$1'); Health = $health }
    }
    return $replicas | Sort-Object Number
}

function Format-Args([string[]] $list) {
    # Start-Process joins its arguments with spaces (PowerShell 5.1), so quote any with a space.
    return (@($list | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -join ' ')
}

function Get-Percentile([double[]] $values, [double] $p) {
    if ($values.Count -eq 0) { return 0 }
    $sorted = @($values | Sort-Object)
    $index = [Math]::Min($sorted.Count - 1, [Math]::Max(0, [int] [Math]::Ceiling($p / 100.0 * $sorted.Count) - 1))
    return $sorted[$index]
}

Add-Type -AssemblyName System.Net.Http
# .NET Framework allows 2 connections per host by default; the drill has up to ~50 requests in flight.
[System.Net.ServicePointManager]::DefaultConnectionLimit = 64
$client = New-Object System.Net.Http.HttpClient
$client.Timeout = [TimeSpan]::FromSeconds(5)

function Send-Json([string] $path, [string] $json) {
    $content = New-Object System.Net.Http.StringContent($json, [System.Text.Encoding]::UTF8, 'application/json')
    $response = $client.PostAsync("$Edge$path", $content).Result
    try {
        return [pscustomobject]@{ Status = [int] $response.StatusCode; Body = $response.Content.ReadAsStringAsync().Result }
    } finally {
        $response.Dispose()
    }
}

Write-Host "HA drill against $Edge"

# --- 0. preconditions: the HA stack, with both replicas of what will be killed running ---------------------
$edgeContainers = @(Get-Replicas 'edge')
$gateways = @(Get-Replicas 'api-gateway')
$identities = @(Get-Replicas 'identity-service')
$courses = @(Get-Replicas 'course-service')
$problems = @()
if (@($edgeContainers | Where-Object { $_.State -eq 'running' }).Count -eq 0) { $problems += 'the edge is not running (start the HA stack: .\scripts\lms.ps1 up -Ha)' }
foreach ($set in @(@{ Name = 'api-gateway'; List = $gateways }, @{ Name = 'identity-service'; List = $identities }, @{ Name = 'course-service'; List = $courses })) {
    $healthy = @($set.List | Where-Object { $_.State -eq 'running' -and $_.Health -eq 'healthy' }).Count
    if ($healthy -lt 2) { $problems += ('{0}: {1} healthy replica(s), 2 needed' -f $set.Name, $healthy) }
}
if ($problems.Count -gt 0) {
    foreach ($p in $problems) { Write-Host "FAIL  $p" -ForegroundColor Red }
    exit 1
}
$killServices = @(($identities | Select-Object -First 1).Name, ($courses | Select-Object -First 1).Name)
$killGateway = ($gateways | Select-Object -First 1).Name
$edgeName = ($edgeContainers | Select-Object -First 1).Name

# --- 1. one sign-in as learner1; the per-user limit must allow the drill's traffic ---------------------------
# All requests use learner1's token, so the gateway's per-user limit (100/min by default, D-17) must be raised:
# the drill sends RequestsPerSecond x 60 per minute. Read the limit the running gateways were started with.
$needed = [int] [Math]::Ceiling($RequestsPerSecond * 60 * 1.15)
foreach ($g in $gateways) {
    $ErrorActionPreference = 'Continue'
    $envLines = @(& docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' $g.Id 2>$null)
    $ErrorActionPreference = 'Stop'
    $limit = 100
    foreach ($line in $envLines) { if ([string] $line -match '^LMS_RATE_LIMIT_USER_PER_MINUTE=(\d+)$') { $limit = [int] $Matches[1] } }
    if ($limit -lt $needed) {
        Write-Host ("FAIL  {0} allows {1} requests/min per user; the drill needs at least {2}. Raise it for the drill" -f $g.Name, $limit, $needed) -ForegroundColor Red
        Write-Host '      (M3 env override; this recreates only the gateways), then run the drill again:' -ForegroundColor Red
        Write-Host "        `$env:LMS_RATE_LIMIT_USER_PER_MINUTE = '1000'; .\scripts\lms.ps1 up -Ha" -ForegroundColor Red
        Write-Host '      Back to the normal limit afterwards: Remove-Item Env:LMS_RATE_LIMIT_USER_PER_MINUTE; .\scripts\lms.ps1 up -Ha' -ForegroundColor Red
        exit 1
    }
}
& ([System.IO.Path]::Combine($PSScriptRoot, 'reset-rate-limits.ps1')) | Out-Null
$r = Send-Json '/api/v1/auth/login' '{"email":"learner1@lms.test","password":"Password123!"}'
if ($r.Status -ne 200 -or $r.Body -notmatch '"accessToken"\s*:\s*"([^"]+)"') {
    Write-Host ("FAIL  could not sign in as learner1: HTTP {0} {1}" -f $r.Status, $r.Body) -ForegroundColor Red
    exit 1
}
$token = $Matches[1]
Write-Host ("Signed in as learner1. Traffic: {0} req/s for {1} s. Kill {2} at {3} s, {4} at {5} s; restore at {6} s." -f `
    $RequestsPerSecond, $DurationSeconds, ($killServices -join ' + '), $KillServicesAt, $killGateway, $KillGatewayAt, $RestoreAt)

$targets = @(
    @{ Path = '/api/v1/identity/info';  Service = 'identity-service' },
    @{ Path = '/api/v1/course/info';    Service = 'course-service' },
    @{ Path = '/api/v1/enrolment/info'; Service = 'enrolment-assessment-service' },
    @{ Path = '/api/v1/courses?size=5'; Service = 'course-service' },
    @{ Path = '/api/v1/users/me';       Service = 'identity-service' }
)

$logDir = [System.IO.Path]::Combine([System.IO.Path]::GetTempPath(), 'lms-ha-drill')
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$events = @(
    [pscustomobject]@{ At = $KillServicesAt; Label = "docker kill $($killServices -join ' ')"; Args = @('kill') + $killServices; Process = $null; Time = $null },
    [pscustomobject]@{ At = $KillGatewayAt; Label = "docker kill $killGateway"; Args = @('kill', $killGateway); Process = $null; Time = $null },
    [pscustomobject]@{ At = $RestoreAt; Label = 'docker compose up -d (restore the killed containers)';
        Args = $composeArgs + @('up', '-d', '--no-recreate', '--no-build', '--no-deps', 'identity-service', 'course-service', 'api-gateway'); Process = $null; Time = $null }
)

# --- 2. traffic ---------------------------------------------------------------------------------------------
$startUtc = [DateTime]::UtcNow.AddSeconds(-1)
$interval = 1000.0 / $RequestsPerSecond
$endMs = $DurationSeconds * 1000.0
$pending = New-Object System.Collections.ArrayList
$results = New-Object System.Collections.ArrayList
$next = 0.0
$i = 0
$sw = [System.Diagnostics.Stopwatch]::StartNew()
while ($sw.Elapsed.TotalMilliseconds -lt $endMs -or $pending.Count -gt 0) {
    $now = $sw.Elapsed.TotalMilliseconds
    foreach ($e in $events) {
        if ($null -eq $e.Process -and $now -ge $e.At * 1000) {
            # Not waiting for it: docker runs beside the traffic.
            $e.Process = Start-Process -FilePath 'docker' -ArgumentList (Format-Args $e.Args) -NoNewWindow -PassThru `
                -RedirectStandardOutput ([System.IO.Path]::Combine($logDir, "event-$($e.At).out")) `
                -RedirectStandardError ([System.IO.Path]::Combine($logDir, "event-$($e.At).err"))
            # Windows PowerShell 5.1 only reports ExitCode later if the handle was read while the process ran.
            $null = $e.Process.Handle
            $e.Time = $now / 1000.0
            Write-Host ("  {0,5:N1} s  {1}" -f $e.Time, $e.Label)
        }
    }
    while ($now -ge $next -and $next -lt $endMs) {
        $target = $targets[$i % $targets.Count]
        $request = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, "$Edge$($target.Path)")
        $request.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue('Bearer', $token)
        [void] $pending.Add([pscustomobject]@{ Task = $client.SendAsync($request); Request = $request; Sent = $next; Target = $target })
        $i++
        $next += $interval
    }
    for ($k = $pending.Count - 1; $k -ge 0; $k--) {
        $p = $pending[$k]
        if (-not $p.Task.IsCompleted) { continue }
        $status = 0
        $instance = $null
        $errorText = $null
        if ($p.Task.IsFaulted -or $p.Task.IsCanceled) {
            $errorText = 'no answer within 5 s'
            if ($p.Task.IsFaulted) { $errorText = $p.Task.Exception.GetBaseException().Message }
        } else {
            $response = $p.Task.Result
            $status = [int] $response.StatusCode
            $body = $response.Content.ReadAsStringAsync().Result
            if ($body -match '"instance"\s*:\s*"([^"]+)"') { $instance = $Matches[1] }
            if ($status -ne 200) { $errorText = $body }
            $response.Dispose()
        }
        $p.Request.Dispose()
        [void] $results.Add([pscustomobject]@{
            Sent = $p.Sent / 1000.0; LatencyMs = $now - $p.Sent; Status = $status; Service = $p.Target.Service
            Path = $p.Target.Path; Instance = $instance; Error = $errorText })
        $pending.RemoveAt($k)
    }
    Start-Sleep -Milliseconds 5
}
$client.Dispose()

# --- 3. wait for the restore, then for every replica to be healthy again ----------------------------------
foreach ($e in $events) {
    if ($null -ne $e.Process) {
        [void] $e.Process.WaitForExit(120000)
        if ($e.Process.ExitCode -ne 0) {
            $err = Get-Content -Raw -LiteralPath ([System.IO.Path]::Combine($logDir, "event-$($e.At).err")) -ErrorAction SilentlyContinue
            Write-Host ("WARN  '{0}' exited with {1}: {2}" -f $e.Label, $e.Process.ExitCode, $err) -ForegroundColor Yellow
        }
    }
}
$restoredAt = $null
$healthWait = [System.Diagnostics.Stopwatch]::StartNew()
while ($healthWait.Elapsed.TotalSeconds -lt 180) {
    $all = @(Get-Replicas 'api-gateway') + @(Get-Replicas 'identity-service') + @(Get-Replicas 'course-service')
    $healthy = @($all | Where-Object { $_.State -eq 'running' -and $_.Health -eq 'healthy' }).Count
    if ($healthy -eq $all.Count -and $all.Count -ge 6) { $restoredAt = $sw.Elapsed.TotalSeconds; break }
    Start-Sleep -Seconds 1
}

# --- 4. report -------------------------------------------------------------------------------------------
$names = @{}
foreach ($service in @('api-gateway', 'identity-service', 'course-service', 'enrolment-assessment-service')) {
    foreach ($c in (Get-Replicas $service)) { $names[$c.Id] = $c.Name }
}
$all = @($results)
$failed = @($all | Where-Object { $_.Status -ne 200 })
$phases = @(
    @{ Name = 'all replicas up';                         From = 0;               To = $KillServicesAt },
    @{ Name = 'identity + course replica killed';        From = $KillServicesAt; To = $KillGatewayAt },
    @{ Name = 'and one gateway killed';                  From = $KillGatewayAt;  To = $RestoreAt },
    @{ Name = 'restore started (containers start again)'; From = $RestoreAt;      To = $DurationSeconds }
)
Write-Host ''
Write-Host ('{0,-44} {1,8} {2,8} {3,9} {4,9} {5,9}' -f 'Phase (seconds)', 'requests', 'failed', 'p50 ms', 'p95 ms', 'max ms')
foreach ($ph in $phases) {
    $inPhase = @($all | Where-Object { $_.Sent -ge $ph.From -and $_.Sent -lt $ph.To })
    $lat = [double[]] @($inPhase | ForEach-Object { $_.LatencyMs })
    $bad = @($inPhase | Where-Object { $_.Status -ne 200 }).Count
    $max = 0
    if ($lat.Count -gt 0) { $max = ($lat | Measure-Object -Maximum).Maximum }
    Write-Host ('{0,-44} {1,8} {2,8} {3,9:N0} {4,9:N0} {5,9:N0}' -f ("{0,2}-{1,2} {2}" -f $ph.From, $ph.To, $ph.Name), $inPhase.Count, $bad,
        (Get-Percentile $lat 50), (Get-Percentile $lat 95), $max)
}
$allLat = [double[]] @($all | ForEach-Object { $_.LatencyMs })
Write-Host ('{0,-44} {1,8} {2,8} {3,9:N0} {4,9:N0} {5,9:N0}' -f 'total', $all.Count, $failed.Count,
    (Get-Percentile $allLat 50), (Get-Percentile $allLat 95), (($allLat | Measure-Object -Maximum).Maximum))

if ($failed.Count -gt 0) {
    Write-Host ''
    Write-Host 'Failed requests (first 10):'
    foreach ($f in @($failed | Select-Object -First 10)) {
        $text = [string] $f.Error
        if ($text.Length -gt 160) { $text = $text.Substring(0, 160) + '...' }
        Write-Host ('  {0,5:N1} s  {1,-24} HTTP {2}  {3}' -f $f.Sent, $f.Path, $f.Status, $text)
    }
}

Write-Host ''
Write-Host 'Replicas that answered /info, per phase (instance -> container):'
foreach ($group in @($all | Where-Object { $_.Instance } | Group-Object Service | Sort-Object Name)) {
    Write-Host ('  {0}' -f $group.Name)
    foreach ($ph in $phases) {
        $inPhase = @($group.Group | Where-Object { $_.Sent -ge $ph.From -and $_.Sent -lt $ph.To })
        $parts = @($inPhase | Group-Object Instance | Sort-Object Name | ForEach-Object {
            $label = $_.Name
            if ($names.ContainsKey($_.Name)) { $label = $names[$_.Name] }
            '{0} x{1}' -f $label, $_.Count })
        Write-Host ('    {0,2}-{1,2} s  {2}' -f $ph.From, $ph.To, ($parts -join ', '))
    }
}

# How the edge spread requests over the gateways: its access log has upstream=<ip:port> (two when it retried).
$ErrorActionPreference = 'Continue'
$gatewayIps = @{}
foreach ($g in (Get-Replicas 'api-gateway')) {
    $networks = [string] (& docker inspect --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}={{$v.IPAddress}};{{end}}' $g.Id 2>$null)
    if ($networks -match 'lms-edge-net=([\d\.]+)') { $gatewayIps[$Matches[1]] = $g.Name }
}
$edgeLines = @(& docker logs --since $startUtc.ToString('yyyy-MM-ddTHH:mm:ssZ') $edgeName 2>&1 | Where-Object { [string] $_ -match 'upstream=' -and [string] $_ -match '"GET ' })
$ErrorActionPreference = 'Stop'
$perGateway = @{}
$edgeRetries = 0
foreach ($line in $edgeLines) {
    if ([string] $line -notmatch 'upstream=(\S.*?) status=') { continue }
    $upstreams = @($Matches[1] -split ',\s*' | Where-Object { $_ -and $_ -ne '-' })
    if ($upstreams.Count -gt 1) { $edgeRetries++ }
    $last = ($upstreams | Select-Object -Last 1) -replace ':\d+$', ''
    if (-not $last) { continue }
    $label = $last
    if ($gatewayIps.ContainsKey($last)) { $label = $gatewayIps[$last] }
    if (-not $perGateway.ContainsKey($label)) { $perGateway[$label] = 0 }
    $perGateway[$label]++
}
$spread = @($perGateway.Keys | Sort-Object | ForEach-Object { '{0} x{1}' -f $_, $perGateway[$_] }) -join ', '
Write-Host ('  {0,-30} {1}  (edge sent {2} request(s) to the other gateway after a failure)' -f 'api-gateway (edge log)', $spread, $edgeRetries)

Write-Host ''
if ($null -ne $restoredAt) {
    Write-Host ('All replicas healthy again {0:N0} s after the drill started ({1:N0} s after the restore).' -f $restoredAt, ($restoredAt - $RestoreAt))
} else {
    Write-Host 'Not every replica was healthy again within 180 s of the end of the traffic.' -ForegroundColor Red
}

if ($failed.Count -eq 0 -and $null -ne $restoredAt) {
    Write-Host ('PASS  {0} requests, 0 failed, while replicas were killed and restored.' -f $all.Count) -ForegroundColor Green
    exit 0
}
Write-Host ('FAIL  {0} of {1} requests failed.' -f $failed.Count, $all.Count) -ForegroundColor Red
exit 1
