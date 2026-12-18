<#
.SYNOPSIS
    End-to-end check of the gateway's security (M3: P3-GW-002, P3-GW-003, P3-GW-004) on the running dev stack.

.DESCRIPTION
    Twelve checks, one PASS/FAIL line each, all through the gateway:
       1. no token -> 401 UNAUTHORIZED, WWW-Authenticate: Bearer, X-Rejected-By: api-gateway;
       2. a garbage token -> 401 INVALID_TOKEN from the gateway;
       3. learner1 with a forged "X-User-Roles: ADMIN" header -> GET /admin/users still 403;
       4. learner1 GET /admin/users -> 403 FORBIDDEN from the gateway (X-Rejected-By);
       5. learner1 PATCH /admin/users/{id}/roles with broken JSON -> 403 (the gateway never reads the body);
       6. trainer1 POST /courses with a valid body -> 201 from course-service, no X-Rejected-By;
       7. admin1 GET /admin/users -> 200;
       8. revocation: a throwaway learner signs in, admin1 changes its roles, its old access token gets
          401 TOKEN_REVOKED within 10 s (polled; the time is printed), and signing in again works;
       9. quick requests with one token -> at least one 429 RATE_LIMITED with Retry-After, and no more let
          through than 100/min allows;
      10. quick sign-ins with an unknown email -> at least one 429 RATE_LIMITED with Retry-After, and no more
          let through than 20/min allows;
      11. a sign-in with a forged "X-Forwarded-For: 203.0.113.99" is counted under the real client IP: the
          only sign-in bucket in Redis is neither the forged IP nor the HA edge's IP (D-17, D-18).
      12. security headers (P3-SEC-001, D-20) on the 401 of check 1 and the 200 of check 7, once each:
          Content-Security-Policy "default-src 'none'; frame-ancestors 'none'", Referrer-Policy no-referrer,
          X-Content-Type-Options nosniff, Permissions-Policy, X-Frame-Options DENY; no HSTS over HTTP, and over
          HTTPS (the stage / prod-like edge, D-22) exactly one Strict-Transport-Security: max-age=31536000.
    Checks 9 and 10 send their requests 20 at a time, batch after batch, until one batch gets a 429. The
    bucket refills while they run, so they allow the limit plus the refill for the time taken (plus one).
    Requests that time out (60 s each) or fail are counted on their own and printed; they never count as let
    through. An unexpected exception anywhere prints a FAIL line and exits 1.

    Seed users are only read (learner1, trainer1 and admin1 sign in; trainer1 creates a draft course).
    Every user that is changed is a fresh one with a random email, and the sign-ins of check 10 use an
    email nobody has, so no account is locked. The rate-limit buckets are emptied before and after
    (reset-rate-limits.ps1, dev only), so this and the other API scripts can run back to back.
    Exits 1 if any check fails. Windows PowerShell 5.1 and PowerShell 7.

.PARAMETER Gateway
    Gateway base URL. Default http://localhost:8080. Alias -BaseUrl: https://localhost:8443 in stage and prod-like (ASSUMPTIONS D-22).

.PARAMETER SkipCertificateCheck
    Accept any TLS certificate (the self-signed one of the stage / prod-like edge). Windows PowerShell 5.1 and 7.

