<#
.SYNOPSIS
    Runs a k6 performance test (load, stress or perf-smoke) against the running stack, in Docker (P3-TST-005).

.DESCRIPTION
    k6 runs in the grafana/k6 image (never installed on the machine), attached to the stack's network:
      normal mode   lms-net,       BASE_URL http://api-gateway:8080
      HA mode (-Ha) lms-edge-net,  BASE_URL http://edge:8080 (nginx in front of the two gateways, D-18)

    Before the run it checks the gateway's rate limits (docker inspect of its environment):
      load, smoke   need the RAISED limits (LMS_RATE_LIMIT_USER_PER_MINUTE and
                    LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE >= 10000). If not, it prints the exact commands.
      stress        needs the NORMAL limits (100 and 20): its 429s are what NFR-005 expects to see.
    Then it empties the gateway's rate-limit counters (tests\api\reset-rate-limits.ps1), so every run starts
    from the same state.

    Writes to the output folder:
      summary.json       k6 --summary-export (every metric, the per-endpoint and per-status sub-metrics)
      report.html        k6 web dashboard report (open it in a browser: charts over time)
      docker-stats.txt   one "docker stats --no-stream" snapshot (CPU and memory per container) mid-run
      results.md         the NFR table and the per-endpoint table from summary.json (also printed)

    Exits with k6's exit code: 0 when every threshold passed, 99 when one failed (CI fails on it).
    Windows PowerShell 5.1 and PowerShell 7 (Windows and Linux). Needs Docker and the running stack.

.PARAMETER Test
    load (100 VUs, about 7 min), stress (up to 300 VUs, about 10 min) or smoke (50 VUs, 60 s).

.PARAMETER Ha
    The stack runs in HA mode (.\scripts\lms.ps1 up -Ha): go through the edge.

.PARAMETER OutDir
    Output folder. Default: tests\perf\results\<test>-<normal|ha>-<yyyyMMdd-HHmmss> (git-ignored).

.PARAMETER StatsAfterSeconds
    When to take the docker stats snapshot, in seconds after k6 starts. Default: in the middle of the busiest
    part (load 210, stress 460, smoke 40).

.PARAMETER K6Image
    The k6 image. Default grafana/k6:2.4.0.

.EXAMPLE
    $env:LMS_RATE_LIMIT_USER_PER_MINUTE='100000'; $env:LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE='100000'
    .\scripts\lms.ps1 up
    .\tests\perf\run.ps1 -Test load
#>
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('load', 'stress', 'smoke')]
    [string] $Test,
    [switch] $Ha,
    [string] $OutDir = '',
    [int] $StatsAfterSeconds = 0,
    [string] $K6Image = 'grafana/k6:2.4.0'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$perfDir = $PSScriptRoot
$repoRoot = Split-Path -Parent (Split-Path -Parent $perfDir)
$project = 'lms'
$scripts = @{ load = 'load.js'; stress = 'stress.js'; smoke = 'perf-smoke.js' }
$defaultStatsAt = @{ load = 210; stress = 460; smoke = 40 }
$raisedMin = 10000
$normalUser = 100
$normalAuth = 20

# docker writes progress to stderr; in Windows PowerShell 5.1 "Stop" would turn that into an error. Judge by the exit code.
function Invoke-Docker {
    param([string[]] $DockerArgs)
    $ErrorActionPreference = 'Continue'
    $out = & docker @DockerArgs 2>$null
    return [pscustomobject]@{ Code = $LASTEXITCODE; Out = @($out) }
}

function Get-ComposeContainers([string] $service) {
    $r = Invoke-Docker @('ps', '-q', '--filter', "label=com.docker.compose.project=$project", '--filter', "label=com.docker.compose.service=$service")
    return @($r.Out | Where-Object { $_ })
}

function Get-ContainerEnv([string] $id) {
    $r = Invoke-Docker @('inspect', '--format', '{{range .Config.Env}}{{println .}}{{end}}', $id)
    $envMap = @{}
    foreach ($line in $r.Out) {
        $i = "$line".IndexOf('=')
        if ($i -gt 0) { $envMap["$line".Substring(0, $i)] = "$line".Substring($i + 1) }
    }
    return $envMap
}

