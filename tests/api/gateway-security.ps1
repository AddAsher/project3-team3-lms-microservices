<#
.SYNOPSIS
    End-to-end check of the gateway's security (M3: P3-GW-002, P3-GW-003, P3-GW-004) on the running dev stack.

.DESCRIPTION
    Eleven checks, one PASS/FAIL line each, all through the gateway:
       1. no token -> 401 UNAUTHORIZED, WWW-Authenticate: Bearer, X-Rejected-By: api-gateway;
       2. a garbage token -> 401 INVALID_TOKEN from the gateway;
       3. learner1 with a forged "X-User-Roles: ADMIN" header -> GET /admin/users still 403;
       4. learner1 GET /admin/users -> 403 FORBIDDEN from the gateway (X-Rejected-By);
       5. learner1 PATCH /admin/users/{id}/roles with broken JSON -> 403 (the gateway never reads the body);
       6. trainer1 POST /courses with a valid body -> 201 from course-service, no X-Rejected-By;
       7. admin1 GET /admin/users -> 200;
       8. revocation: a throwaway learner signs in, admin1 changes its roles, its old access token gets
          401 TOKEN_REVOKED within 10 s (polled; the time is printed), and signing in again works;
       9. 101 quick requests with one token -> at least one 429 RATE_LIMITED with Retry-After;
      10. 21 quick sign-ins with an unknown email -> at least one 429 RATE_LIMITED with Retry-After;
      11. a sign-in with a forged "X-Forwarded-For: 203.0.113.99" is counted under the real client IP: the
          only sign-in bucket in Redis is neither the forged IP nor the HA edge's IP (D-17, D-18).
    Checks 9 and 10 send their requests at the same time, so the bucket can't refill in between.

    Seed users are only read (learner1, trainer1 and admin1 sign in; trainer1 creates a draft course).
    Every user that is changed is a fresh one with a random email, and the sign-ins of check 10 use an
    email nobody has, so no account is locked. The rate-limit buckets are emptied before and after
    (reset-rate-limits.ps1, dev only), so this and the other API scripts can run back to back.
    Exits 1 if any check fails. Windows PowerShell 5.1 and PowerShell 7.

.PARAMETER Gateway
    Gateway base URL. Default http://localhost:8080.

.PARAMETER SkipRateLimitReset
    Don't empty the dev stack's rate-limit buckets (e.g. against an environment that isn't the local stack).

.EXAMPLE
    .\tests\api\gateway-security.ps1
#>
param(
    [string] $Gateway = 'http://localhost:8080',
    [switch] $SkipRateLimitReset
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:failures = 0
$SeedPassword = 'Password123!'

# Invoke-WebRequest throws on 4xx/5xx in PowerShell 5.1; this returns status, headers and body either way.
# Same approach as identity-flow.ps1, plus extra request headers.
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
    $params = @{ Method = $Method; Uri = $Url; Headers = $all; UseBasicParsing = $true; TimeoutSec = 15 }
    if ($null -ne $Json -and $Json -ne '') {
        $params['ContentType'] = 'application/json; charset=utf-8'
        $params['Body'] = [System.Text.Encoding]::UTF8.GetBytes($Json)
    }
    try {
        $response = Invoke-WebRequest @params
        $body = [System.Text.Encoding]::UTF8.GetString($response.RawContentStream.ToArray())
        return [pscustomobject]@{ Status = [int] $response.StatusCode; Headers = $response.Headers; Body = $body }
    } catch [System.Net.WebException] {
        $errorResponse = $_.Exception.Response
        if ($null -eq $errorResponse) {
            return [pscustomobject]@{ Status = 0; Headers = @{}; Body = $_.Exception.Message }
        }
        $body = ''
        if ($null -ne $_.ErrorDetails) { $body = [string] $_.ErrorDetails.Message }
        if (-not $body) {
            # 5.1 sometimes leaves ErrorDetails empty: read the body itself.
            $stream = $errorResponse.GetResponseStream()
            if ($stream.CanSeek) { $stream.Position = 0 }
            $body = (New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)).ReadToEnd()
        }
        return [pscustomobject]@{ Status = [int] $errorResponse.StatusCode; Headers = $errorResponse.Headers; Body = $body }
    } catch {
        # PowerShell 7 throws HttpResponseException instead of WebException.
        $errorResponse = $_.Exception.Response
        if ($null -eq $errorResponse) {
            return [pscustomobject]@{ Status = 0; Headers = @{}; Body = $_.Exception.Message }
        }
        $headers = @{}
        foreach ($h in $errorResponse.Headers) { $headers[$h.Key] = ($h.Value -join ',') }
        foreach ($h in $errorResponse.Content.Headers) { $headers[$h.Key] = ($h.Value -join ',') }
        return [pscustomobject]@{ Status = [int] $errorResponse.StatusCode; Headers = $headers; Body = [string] $_.ErrorDetails.Message }
    }
}