.PARAMETER SkipRateLimitReset
    Don't empty the dev stack's rate-limit buckets (e.g. against an environment that isn't the local stack).

.EXAMPLE
    .\tests\api\gateway-security.ps1
#>
param(
    [Alias('BaseUrl')]
    [string] $Gateway = 'http://localhost:8080',
    [switch] $SkipCertificateCheck,
    [switch] $SkipRateLimitReset
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:failures = 0
$SeedPassword = 'Password123!'

# Any exception no check caught: a FAIL line with the script line, then the buckets are emptied and the
# script exits 1, instead of stopping with a PowerShell error record.
trap {
    $script:failures++
    Write-Host ("FAIL  unexpected error at line {0}: {1}" -f $_.InvocationInfo.ScriptLineNumber, $_.Exception.Message) -ForegroundColor Red
    if (-not $SkipRateLimitReset) {
        try { & ([System.IO.Path]::Combine($PSScriptRoot, 'reset-rate-limits.ps1')) | Out-Null } catch { }
    }
    Write-Host ("{0} check(s) failed." -f $script:failures) -ForegroundColor Red
    exit 1
}

# Status, headers and body for any status: lib/http.ps1, one code path for PowerShell 5.1 and 7.
# -SkipCertificateCheck: accept the self-signed certificate of the stage / prod-like edge (D-22).
$LmsSkipCertificateCheck = [bool] $SkipCertificateCheck
. ([System.IO.Path]::Combine($PSScriptRoot, 'lib', 'http.ps1'))

function Invoke-Http {
    param(
        [string] $Method = 'GET',
        [string] $Url,
        [string] $Json = $null,
        [string] $Token = $null,
        [hashtable] $Headers = @{}
    )
    $all = @{}
    foreach ($key in $Headers.Keys) { $all[$key] = $Headers[$key] }
    if ($Token) { $all['Authorization'] = "Bearer $Token" }
    return Send-LmsHttp -Method $Method -Url $Url -Json $Json -Headers $all -TimeoutSec 15
}

# Sends up to $Count copies of one request, $Parallel at a time (HttpClient), and returns one result per
# request: Status (null when there was no answer), Outcome ('response', 'timeout' or 'error'), Retry-After,
# X-Rejected-By, error code and Error (the message when there was no answer). With -UntilLimited it stops
# after the first batch that got a 429. Invoke-WebRequest one by one is too slow: the bucket would refill.
# Batches keep a small CI runner (2 CPUs, the whole stack) from timing out requests: 101 at once did (CI #2).
function Invoke-Burst {
    param(
        [string] $Method, [string] $Url, [int] $Count, [string] $Token = $null, [string] $Json = $null,
        [hashtable] $Headers = @{}, [int] $Parallel = 20, [int] $TimeoutSec = 60, [switch] $UntilLimited
    )
    Add-Type -AssemblyName System.Net.Http
    # .NET Framework allows 2 connections per host by default.
    [System.Net.ServicePointManager]::DefaultConnectionLimit = 64
    $client = New-Object System.Net.Http.HttpClient((New-LmsHttpHandler))
    $client.Timeout = [TimeSpan]::FromSeconds($TimeoutSec)
    $results = @()
    try {
        while ($results.Count -lt $Count) {
            $tasks = @()
            $size = [math]::Min($Parallel, $Count - $results.Count)
            for ($i = 0; $i -lt $size; $i++) {
                $request = New-Object System.Net.Http.HttpRequestMessage((New-Object System.Net.Http.HttpMethod($Method)), $Url)
                if ($Token) {
                    $request.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue('Bearer', $Token)
                }
                foreach ($h in $Headers.Keys) { [void] $request.Headers.TryAddWithoutValidation($h, [string] $Headers[$h]) }
                if ($Json) {
                    $request.Content = New-Object System.Net.Http.StringContent($Json, [System.Text.Encoding]::UTF8, 'application/json')
                }
                $tasks += $client.SendAsync($request)
            }
            try {
                [System.Threading.Tasks.Task]::WaitAll([System.Threading.Tasks.Task[]] $tasks)
            } catch [System.Management.Automation.MethodInvocationException] {
                # An AggregateException: some requests timed out or failed. Each task is looked at below.
                if ($_.Exception.InnerException -isnot [System.AggregateException]) { throw }
            }
            foreach ($task in $tasks) {
                $results += Read-BurstResult $task
            }
            if ($UntilLimited -and @($results | Where-Object { $_.Status -eq 429 }).Count -gt 0) { break }
        }
        return $results
    } finally {
        $client.Dispose()
    }
}

# One result of Invoke-Burst from a finished SendAsync task.
function Read-BurstResult($task) {
    $result = [pscustomobject]@{ Status = $null; Outcome = 'response'; RetryAfter = $null; RejectedBy = $null; Code = $null; Error = $null }
    if ($task.IsCanceled) {
        $result.Outcome = 'timeout'
        $result.Error = 'the request was canceled (HttpClient timeout)'
        return $result
    }
    if ($task.IsFaulted) {
        $base = $task.Exception.GetBaseException()
        if ($base -is [System.OperationCanceledException] -or $base -is [System.TimeoutException]) {
            $result.Outcome = 'timeout'
        } else {
            $result.Outcome = 'error'
        }
        $result.Error = $base.Message
        return $result
    }
    $response = $task.Result
    try {
        $result.Status = [int] $response.StatusCode
        if ($null -ne $response.Headers.RetryAfter -and $null -ne $response.Headers.RetryAfter.Delta) {
            $result.RetryAfter = [int] $response.Headers.RetryAfter.Delta.TotalSeconds
        }
        if ($response.Headers.Contains('X-Rejected-By')) { $result.RejectedBy = @($response.Headers.GetValues('X-Rejected-By')) -join ',' }
        $result.Code = Get-Field (ConvertFrom-JsonOrNull $response.Content.ReadAsStringAsync().Result) 'code'
    } finally {
        $response.Dispose()
    }
    return $result
}

function ConvertFrom-JsonOrNull([string] $text) {
    if ([string]::IsNullOrWhiteSpace($text)) { return $null }
    try { return $text | ConvertFrom-Json } catch { return $null }
}

function Get-Field($object, [string] $name) {
    if ($null -eq $object) { return $null }
    $property = $object.PSObject.Properties[$name]
    if ($null -eq $property) { return $null }
    return $property.Value
}

function Get-Header($Headers, [string] $Name) {
    $value = $Headers[$Name]
    if ($null -eq $value) { return $null }
    return (@($value) -join ',')
}

function Write-Check([bool] $ok, [string] $label, [string] $detail) {
    if ($ok) {
        Write-Host ("PASS  {0}" -f $label) -ForegroundColor Green
    } else {
        $script:failures++
        Write-Host ("FAIL  {0}: {1}" -f $label, $detail) -ForegroundColor Red
    }
}

# Status, X-Rejected-By and body for a FAIL line, with token values hidden.
function Show([object] $r) {
    $body = [string] $r.Body -replace '"(accessToken|refreshToken)"\s*:\s*"[^"]*"', '"$1":"<redacted>"'
    if ($body.Length -gt 300) { $body = $body.Substring(0, 300) + '...' }
    return ("HTTP {0} X-Rejected-By '{1}' {2}" -f $r.Status, (Get-Header $r.Headers 'X-Rejected-By'), $body)
}

function Get-Code([object] $r) {
    return Get-Field (ConvertFrom-JsonOrNull $r.Body) 'code'
}

function From-Gateway([object] $r) {
    return (Get-Header $r.Headers 'X-Rejected-By') -eq 'api-gateway'
}

function New-Email([string] $prefix) {
    return ('{0}-{1}@example.test' -f $prefix, [guid]::NewGuid().ToString('N').Substring(0, 12))
}

function Login-User([string] $email, [string] $password) {
    $json = '{"email":"' + $email + '","password":"' + $password + '"}'
    return Invoke-Http -Method POST -Url "$Gateway/api/v1/auth/login" -Json $json
}

function Get-AccessToken([string] $email) {
    return Get-Field (ConvertFrom-JsonOrNull (Login-User $email $SeedPassword).Body) 'accessToken'
}

# "100x200, 20x429, 2xtimeout": HTTP statuses, then requests without an answer by outcome.
function Summarize-Burst($results) {
    $labels = $results | ForEach-Object { if ($null -ne $_.Status) { [string] $_.Status } else { $_.Outcome } }
    $groups = $labels | Group-Object | ForEach-Object { '{0}x{1}' -f $_.Count, $_.Name }
    return ($groups -join ', ')
}

# Runs a burst (a script block returning Invoke-Burst results) against a limit of $PerMinute requests a
# minute, and checks that the limit holds:
#   - at least one 429 RATE_LIMITED from the gateway with Retry-After >= 1 s;
#   - no more requests got through than the limit allows: the bucket holds $PerMinute requests and refills
#     $PerMinute a minute while the burst runs, so at most $PerMinute + ceil($PerMinute * seconds / 60) + 1
#     (one for rounding). Requests that timed out or failed are counted on their own, never as let through;
#     they can only lower the count, so they can't make a broken limit pass.
# Any exception becomes a FAIL line for this check, and the next checks still run.
function Test-Burst([string] $label, [int] $PerMinute, [scriptblock] $Burst) {
    try {
        $watch = [System.Diagnostics.Stopwatch]::StartNew()
        $results = @(& $Burst)
        $seconds = $watch.Elapsed.TotalSeconds
    } catch {
        Write-Check $false $label ("unexpected error: {0}" -f $_.Exception.Message)
        return
    }
    $limited = @($results | Where-Object { $_.Status -eq 429 })
    $through = @($results | Where-Object { $null -ne $_.Status -and $_.Status -ne 429 }).Count
    $noAnswer = @($results | Where-Object { $null -eq $_.Status })
    $allowed = $PerMinute + [int] [math]::Ceiling($PerMinute * $seconds / 60) + 1
    $first = $null
    if ($limited.Count -gt 0) { $first = $limited[0] }
    $ok = $null -ne $first -and $first.RetryAfter -ge 1 -and $first.RejectedBy -eq 'api-gateway' -and $first.Code -eq 'RATE_LIMITED' `
        -and $through -le $allowed
    $summary = '{0} requests in {1:0.0} s: {2}; {3} let through (at most {4} allowed)' -f `
        $results.Count, $seconds, (Summarize-Burst $results), $through, $allowed
    if ($noAnswer.Count -gt 0) {
        $summary += ('; {0} without an answer, e.g. {1}' -f $noAnswer.Count, $noAnswer[0].Error)
    }
    $detail = $summary
    if ($null -ne $first) {
        $detail += ("; first 429: Retry-After '{0}', X-Rejected-By '{1}', code '{2}'" -f $first.RetryAfter, $first.RejectedBy, $first.Code)
    } else {
        $detail += '; no 429'
    }
    Write-Check $ok $label $detail
    if ($ok) { Write-Host ("      {0}; Retry-After {1} s" -f $summary, $first.RetryAfter) }
}

Write-Host "Gateway security checks against $Gateway"
if (-not $SkipRateLimitReset) { & ([System.IO.Path]::Combine($PSScriptRoot, 'reset-rate-limits.ps1')) }

$learner = Get-AccessToken 'learner1@lms.test'
$trainer = Get-AccessToken 'trainer1@lms.test'
$admin = Get-AccessToken 'admin1@lms.test'
if (-not ($learner -and $trainer -and $admin)) {
    Write-Host 'FAIL  could not sign in as learner1, trainer1 and admin1 (is the stack up?)' -ForegroundColor Red
    exit 1
}

# 1. no token
$r = Invoke-Http -Url "$Gateway/api/v1/users/me"
$noToken = $r
Write-Check ($r.Status -eq 401 -and (Get-Code $r) -eq 'UNAUTHORIZED' -and (Get-Header $r.Headers 'WWW-Authenticate') -eq 'Bearer' -and (From-Gateway $r)) `
    '1. no token -> 401 UNAUTHORIZED from the gateway' (Show $r)

# 2. garbage token
$r = Invoke-Http -Url "$Gateway/api/v1/users/me" -Token 'not-a-real-token'
Write-Check ($r.Status -eq 401 -and (Get-Code $r) -eq 'INVALID_TOKEN' -and (From-Gateway $r)) `
    '2. garbage token -> 401 INVALID_TOKEN' (Show $r)

# 3. a forged role header changes nothing: the gateway reads roles from the token only
$r = Invoke-Http -Url "$Gateway/api/v1/admin/users" -Token $learner -Headers @{ 'X-User-Roles' = 'ADMIN'; 'X-User-Id' = '00000000-0000-4000-8000-000000000001' }
Write-Check ($r.Status -eq 403 -and (From-Gateway $r)) '3. learner1 + forged X-User-Roles: ADMIN -> GET /admin/users 403' (Show $r)

# 4. wrong role
$r = Invoke-Http -Url "$Gateway/api/v1/admin/users" -Token $learner
Write-Check ($r.Status -eq 403 -and (Get-Code $r) -eq 'FORBIDDEN' -and (From-Gateway $r)) `
    '4. learner1 GET /admin/users -> 403 FORBIDDEN from the gateway' (Show $r)

# 5. wrong role and a broken body: 403 (not 400), the request never reaches identity-service
$r = Invoke-Http -Method PATCH -Url "$Gateway/api/v1/admin/users/00000000-0000-4000-8000-000000000008/roles" -Json '{"roles": [' -Token $learner
Write-Check ($r.Status -eq 403 -and (From-Gateway $r)) '5. learner1 PATCH /admin/users/{id}/roles with broken JSON -> 403' (Show $r)

# 6. the right role gets through to the service
$course = '{"title":"Gateway check ' + [guid]::NewGuid().ToString('N').Substring(0, 8) + '","description":"Draft course created by gateway-security.ps1.","level":"BEGINNER"}'
$r = Invoke-Http -Method POST -Url "$Gateway/api/v1/courses" -Json $course -Token $trainer
Write-Check ($r.Status -eq 201 -and -not (Get-Header $r.Headers 'X-Rejected-By')) `
    '6. trainer1 POST /courses -> 201 from course-service, no X-Rejected-By' (Show $r)

# 7. admin
$r = Invoke-Http -Url "$Gateway/api/v1/admin/users?size=5" -Token $admin
$adminList = $r
Write-Check ($r.Status -eq 200) '7. admin1 GET /admin/users -> 200' (Show $r)

# 8. revocation on a role change
$email = New-Email 'gw-revoke'
$registered = Invoke-Http -Method POST -Url "$Gateway/api/v1/auth/register" `
    -Json ('{"firstName":"Gateway","lastName":"Check","email":"' + $email + '","password":"' + $SeedPassword + '"}')
$userId = Get-Field (ConvertFrom-JsonOrNull $registered.Body) 'id'
$oldToken = Get-AccessToken $email
$before = Invoke-Http -Url "$Gateway/api/v1/users/me" -Token $oldToken
# Tokens carry whole seconds, so a token issued in the same second as the change still passes (D-17).
# Wait until a later second, as a real user would be: nobody signs in and loses a role in the same second.
Start-Sleep -Milliseconds 1100
$patch = Invoke-Http -Method PATCH -Url "$Gateway/api/v1/admin/users/$userId/roles" -Json '{"roles":["LEARNER","TRAINER"]}' -Token $admin
$watch = [System.Diagnostics.Stopwatch]::StartNew()
$after = $null
do {
    $after = Invoke-Http -Url "$Gateway/api/v1/users/me" -Token $oldToken
    if ($after.Status -eq 401) { break }
    Start-Sleep -Milliseconds 200
} while ($watch.Elapsed.TotalSeconds -lt 10)
$seconds = [math]::Round($watch.Elapsed.TotalSeconds, 1)
$newToken = Get-AccessToken $email
$again = Invoke-Http -Url "$Gateway/api/v1/users/me" -Token $newToken
$revoked = $after.Status -eq 401 -and (Get-Code $after) -eq 'TOKEN_REVOKED' -and (From-Gateway $after)
Write-Check ($before.Status -eq 200 -and $patch.Status -eq 200 -and $revoked -and $again.Status -eq 200) `
    ('8. role change -> old token 401 TOKEN_REVOKED in {0} s; signing in again works' -f $seconds) `
    ("before {0}; patch {1}; old token {2}; new token {3}" -f (Show $before), (Show $patch), (Show $after), (Show $again))

# 9. per-user limit (100/min): quick requests with one token (the fresh user's, so no seed user is limited),
#    20 at a time, until a 429; at most 220.
Test-Burst '9. quick requests with one token -> 429 RATE_LIMITED + Retry-After, at most 100/min let through' 100 {
    Invoke-Burst -Method GET -Url "$Gateway/api/v1/course/info" -Count 220 -Token $newToken -UntilLimited
}

# 10. sign-in limit per IP (20/min): quick sign-ins with an email nobody has, 20 at a time, until a 429; at most 60.
$unknown = '{"email":"' + (New-Email 'gw-nobody') + '","password":"Wrong-password-1"}'
Test-Burst '10. quick sign-ins -> 429 RATE_LIMITED + Retry-After, at most 20/min let through' 20 {
    Invoke-Burst -Method POST -Url "$Gateway/api/v1/auth/login" -Count 60 -Json $unknown -UntilLimited
}

# 11. a forged X-Forwarded-For does not pick the sign-in bucket: the gateway trusts X-Forwarded-For only from
#     its trusted proxies (none in the normal mode; the edge network in HA mode, D-18). Reads the bucket key
#     from the dev Redis, so it needs Docker and the local stack, like reset-rate-limits.ps1.
if ($SkipRateLimitReset) {
    Write-Host 'SKIP  11. forged X-Forwarded-For (needs the dev stack Redis; -SkipRateLimitReset was given)' -ForegroundColor Yellow
} else {
    & ([System.IO.Path]::Combine($PSScriptRoot, 'reset-rate-limits.ps1')) | Out-Null
    $spoofed = '203.0.113.99'
    $results = Invoke-Burst -Method POST -Url "$Gateway/api/v1/auth/login" -Count 1 -Json $unknown -Headers @{ 'X-Forwarded-For' = $spoofed }
    $ErrorActionPreference = 'Continue'
    $keys = @(& docker exec lms-redis-1 redis-cli --scan --pattern 'request_rate_limiter.*auth-ip*' 2>$null)
    $edgeIps = @()
    foreach ($id in @(& docker ps -q --filter 'label=com.docker.compose.project=lms' --filter 'label=com.docker.compose.service=edge' 2>$null)) {
        $edgeIps += @((& docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' $id) -split ' ' | Where-Object { $_ })
    }
    $ErrorActionPreference = 'Stop'
    $ips = @($keys | ForEach-Object { if ($_ -match 'auth-ip\.([^}]+)\}') { $Matches[1] } } | Select-Object -Unique)
    $ok = $results[0].Status -eq 401 -and $ips.Count -eq 1 -and $ips[0] -ne $spoofed -and $edgeIps -notcontains $ips[0]
    Write-Check $ok '11. forged X-Forwarded-For -> sign-in bucket keyed by the real client IP' `
        ("sign-in HTTP {0}; bucket IP(s) '{1}'; forged '{2}'; edge IP(s) '{3}'" -f $results[0].Status, ($ips -join ','), $spoofed, ($edgeIps -join ','))
    if ($ok) { Write-Host ("      bucket key IP {0} (forged {1} ignored)" -f $ips[0], $spoofed) }
}

# 12. security headers on the gateway's own 401 and on a service's 200. A header sent twice shows up here
#     as two values joined with ',' and fails the comparison.
$headerProblems = @()
foreach ($pair in @(@('401 of check 1', $noToken), @('200 of check 7', $adminList))) {
    $h = $pair[1].Headers
    $expected = [ordered]@{
        'Content-Security-Policy' = "default-src 'none'; frame-ancestors 'none'"
        'Referrer-Policy'         = 'no-referrer'
        'X-Content-Type-Options'  = 'nosniff'
        'X-Frame-Options'         = 'DENY'
    }
    foreach ($name in $expected.Keys) {
        $actual = Get-Header $h $name
        if ($actual -cne $expected[$name]) { $headerProblems += ("{0}: {1} '{2}'" -f $pair[0], $name, $actual) }
    }
    $permissions = Get-Header $h 'Permissions-Policy'
    if ($null -eq $permissions -or $permissions -notmatch 'camera=\(\)' -or $permissions -notmatch 'geolocation=\(\)') {
        $headerProblems += ("{0}: Permissions-Policy '{1}'" -f $pair[0], $permissions)
    }
    $hsts = Get-Header $h 'Strict-Transport-Security'
    if ($Gateway -like 'https://*') {
        # The TLS edge sends it, once (the gateway never does). Two copies would show up joined with ','.
        if ($hsts -cne 'max-age=31536000') { $headerProblems += ("{0}: Strict-Transport-Security '{1}' over HTTPS" -f $pair[0], $hsts) }
    } elseif ($null -ne $hsts) {
        $headerProblems += ("{0}: Strict-Transport-Security sent over plain HTTP" -f $pair[0])
    }
}
$hstsRule = if ($Gateway -like 'https://*') { 'HSTS once' } else { 'no HSTS' }
Write-Check ($headerProblems.Count -eq 0) "12. security headers (CSP, Referrer-Policy, nosniff, Permissions-Policy; $hstsRule) on 401 and 200" `
    ($headerProblems -join '; ')

if (-not $SkipRateLimitReset) { & ([System.IO.Path]::Combine($PSScriptRoot, 'reset-rate-limits.ps1')) }

if ($script:failures -gt 0) {
    Write-Host ("{0} check(s) failed." -f $script:failures) -ForegroundColor Red
    exit 1
}
Write-Host 'All gateway security checks passed.' -ForegroundColor Green
exit 0