# ---- 1. The stack -----------------------------------------------------------------------------------------
$r = Invoke-Docker @('info', '--format', '{{.ServerVersion}}')
if ($r.Code -ne 0) { throw 'Docker is not running. Start Docker Desktop and try again.' }

$gateways = @(Get-ComposeContainers 'api-gateway')
if ($gateways.Count -eq 0) { throw 'The stack is not running (no api-gateway container). Start it with .\scripts\lms.ps1 up (see tests\perf\README.md).' }
$haRunning = @(Get-ComposeContainers 'edge').Count -gt 0
if ($Ha -and -not $haRunning) { throw '-Ha was given, but the HA stack is not running (no edge container). Start it with .\scripts\lms.ps1 up -Ha.' }
if (-not $Ha -and $haRunning) { throw 'The HA stack is running. Add -Ha to go through the edge.' }

if ($Ha) {
    $network = 'lms-edge-net'; $baseUrl = 'http://edge:8080'; $mode = 'ha'
} else {
    $network = 'lms-net'; $baseUrl = 'http://api-gateway:8080'; $mode = 'normal'
}

# ---- 2. Rate limits ---------------------------------------------------------------------------------------
$limits = @(foreach ($id in $gateways) {
    $e = Get-ContainerEnv $id
    $user = if ($e.ContainsKey('LMS_RATE_LIMIT_USER_PER_MINUTE')) { [long] $e['LMS_RATE_LIMIT_USER_PER_MINUTE'] } else { $normalUser }
    $auth = if ($e.ContainsKey('LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE')) { [long] $e['LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE'] } else { $normalAuth }
    [pscustomobject]@{ User = $user; Auth = $auth }
})
$upCommand = if ($Ha) { '.\scripts\lms.ps1 up -Ha' } else { '.\scripts\lms.ps1 up' }
$limitText = ($limits | ForEach-Object { "$($_.User)/min per user, $($_.Auth)/min per IP on /auth/**" } | Select-Object -Unique) -join '; '
Write-Host "Gateway rate limits: $limitText ($($gateways.Count) gateway container(s), $mode mode)."

if ($Test -eq 'stress') {
    $bad = @($limits | Where-Object { $_.User -ne $normalUser -or $_.Auth -ne $normalAuth })
    if ($bad.Count -gt 0) {
        Write-Host ''
        Write-Host 'The stress test runs with the NORMAL limits (NFR-005 expects their 429s). Restart the stack without the overrides:' -ForegroundColor Yellow
        Write-Host '  Remove-Item Env:LMS_RATE_LIMIT_USER_PER_MINUTE, Env:LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE -ErrorAction SilentlyContinue'
        Write-Host '  .\scripts\lms.ps1 down'
        Write-Host "  $upCommand"
        exit 1
    }
} else {
    $bad = @($limits | Where-Object { $_.User -lt $raisedMin -or $_.Auth -lt $raisedMin })
    if ($bad.Count -gt 0) {
        Write-Host ''
        Write-Host "The $Test test needs the RAISED rate limits (this run only; D-21). Restart the stack with them:" -ForegroundColor Yellow
        Write-Host "  `$env:LMS_RATE_LIMIT_USER_PER_MINUTE='100000'"
        Write-Host "  `$env:LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE='100000'"
        Write-Host "  $upCommand"
        exit 1
    }
}

# Every run starts with empty rate-limit counters (dev Redis only; revocation markers are kept).
& ([System.IO.Path]::Combine($repoRoot, 'tests', 'api', 'reset-rate-limits.ps1'))

# ---- 3. Output folder -------------------------------------------------------------------------------------
if ([string]::IsNullOrWhiteSpace($OutDir)) {
    $OutDir = [System.IO.Path]::Combine($perfDir, 'results', ('{0}-{1}-{2}' -f $Test, $mode, (Get-Date -Format 'yyyyMMdd-HHmmss')))
}
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$OutDir = (Resolve-Path -LiteralPath $OutDir).Path
$summaryFile = [System.IO.Path]::Combine($OutDir, 'summary.json')
$statsFile = [System.IO.Path]::Combine($OutDir, 'docker-stats.txt')
$resultsFile = [System.IO.Path]::Combine($OutDir, 'results.md')

