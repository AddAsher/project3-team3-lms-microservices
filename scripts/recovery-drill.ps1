<#
.SYNOPSIS
    Recovery drill for stage / prod-like (NFR-002: RTO <= 2 min, RPO 0 for committed writes; ASSUMPTIONS D-22).

.DESCRIPTION
    Runs against the stack that ".\scripts\lms.ps1 up -Env prod-like" (or stage) started:
      1. registers a throwaway user drill-<hex>@example.test through the HTTPS edge and signs in;
      2. kills Postgres, then measures, twice a second, until Postgres runs again, every container is healthy
         again and the user can sign in through the gateway again (RTO), with no container other than Postgres
         restarted. The user must still be there (RPO 0). Two ways to kill it (-Kill):
           crash        (default) SIGKILL to Postgres's main process from outside the Docker API, as an OOM kill
                        or a crash would: the restart policy (restart: unless-stopped) brings it back by itself;
           docker-kill  "docker kill lms-postgres-1". Docker (29.x) records that as a manual stop, so no restart
                        policy applies (ASSUMPTIONS D-22): the drill then does what the operator would,
                        "docker start lms-postgres-1", at once, and the RTO includes it;
      3. backup -> deletes the user's row in identity_db -> sign-in fails -> restore <that backup> -> the row
         is back and the user can sign in.
    Destructive: kills Postgres and replaces the six databases with the backup taken in step 3 (taken seconds
    before, so nothing else is lost on an idle stack). Asks first unless -Yes. Exits 1 if any check fails.
    Windows PowerShell 5.1 and PowerShell 7.

.PARAMETER BaseUrl
    Gateway URL through the edge. Default https://localhost:8443.

.PARAMETER Kill
    crash (default) or docker-kill; see above.

.PARAMETER Yes
    Do not ask for confirmation.

.EXAMPLE
    .\scripts\recovery-drill.ps1 -Yes
#>
param(
    [string] $BaseUrl = 'https://localhost:8443',
    [ValidateSet('crash', 'docker-kill')]
    [string] $Kill = 'crash',
    [switch] $Yes,
    [int] $TimeoutSec = 300
)

$ErrorActionPreference = 'Stop'
$LmsSkipCertificateCheck = $true   # the stage / prod-like edge uses a self-signed certificate
. (Join-Path $PSScriptRoot '..\tests\api\lib\http.ps1')

$script:failures = 0
function Write-Check([bool] $ok, [string] $label, [string] $detail) {
    if ($ok) { Write-Host "PASS  $label" -ForegroundColor Green }
    else { Write-Host "FAIL  $label  ($detail)" -ForegroundColor Red; $script:failures++ }
}

function Invoke-Docker([string[]] $DockerArgs) {
    # Windows PowerShell 5.1 turns native stderr lines into error records, fatal under "Stop": judge by exit code.
    $ErrorActionPreference = 'Continue'
    $out = & docker @DockerArgs 2>&1 | ForEach-Object { "$_" }
    if ($LASTEXITCODE -ne 0) { throw "docker $($DockerArgs -join ' ') failed: $($out -join ' ')" }
    return $out
}

function Invoke-Lms([string[]] $LmsArgs) {
    # A child process, so lms.ps1's output can be read (the backup timestamp) and its "exit" stays its own.
    $ErrorActionPreference = 'Continue'
    $exe = (Get-Process -Id $PID).Path
    $out = & $exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'lms.ps1') @LmsArgs 2>&1 | ForEach-Object { "$_" }
    $code = $LASTEXITCODE
    $out | ForEach-Object { Write-Host "      $_" }
    if ($code -ne 0) { throw "lms.ps1 $($LmsArgs -join ' ') failed (exit code $code)." }
    return $out
}

function Get-ProjectContainers {
    # name, state, health and restart count of every long-running container of the lms project
    $ids = Invoke-Docker @('ps', '-a', '-q', '--filter', 'label=com.docker.compose.project=lms', '--filter', 'label=com.docker.compose.oneoff=False')
    if (@($ids).Count -eq 0) { return @() }
    $lines = Invoke-Docker (@('inspect', '--format', '{{.Name}}|{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}|{{.RestartCount}}|{{.State.ExitCode}}|{{.State.StartedAt}}') + @($ids))
    return @($lines | ForEach-Object {
        $p = $_.Split('|')
        [pscustomobject]@{ Name = $p[0].TrimStart('/'); State = $p[1]; Health = $p[2]; Restarts = [int] $p[3]; ExitCode = [int] $p[4]; StartedAt = $p[5] }
    })
}

function Test-AllHealthy($containers) {
    foreach ($c in $containers) {
        if ($c.Name -like '*kafka-init*') { continue }      # one-shot topic creation, exits 0
        if ($c.State -ne 'running') { return $false }
        if ($c.Health -ne 'none' -and $c.Health -ne 'healthy') { return $false }
    }
    return $true
}