# Sends $Count copies of one request at the same time (HttpClient), and returns status, Retry-After,
# X-Rejected-By and error code of each. Invoke-WebRequest one by one is too slow: the bucket would refill.
function Invoke-Burst {
    param([string] $Method, [string] $Url, [int] $Count, [string] $Token = $null, [string] $Json = $null, [hashtable] $Headers = @{})
    Add-Type -AssemblyName System.Net.Http
    # .NET Framework allows 2 connections per host by default.
    [System.Net.ServicePointManager]::DefaultConnectionLimit = 64
    $client = New-Object System.Net.Http.HttpClient
    $client.Timeout = [TimeSpan]::FromSeconds(30)
    try {
        $tasks = @()
        for ($i = 0; $i -lt $Count; $i++) {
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
        [System.Threading.Tasks.Task]::WaitAll([System.Threading.Tasks.Task[]] $tasks)
        $results = @()
        foreach ($task in $tasks) {
            $response = $task.Result
            $retryAfter = $null
            if ($null -ne $response.Headers.RetryAfter -and $null -ne $response.Headers.RetryAfter.Delta) {
                $retryAfter = [int] $response.Headers.RetryAfter.Delta.TotalSeconds
            }
            $rejectedBy = $null
            if ($response.Headers.Contains('X-Rejected-By')) { $rejectedBy = @($response.Headers.GetValues('X-Rejected-By')) -join ',' }
            $code = Get-Field (ConvertFrom-JsonOrNull $response.Content.ReadAsStringAsync().Result) 'code'
            $results += [pscustomobject]@{ Status = [int] $response.StatusCode; RetryAfter = $retryAfter; RejectedBy = $rejectedBy; Code = $code }
            $response.Dispose()
        }
        return $results
    } finally {
        $client.Dispose()
    }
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

function Summarize-Burst($results) {
    $groups = $results | Group-Object Status | ForEach-Object { '{0}x{1}' -f $_.Count, $_.Name }
    return ($groups -join ', ')
}

function Test-Burst([string] $label, $results) {
    $limited = @($results | Where-Object { $_.Status -eq 429 })
    $first = $null
    if ($limited.Count -gt 0) { $first = $limited[0] }
    $ok = $null -ne $first -and $first.RetryAfter -ge 1 -and $first.RejectedBy -eq 'api-gateway' -and $first.Code -eq 'RATE_LIMITED'
    $detail = 'statuses: {0}' -f (Summarize-Burst $results)
    if ($null -ne $first) {
        $detail += ("; first 429: Retry-After '{0}', X-Rejected-By '{1}', code '{2}'" -f $first.RetryAfter, $first.RejectedBy, $first.Code)
    }
    Write-Check $ok $label $detail
    if ($ok) { Write-Host ("      {0}; Retry-After {1} s" -f (Summarize-Burst $results), $first.RetryAfter) }
}

Write-Host "Gateway security checks against $Gateway"
if (-not $SkipRateLimitReset) { & "$PSScriptRoot\reset-rate-limits.ps1" }

$learner = Get-AccessToken 'learner1@lms.test'
$trainer = Get-AccessToken 'trainer1@lms.test'
$admin = Get-AccessToken 'admin1@lms.test'
if (-not ($learner -and $trainer -and $admin)) {
    Write-Host 'FAIL  could not sign in as learner1, trainer1 and admin1 (is the stack up?)' -ForegroundColor Red
    exit 1
}

# 1. no token
$r = Invoke-Http -Url "$Gateway/api/v1/users/me"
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

# 9. per-user limit (100/min): 101 requests at once with one token (the fresh user's, so no seed user is limited)
$results = Invoke-Burst -Method GET -Url "$Gateway/api/v1/course/info" -Count 101 -Token $newToken
Test-Burst '9. 101 quick requests with one token -> 429 RATE_LIMITED + Retry-After' $results

# 10. sign-in limit per IP (20/min): 21 sign-ins at once with an email nobody has
$unknown = '{"email":"' + (New-Email 'gw-nobody') + '","password":"Wrong-password-1"}'
$results = Invoke-Burst -Method POST -Url "$Gateway/api/v1/auth/login" -Count 21 -Json $unknown
Test-Burst '10. 21 quick sign-ins -> 429 RATE_LIMITED + Retry-After' $results

# 11. a forged X-Forwarded-For does not pick the sign-in bucket: the gateway trusts X-Forwarded-For only from
#     its trusted proxies (none in the normal mode; the edge network in HA mode, D-18). Reads the bucket key
#     from the dev Redis, so it needs Docker and the local stack, like reset-rate-limits.ps1.
if ($SkipRateLimitReset) {
    Write-Host 'SKIP  11. forged X-Forwarded-For (needs the dev stack Redis; -SkipRateLimitReset was given)' -ForegroundColor Yellow
} else {
    & "$PSScriptRoot\reset-rate-limits.ps1" | Out-Null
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

if (-not $SkipRateLimitReset) { & "$PSScriptRoot\reset-rate-limits.ps1" }

if ($script:failures -gt 0) {
    Write-Host ("{0} check(s) failed." -f $script:failures) -ForegroundColor Red
    exit 1
}
Write-Host 'All gateway security checks passed.' -ForegroundColor Green
exit 0