# ---- 4. Run k6 --------------------------------------------------------------------------------------------
$isWindowsHost = [System.Environment]::OSVersion.Platform -eq [System.PlatformID]::Win32NT
$dockerArgs = @('run', '--rm', '--name', "lms-k6-$Test", '--network', $network,
    '-v', "${perfDir}:/perf:ro", '-v', "${OutDir}:/out",
    '-e', "BASE_URL=$baseUrl",
    '-e', 'K6_WEB_DASHBOARD=true',
    '-e', 'K6_WEB_DASHBOARD_EXPORT=/out/report.html',
    '-e', 'K6_NO_USAGE_REPORT=true')
if (-not $isWindowsHost) {
    # On Linux the container must write the bind-mounted folder as the calling user.
    $dockerArgs += @('--user', "$(& id -u):$(& id -g)")
}
$dockerArgs += @($K6Image, 'run', '--summary-export', '/out/summary.json', "/perf/$($scripts[$Test])")

if ($StatsAfterSeconds -le 0) { $StatsAfterSeconds = $defaultStatsAt[$Test] }
$statsJob = Start-Job -ScriptBlock {
    param($wait, $file)
    Start-Sleep -Seconds $wait
    $lines = & docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}' 2>$null
    $header = "docker stats --no-stream, $wait s after k6 started ($(Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))"
    (@($header, '') + @($lines)) | Set-Content -LiteralPath $file -Encoding utf8
} -ArgumentList $StatsAfterSeconds, $statsFile

Write-Host "k6 $Test test, $mode mode, $baseUrl on $network. Output: $OutDir"
$ErrorActionPreference = 'Continue'
& docker @dockerArgs
$k6Exit = $LASTEXITCODE
$ErrorActionPreference = 'Stop'

if ($statsJob.State -eq 'Running') {
    Stop-Job $statsJob   # k6 ended before the snapshot time (e.g. it failed early)
}
Remove-Job $statsJob -Force

# ---- 5. Results from summary.json ------------------------------------------------------------------------
if (-not (Test-Path -LiteralPath $summaryFile)) {
    Write-Host "No summary.json: k6 did not finish (exit code $k6Exit)." -ForegroundColor Red
    exit $(if ($k6Exit -ne 0) { $k6Exit } else { 1 })
}
$summary = Get-Content -LiteralPath $summaryFile -Raw | ConvertFrom-Json
# k6 puts setup()'s return value in the export as setup_data, and that holds the seed accounts' access tokens.
# Remove it at once, so no token is ever kept in a results folder, an artifact or the repo.
if ($null -ne $summary.PSObject.Properties['setup_data']) {
    $summary.PSObject.Properties.Remove('setup_data')
    [System.IO.File]::WriteAllText($summaryFile, ($summary | ConvertTo-Json -Depth 32), (New-Object System.Text.UTF8Encoding($false)))
}
$metrics = $summary.metrics

function Get-Value([string] $metric, [string] $stat) {
    $p = $metrics.PSObject.Properties[$metric]
    if ($null -eq $p) { return $null }
    $s = $p.Value.PSObject.Properties[$stat]
    if ($null -eq $s) { return $null }
    return [double] $s.Value
}
# A Rate's share is "value" in the legacy summary export (and "rate" in newer formats).
function Get-Rate([string] $metric) {
    $v = Get-Value $metric 'value'
    if ($null -eq $v) { $v = Get-Value $metric 'rate' }
    return $v
}
function Format-Ms($v) { if ($null -eq $v) { 'n/a' } else { '{0:N0} ms' -f $v } }
function Format-Pct($v) { if ($null -eq $v) { 'n/a' } else { '{0:N2} %' -f (100 * $v) } }
function Format-Verdict([bool] $ok) { if ($ok) { 'PASS' } else { 'MISS' } }