function Invoke-IdentitySql([string] $Sql) {
    # psql over the container's local socket (trusted inside the official image); no password leaves the secret
    return (Invoke-Docker @('exec', 'lms-postgres-1', 'psql', '-U', 'postgres', '-d', 'identity_db', '-tAc', $Sql) | Select-Object -First 1)
}

function Get-LoginStatus([string] $email, [string] $password) {
    $json = @{ email = $email; password = $password } | ConvertTo-Json -Compress
    return (Send-LmsHttp -Method POST -Url "$BaseUrl/api/v1/auth/login" -Json $json -TimeoutSec 5).Status
}

# ---- 0. Preconditions ----------------------------------------------------------------------------------------

$before = Get-ProjectContainers
if (-not ($before | Where-Object { $_.Name -eq 'lms-postgres-1' })) { throw 'No lms-postgres-1: start the stack first (.\scripts\lms.ps1 up -Env prod-like).' }
if (-not ($before | Where-Object { $_.Name -eq 'lms-edge-1' })) { throw 'No HTTPS edge: the drill is for stage and prod-like.' }
if (-not (Test-AllHealthy $before)) { throw 'Not every container is healthy; wait for "lms.ps1 ps" to settle first.' }
if (-not $Yes) {
    $answer = Read-Host 'This kills Postgres and restores the six databases from a fresh backup. Type yes to go on'
    if ($answer -ne 'yes') { Write-Host 'Cancelled.'; exit 1 }
}

# ---- 1. A committed write --------------------------------------------------------------------------------------

$email = 'drill-{0}@example.test' -f ([guid]::NewGuid().ToString('N').Substring(0, 12))
$password = 'Drill-{0}1a' -f ([guid]::NewGuid().ToString('N').Substring(0, 16))
$register = Send-LmsHttp -Method POST -Url "$BaseUrl/api/v1/auth/register" -Json (@{ firstName = 'Recovery'; lastName = 'Drill'; email = $email; password = $password } | ConvertTo-Json -Compress)
Write-Check ($register.Status -eq 201) "1. register $email" ("HTTP {0}: {1}" -f $register.Status, $register.Body)
Write-Check ((Get-LoginStatus $email $password) -eq 200) '1. the new user can sign in' 'login failed'
Write-Check ((Invoke-IdentitySql "select count(*) from users where email = '$email'") -eq '1') '1. the user row is in identity_db' 'row missing'

# ---- 2. Kill Postgres, measure recovery ------------------------------------------------------------------------

$restartsBefore = @{}
$before | ForEach-Object { $restartsBefore[$_.Name] = $_.Restarts }
$pgStartedBefore = ($before | Where-Object { $_.Name -eq 'lms-postgres-1' }).StartedAt
if ($Kill -eq 'crash') {
    $pgPid = (Invoke-Docker @('inspect', '--format', '{{.State.Pid}}', 'lms-postgres-1') | Select-Object -First 1).Trim()
    Write-Host "SIGKILL to Postgres's main process (pid $pgPid in the Docker VM), outside the Docker API ..."
    # a throwaway container in the host's pid namespace; the postgres image is already pulled and has kill
    Invoke-Docker @('run', '--rm', '--pid=host', '--entrypoint', 'kill', 'postgres:18-alpine', '-9', $pgPid) | Out-Null
    $timer = [System.Diagnostics.Stopwatch]::StartNew()
} else {
    Write-Host 'docker kill lms-postgres-1, then docker start lms-postgres-1 (the operator; no restart policy applies) ...'
    Invoke-Docker @('kill', 'lms-postgres-1') | Out-Null
    $timer = [System.Diagnostics.Stopwatch]::StartNew()
    Invoke-Docker @('start', 'lms-postgres-1') | Out-Null
}

