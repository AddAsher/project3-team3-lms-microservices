<#
.SYNOPSIS
    End-to-end check of identity-service through the running dev stack (P3-ID-001).

.DESCRIPTION
    Ten checks, one PASS/FAIL line each, through the gateway unless said otherwise:
       1. register a new user -> 201 with Location;
       2. log in -> access token and refresh token;
       3. GET /users/me -> 200, the same user;
       4. refresh -> a new pair, and the old refresh token -> 401;
       5. learner1 calling GET /admin/users -> 403;
       6. admin1 lists users -> 200;
       7. admin1 changes a throwaway learner's roles -> 200, and that learner's old refresh token -> 401;
       8. 5 wrong passwords, then the 6th attempt -> 423 with Retry-After;
       9. GET /.well-known/jwks.json on identity-service (port 8081) -> an RS256 key with a kid
          (in HA mode, where 8081 is not published, inside an identity container with docker exec);
          (in HA mode, where 8081 is not published, inside an identity container with docker exec);
      10. the identity access token on another service: GET /api/v1/course/info -> 200
          (course-service checks it with identity's public key from the JWKS).
    Seed users are only read (learner1 and admin1 log in); every user that is changed or locked is a fresh
    one with a random email, so the seed data stays usable. Empties the dev stack's rate-limit buckets first
    (reset-rate-limits.ps1): the gateway allows 20 sign-in requests per minute per IP. Exits 1 if any check fails.
    Windows PowerShell 5.1 and PowerShell 7.

.PARAMETER Gateway
    Gateway base URL. Default http://localhost:8080.

.PARAMETER SkipRateLimitReset
    Don't empty the dev stack's rate-limit buckets first.

.PARAMETER Identity
    identity-service base URL, for the JWKS check. Default http://localhost:8081.

.EXAMPLE
    .\tests\api\identity-flow.ps1
#>
param(
    [string] $Gateway = 'http://localhost:8080',
    [string] $Identity = 'http://localhost:8081',
    [switch] $SkipRateLimitReset
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:failures = 0
$SeedPassword = 'Password123!'

# Invoke-WebRequest throws on 4xx/5xx in PowerShell 5.1; this returns status, headers and body either way.
# Same approach as smoke.ps1, plus a method, a JSON body and a bearer token.
function Invoke-Http {
    param(
        [string] $Method = 'GET',
        [string] $Url,
        [string] $Json = $null,
        [string] $Token = $null
    )
    $headers = @{}
    if ($Token) { $headers['Authorization'] = "Bearer $Token" }
    $params = @{ Method = $Method; Uri = $Url; Headers = $headers; UseBasicParsing = $true; TimeoutSec = 15 }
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
            # 5.1 sometimes leaves ErrorDetails empty (seen on a POST answered with 401): read the body itself.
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
        return [pscustomobject]@{ Status = [int] $errorResponse.StatusCode; Headers = $headers; Body = [string] $_.ErrorDetails.Message }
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

# Status and body for a FAIL line, with token values hidden: the console is not a place for credentials.
function Show([object] $r) {
    $body = [string] $r.Body -replace '"(accessToken|refreshToken)"\s*:\s*"[^"]*"', '"$1":"<redacted>"'
    if ($body.Length -gt 300) { $body = $body.Substring(0, 300) + '...' }
    return ("HTTP {0} {1}" -f $r.Status, $body)
}

function New-Email([string] $prefix) {
    return ('{0}-{1}@example.test' -f $prefix, [guid]::NewGuid().ToString('N').Substring(0, 12))
}

function Register-User([string] $email) {
    $json = '{"firstName":"Flow","lastName":"Check","email":"' + $email + '","password":"' + $SeedPassword + '"}'
    return Invoke-Http -Method POST -Url "$Gateway/api/v1/auth/register" -Json $json
}

function Login-User([string] $email, [string] $password) {
    $json = '{"email":"' + $email + '","password":"' + $password + '"}'
    return Invoke-Http -Method POST -Url "$Gateway/api/v1/auth/login" -Json $json
}

function Refresh-Token([string] $refreshToken) {
    return Invoke-Http -Method POST -Url "$Gateway/api/v1/auth/refresh" -Json ('{"refreshToken":"' + $refreshToken + '"}')
}

Write-Host "Identity flow against $Gateway"
if (-not $SkipRateLimitReset) { & "$PSScriptRoot\reset-rate-limits.ps1" }

# 1. register
$email = New-Email 'flow'
$r = Register-User $email
$user = ConvertFrom-JsonOrNull $r.Body
$location = Get-Header $r.Headers 'Location'
Write-Check ($r.Status -eq 201 -and (Get-Field $user 'email') -eq $email -and $location -like '/api/v1/admin/users/*') `
    '1. register a new user -> 201 + Location' (Show $r)

# 2. login
$r = Login-User $email $SeedPassword
$login = ConvertFrom-JsonOrNull $r.Body
$access = Get-Field $login 'accessToken'
$refresh = Get-Field $login 'refreshToken'
Write-Check ($r.Status -eq 200 -and $access -and $refresh -and (Get-Field $login 'tokenType') -eq 'Bearer') `
    '2. log in -> access and refresh tokens' (Show $r)

# 3. /users/me
$r = Invoke-Http -Url "$Gateway/api/v1/users/me" -Token $access
Write-Check ($r.Status -eq 200 -and (Get-Field (ConvertFrom-JsonOrNull $r.Body) 'email') -eq $email) `
    '3. GET /users/me -> 200, same user' (Show $r)

# 4. refresh rotates; the old refresh token is then refused
$r = Refresh-Token $refresh
$pair = ConvertFrom-JsonOrNull $r.Body
$newAccess = Get-Field $pair 'accessToken'
$newRefresh = Get-Field $pair 'refreshToken'
$old = Refresh-Token $refresh
$oldCode = Get-Field (ConvertFrom-JsonOrNull $old.Body) 'code'
Write-Check ($r.Status -eq 200 -and $newRefresh -and $newRefresh -ne $refresh -and $old.Status -eq 401 -and $oldCode -eq 'INVALID_REFRESH_TOKEN') `
    '4. refresh -> new pair; old refresh token -> 401' ("refresh {0}; old token {1}" -f (Show $r), (Show $old))

# 5. a learner can't use the admin API
$r = Login-User 'learner1@lms.test' $SeedPassword
$learnerToken = Get-Field (ConvertFrom-JsonOrNull $r.Body) 'accessToken'
$r = Invoke-Http -Url "$Gateway/api/v1/admin/users" -Token $learnerToken
Write-Check ($r.Status -eq 403) '5. learner1 GET /admin/users -> 403' (Show $r)

# 6. an admin can
$r = Login-User 'admin1@lms.test' $SeedPassword
$adminToken = Get-Field (ConvertFrom-JsonOrNull $r.Body) 'accessToken'
$r = Invoke-Http -Url "$Gateway/api/v1/admin/users?size=5" -Token $adminToken
$page = ConvertFrom-JsonOrNull $r.Body
Write-Check ($r.Status -eq 200 -and (Get-Field $page 'totalElements') -ge 27) '6. admin1 lists users -> 200' (Show $r)

# 7. role change on a throwaway learner signs it out
$throwaway = New-Email 'flow-roles'
$registered = Register-User $throwaway
$throwawayId = Get-Field (ConvertFrom-JsonOrNull $registered.Body) 'id'
$throwawayRefresh = Get-Field (ConvertFrom-JsonOrNull (Login-User $throwaway $SeedPassword).Body) 'refreshToken'
$r = Invoke-Http -Method PATCH -Url "$Gateway/api/v1/admin/users/$throwawayId/roles" -Json '{"roles":["TRAINER"]}' -Token $adminToken
$roles = Get-Field (ConvertFrom-JsonOrNull $r.Body) 'roles'
$old = Refresh-Token $throwawayRefresh
Write-Check ($r.Status -eq 200 -and (@($roles) -join ',') -eq 'TRAINER' -and $old.Status -eq 401) `
    '7. admin1 changes a learner''s roles -> 200; its old refresh token -> 401' ("patch {0}; old token {1}" -f (Show $r), (Show $old))

# 8. lockout on a fresh user
$locked = New-Email 'flow-lock'
$null = Register-User $locked
$wrong = @()
for ($i = 1; $i -le 5; $i++) { $wrong += (Login-User $locked 'Wrong-password-1').Status }
$r = Login-User $locked $SeedPassword
$retryAfter = Get-Header $r.Headers 'Retry-After'
Write-Check (($wrong -join ',') -eq '401,401,401,401,401' -and $r.Status -eq 423 -and $retryAfter -match '^\d+$') `
    '8. 5 wrong passwords, 6th attempt -> 423 + Retry-After' ("wrong: {0}; 6th: {1}; Retry-After '{2}'" -f ($wrong -join ','), (Show $r), $retryAfter)

# 9. JWKS straight from identity-service
$r = Invoke-Http -Url "$Identity/.well-known/jwks.json"
if ($r.Status -eq 0) {
    # Port 8081 is not published in HA mode (D-18): ask one identity container directly (docker exec + curl).
    $ErrorActionPreference = 'Continue'
    $id = @(& docker ps -q --filter 'label=com.docker.compose.project=lms' --filter 'label=com.docker.compose.service=identity-service' 2>$null) | Select-Object -First 1
    if ($id) {
        $body = (& docker exec $id curl -fsS 'http://localhost:8081/.well-known/jwks.json' 2>&1) -join ''
        if ($LASTEXITCODE -eq 0) { $r = [pscustomobject]@{ Status = 200; Headers = @{}; Body = $body } }
    }
    $ErrorActionPreference = 'Stop'
}
$jwks = ConvertFrom-JsonOrNull $r.Body
$key = $null
if ($null -ne (Get-Field $jwks 'keys')) { $key = @($jwks.keys)[0] }
Write-Check ($r.Status -eq 200 -and (Get-Field $key 'kid') -and (Get-Field $key 'alg') -eq 'RS256' -and $null -eq (Get-Field $key 'd')) `
    '9. GET :8081/.well-known/jwks.json -> RS256 key with kid' (Show $r)

# 10. the identity token works on another service
$r = Invoke-Http -Url "$Gateway/api/v1/course/info" -Token $newAccess
Write-Check ($r.Status -eq 200 -and (Get-Field (ConvertFrom-JsonOrNull $r.Body) 'service') -eq 'course-service') `
    '10. identity token on course-service: GET /api/v1/course/info -> 200' (Show $r)

if ($script:failures -gt 0) {
    Write-Host ("{0} check(s) failed." -f $script:failures) -ForegroundColor Red
    exit 1
}
Write-Host 'All identity checks passed.' -ForegroundColor Green
exit 0