$out = New-Object System.Collections.Generic.List[string]
$out.Add("# k6 $Test test, $mode mode ($(Get-Date -Format 'yyyy-MM-dd HH:mm'))")
$out.Add('')
$out.Add("Rate limits: $limitText. k6 exit code: $k6Exit ($(if ($k6Exit -eq 0) { 'all thresholds passed' } elseif ($k6Exit -eq 99) { 'a threshold failed' } else { 'error' })).")
$out.Add('')

$totalReqs = Get-Value 'http_reqs' 'count'
$rps = Get-Value 'http_reqs' 'rate'
$failed = Get-Rate 'http_req_failed'
$readP95 = Get-Value 'http_req_duration{kind:read}' 'p(95)'
$writeP95 = Get-Value 'http_req_duration{kind:write}' 'p(95)'

$out.Add('| NFR | Target | Measured | Result |')
$out.Add('|---|---|---|---|')
switch ($Test) {
    'load' {
        $steady = Get-Value 'http_reqs{phase:steady}' 'count'
        $steadyRps = if ($null -ne $steady) { $steady / 300 } else { $null }
        $sagaP50 = Get-Value 'saga_duration' 'med'
        $sagaP95 = Get-Value 'saga_duration' 'p(95)'
        $out.Add("| NFR-003 reads | p95 <= 500 ms | $(Format-Ms $readP95) | $(Format-Verdict ($null -ne $readP95 -and $readP95 -lt 500)) |")
        $out.Add("| NFR-003 writes | p95 <= 800 ms | $(Format-Ms $writeP95) | $(Format-Verdict ($null -ne $writeP95 -and $writeP95 -lt 800)) |")
        $out.Add(("| NFR-004 throughput (whole run, k6 threshold) | >= 200 req/s | {0:N1} req/s | {1} |" -f $rps, (Format-Verdict ($rps -ge 200))))
        if ($null -ne $steadyRps) {
            $out.Add(("| NFR-004 throughput (5-min hold at 100 VUs) | >= 200 req/s | {0:N1} req/s | {1} |" -f $steadyRps, (Format-Verdict ($steadyRps -ge 200))))
        }
        $out.Add("| NFR-004 errors | < 1 % | $(Format-Pct $failed) | $(Format-Verdict ($failed -lt 0.01)) |")
        $out.Add("| NFR-011 saga | p95 <= 5 s | $(Format-Ms $sagaP95) (p50 $(Format-Ms $sagaP50)) | $(Format-Verdict ($null -ne $sagaP95 -and $sagaP95 -lt 5000)) |")
    }
    'stress' {
        $p95 = Get-Value 'http_req_duration' 'p(95)'
        $tmo = Get-Value 'timeouts' 'count'
        $out.Add("| NFR-005 answer time, 429/503 included | p95 < 1 s | $(Format-Ms $p95) | $(Format-Verdict ($null -ne $p95 -and $p95 -lt 1000)) |")
        $out.Add("| NFR-005 no hangs | 0 timeouts (10 s) | $tmo | $(Format-Verdict ($tmo -lt 1)) |")
        $out.Add("| 429 share (rate limited) | expected | $(Format-Pct (Get-Rate 'rate_limited')) | info |")
        $out.Add("| 503 share | expected | $(Format-Pct (Get-Rate 'unavailable')) | info |")
        $out.Add("| failed (not 2xx/3xx/429) | info | $(Format-Pct $failed) | info |")
    }
    'smoke' {
        $out.Add("| NFR-003 reads (50 VUs, 60 s) | p95 <= 500 ms | $(Format-Ms $readP95) | $(Format-Verdict ($null -ne $readP95 -and $readP95 -lt 500)) |")
        $out.Add("| errors | < 1 % | $(Format-Pct $failed) | $(Format-Verdict ($failed -lt 0.01)) |")
    }
}
$out.Add('')
$out.Add(("Requests: {0:N0} in total, {1:N1}/s over the whole run. 429: {2:N0}. 503: {3:N0}. Timeouts: {4:N0}." -f `
    $totalReqs, $rps, (Get-Value 'http_reqs{status:429}' 'count'), (Get-Value 'http_reqs{status:503}' 'count'), (Get-Value 'timeouts' 'count')))
$out.Add('')

# Per endpoint, by request count.
$rows = foreach ($p in $metrics.PSObject.Properties) {
    if ($p.Name -match '^http_reqs\{name:(.+)\}$') {
        $name = $Matches[1]
        $count = [double] $p.Value.count
        if ($count -gt 0) {
            $d = "http_req_duration{name:$name}"
            [pscustomobject]@{
                Endpoint = $name; Count = $count
                Med = Get-Value $d 'med'; P95 = Get-Value $d 'p(95)'; P99 = Get-Value $d 'p(99)'; Max = Get-Value $d 'max'
            }
        }
    }
}
$out.Add('| Endpoint | Requests | p50 | p95 | p99 | max |')
$out.Add('|---|---:|---:|---:|---:|---:|')
foreach ($row in ($rows | Sort-Object Count -Descending | Select-Object -First 10)) {
    $out.Add(("| {0} | {1:N0} | {2} | {3} | {4} | {5} |" -f $row.Endpoint, $row.Count, (Format-Ms $row.Med), (Format-Ms $row.P95), (Format-Ms $row.P99), (Format-Ms $row.Max)))
}
$out.Add('')

# Statuses.
$statusRows = foreach ($p in $metrics.PSObject.Properties) {
    if ($p.Name -match '^http_reqs\{status:(\d+)\}$' -and [double] $p.Value.count -gt 0) {
        [pscustomobject]@{ Status = [int] $Matches[1]; Count = [double] $p.Value.count }
    }
}
$out.Add('| Status | Requests | Share |')
$out.Add('|---:|---:|---:|')
foreach ($row in ($statusRows | Sort-Object Status)) {
    $out.Add(("| {0} | {1:N0} | {2:N2} % |" -f $row.Status, $row.Count, (100 * $row.Count / $totalReqs)))
}
$out.Add('')

# Saga outcomes.
$outcomes = foreach ($o in 'CONFIRMED', 'REJECTED', 'timeout', 'rate_limited') {
    $c = Get-Value "saga_outcome{outcome:$o}" 'count'
    if ($null -ne $c -and $c -gt 0) { "$o $c" }
}
if ($outcomes) {
    $out.Add("Sagas: $($outcomes -join ', '). Client-side saga time p50 $(Format-Ms (Get-Value 'saga_duration' 'med')), p95 $(Format-Ms (Get-Value 'saga_duration' 'p(95)')); server-side (decidedAt - requestedAt) p50 $(Format-Ms (Get-Value 'saga_server_duration' 'med')), p95 $(Format-Ms (Get-Value 'saga_server_duration' 'p(95)')).")
    $out.Add('')
}

# Stress: per load level.
if ($Test -eq 'stress') {
    $out.Add('| Active VUs (up to) | Requests | 429 share | 503 share | p95 |')
    $out.Add('|---:|---:|---:|---:|---:|')
    foreach ($v in 50, 100, 150, 200, 250, 300) {
        $c = Get-Value "http_reqs{vus:$v}" 'count'
        if ($null -ne $c -and $c -gt 0) {
            $out.Add(("| {0} | {1:N0} | {2} | {3} | {4} |" -f $v, $c, (Format-Pct (Get-Rate "rate_limited{vus:$v}")), (Format-Pct (Get-Rate "unavailable{vus:$v}")), (Format-Ms (Get-Value "http_req_duration{vus:$v}" 'p(95)'))))
        }
    }
    $out.Add('')
}

if (Test-Path -LiteralPath $statsFile) {
    $out.Add('```')
    foreach ($line in (Get-Content -LiteralPath $statsFile)) { $out.Add($line) }
    $out.Add('```')
}

$out | Set-Content -LiteralPath $resultsFile -Encoding utf8
Write-Host ''
$out | ForEach-Object { Write-Host $_ }
Write-Host ''
Write-Host "Saved: $resultsFile, summary.json, report.html, docker-stats.txt"
exit $k6Exit