$pgRunning = $null; $pgHealthy = $null; $allHealthy = $null; $loginBack = $null
$sawLoginFail = $false; $sawUnhealthy = @{}
while ($timer.Elapsed.TotalSeconds -lt $TimeoutSec) {
    $now = Get-ProjectContainers
    $pg = $now | Where-Object { $_.Name -eq 'lms-postgres-1' }
    foreach ($c in $now) { if ($c.Name -like '*kafka-init*') { continue }; if ($c.State -ne 'running' -or ($c.Health -ne 'none' -and $c.Health -ne 'healthy')) { $sawUnhealthy[$c.Name] = $true } }
    if ($null -eq $pgRunning -and $pg.State -eq 'running' -and $pg.StartedAt -ne $pgStartedBefore) { $pgRunning = $timer.Elapsed.TotalSeconds }
    if ($null -ne $pgRunning -and $null -eq $pgHealthy -and $pg.Health -eq 'healthy') { $pgHealthy = $timer.Elapsed.TotalSeconds }
    if ($null -ne $pgHealthy -and $null -eq $loginBack) {
        if ((Get-LoginStatus $email $password) -eq 200) { $loginBack = $timer.Elapsed.TotalSeconds } else { $sawLoginFail = $true }
    } elseif ($null -eq $pgHealthy -and $null -eq $loginBack) {
        if ((Get-LoginStatus $email $password) -ne 200) { $sawLoginFail = $true }
    }
    if ($null -ne $loginBack -and (Test-AllHealthy $now)) { $allHealthy = $timer.Elapsed.TotalSeconds; break }
    Start-Sleep -Milliseconds 500
}
$after = Get-ProjectContainers
$rto = $allHealthy
Write-Host ('      Postgres running again after {0} s, healthy after {1} s; sign-in works after {2} s; all containers healthy after {3} s.' -f `
    $(if ($pgRunning) { '{0:N1}' -f $pgRunning } else { '-' }), $(if ($pgHealthy) { '{0:N1}' -f $pgHealthy } else { '-' }),
    $(if ($loginBack) { '{0:N1}' -f $loginBack } else { '-' }), $(if ($rto) { '{0:N1}' -f $rto } else { '-' }))
if ($sawUnhealthy.Count -gt 0) { Write-Host ('      Seen not healthy during the outage: {0}' -f (($sawUnhealthy.Keys | Sort-Object) -join ', ')) }
Write-Host ('      Sign-in failed at least once during the outage: {0}' -f $sawLoginFail)
$pgAfter = $after | Where-Object { $_.Name -eq 'lms-postgres-1' }
if ($Kill -eq 'crash') {
    Write-Check ($null -ne $pgRunning -and $pgAfter.Restarts -gt $restartsBefore['lms-postgres-1']) '2. the restart policy restarted Postgres by itself (restart: unless-stopped)' 'Postgres did not come back'
} else {
    Write-Check ($null -ne $pgRunning) '2. Postgres runs again after docker start' 'Postgres did not come back'
}
$otherRestarts = @($after | Where-Object { $_.Name -ne 'lms-postgres-1' -and $restartsBefore.ContainsKey($_.Name) -and $_.Restarts -ne $restartsBefore[$_.Name] } | ForEach-Object { $_.Name })
Write-Check ($otherRestarts.Count -eq 0) '2. the services recovered without restarting (connection pools reconnect)' ("restarted: {0}" -f ($otherRestarts -join ', '))
Write-Check ($null -ne $rto -and $rto -le 120) ('2. RTO {0} s <= 120 s' -f $(if ($rto) { '{0:N1}' -f $rto } else { '>' + $TimeoutSec })) 'too slow or never recovered'
Write-Check ((Invoke-IdentitySql "select count(*) from users where email = '$email'") -eq '1') '2. RPO 0: the committed user survived the kill' 'row lost'

# ---- 3. backup -> delete -> restore ----------------------------------------------------------------------------

Write-Host 'lms.ps1 backup ...'
$backupOut = Invoke-Lms @('backup')
$stamp = ($backupOut | Select-String -Pattern 'Backup (\d{8}T\d{6}Z) done' | Select-Object -First 1).Matches.Groups[1].Value
$backupSec = ($backupOut | Select-String -Pattern 'Backup took ([\d.,]+) s' | Select-Object -First 1).Matches.Groups[1].Value
Write-Check (-not [string]::IsNullOrEmpty($stamp)) "3. backup taken ($stamp, $backupSec s)" 'no timestamp in the backup output'

Write-Host "delete from users where email = '$email' ..."
Invoke-IdentitySql "delete from users where email = '$email'" | Out-Null
Write-Check ((Invoke-IdentitySql "select count(*) from users where email = '$email'") -eq '0') '3. the row is deleted' 'still there'
Write-Check ((Get-LoginStatus $email $password) -eq 401) '3. the deleted user cannot sign in' 'sign-in did not fail'

Write-Host "lms.ps1 restore $stamp -Yes ..."
$restoreTimer = [System.Diagnostics.Stopwatch]::StartNew()
Invoke-Lms @('restore', $stamp, '-Yes') | Out-Null
$restoreSec = $restoreTimer.Elapsed.TotalSeconds
Write-Check ((Invoke-IdentitySql "select count(*) from users where email = '$email'") -eq '1') ('3. restore {0}: the row is back ({1:N1} s, stack healthy)' -f $stamp, $restoreSec) 'row missing after restore'
Write-Check ((Get-LoginStatus $email $password) -eq 200) '3. the restored user can sign in again' 'sign-in failed'

Write-Host ''
Write-Host ('Drill numbers ({5}): RTO {0:N1} s (Postgres back {1:N1} s, sign-in {2:N1} s), RPO 0, backup {3} s, restore {4:N1} s.' -f $rto, $pgHealthy, $loginBack, $backupSec, $restoreSec, $Kill)
if ($script:failures -gt 0) { Write-Host "$($script:failures) check(s) failed." -ForegroundColor Red; exit 1 }
Write-Host 'Recovery drill passed.' -ForegroundColor Green
exit 0
