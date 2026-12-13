<#
.SYNOPSIS
    Smoke test for the running dev stack: everything is up and the gateway routes to the right service.

.DESCRIPTION
    Checks, printing one PASS/FAIL line each:
      1. config-server readiness (port 8888) is UP;
      2. readiness of the gateway and every service on its own port is UP;
      3. signs in once as learner1, then GET /api/v1/<pkg>/info through the gateway with that token
         returns 200 JSON whose "service" is that service's name. Only that service answers that path,
         so this proves the route is right;
      4. without a token the gateway itself answers 401 (X-Rejected-By: api-gateway);
      5. the gateway returns X-Request-Id: it keeps a valid one and generates one when it is missing.
    Empties the dev stack's rate-limit buckets first (reset-rate-limits.ps1), so the API scripts can run
    back to back. Exits 1 if any check fails, so CI can reuse it. Windows PowerShell 5.1 and PowerShell 7.

.PARAMETER Gateway
    Gateway base URL. Default http://localhost:8080.

.PARAMETER SkipRateLimitReset
    Don't empty the dev stack's rate-limit buckets first.

.PARAMETER HostName
    Host for the direct readiness checks. Default localhost.

.EXAMPLE
    .\tests\api\smoke.ps1
#>
param(
    [string] $Gateway = 'http://localhost:8080',
    [string] $HostName = 'localhost',
    [switch] $SkipRateLimitReset
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:failures = 0

# package in the path -> port and spring.application.name
$services = [ordered]@{
    'identity'     = @{ Port = 8081; Name = 'identity-service' }
    'course'       = @{ Port = 8082; Name = 'course-service' }
    'content'      = @{ Port = 8083; Name = 'content-service' }
    'enrolment'    = @{ Port = 8084; Name = 'enrolment-assessment-service' }
    'review'       = @{ Port = 8085; Name = 'review-service' }
    'notification' = @{ Port = 8086; Name = 'notification-reporting-service' }
}

# Invoke-WebRequest throws on 4xx/5xx in PowerShell 5.1; this returns status, headers and body either way.
function Invoke-Http {
    param([string] $Url, [hashtable] $Headers = @{}, [string] $Method = 'GET', [string] $Json = $null)
    $params = @{ Method = $Method; Uri = $Url; Headers = $Headers; UseBasicParsing = $true; TimeoutSec = 10 }
    if ($Json) {
        $params['ContentType'] = 'application/json; charset=utf-8'
        $params['Body'] = [System.Text.Encoding]::UTF8.GetBytes($Json)
    }
    try {
        $response = Invoke-WebRequest @params
        # Content is a byte[] for content types PowerShell doesn't know (e.g. the actuator's), so decode it ourselves.
        $body = [System.Text.Encoding]::UTF8.GetString($response.RawContentStream.ToArray())
        return [pscustomobject]@{ Status = [int] $response.StatusCode; Headers = $response.Headers; Body = $body }
    } catch [System.Net.WebException] {
        $errorResponse = $_.Exception.Response
        if ($null -eq $errorResponse) {
            return [pscustomobject]@{ Status = 0; Headers = @{}; Body = $_.Exception.Message }
        }
        # PowerShell 5.1 has already read the error body; it is in ErrorDetails.
        $body = ''
        if ($null -ne $_.ErrorDetails) { $body = [string] $_.ErrorDetails.Message }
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

function Test-Readiness([string] $label, [string] $url) {
    $r = Invoke-Http $url
    $up = $r.Status -eq 200 -and $r.Body -match '"status"\s*:\s*"UP"'
    Write-Check $up "$label readiness UP" ("HTTP {0} {1}" -f $r.Status, $r.Body)
}

function ConvertFrom-JsonOrNull([string] $text) {
    if ([string]::IsNullOrWhiteSpace($text)) { return $null }
    try { return $text | ConvertFrom-Json } catch { return $null }
}

Write-Host "Smoke test against $Gateway"
if (-not $SkipRateLimitReset) { & "$PSScriptRoot\reset-rate-limits.ps1" }

# 1. config-server
Test-Readiness 'config-server' "http://${HostName}:8888/actuator/health/readiness"

# 2. gateway and services, each on its own port
Test-Readiness 'api-gateway' "$Gateway/actuator/health/readiness"
foreach ($pkg in $services.Keys) {
    Test-Readiness "$pkg-service" ("http://{0}:{1}/actuator/health/readiness" -f $HostName, $services[$pkg].Port)
}

# 3. routing: with a token (the gateway checks it since M3), 200 JSON from the right service
$login = Invoke-Http "$Gateway/api/v1/auth/login" -Method POST -Json '{"email":"learner1@lms.test","password":"Password123!"}'
$token = $null
$loginJson = ConvertFrom-JsonOrNull $login.Body
if ($null -ne $loginJson -and $null -ne $loginJson.PSObject.Properties['accessToken']) { $token = $loginJson.accessToken }
Write-Check ($login.Status -eq 200 -and $token) 'sign in as learner1 -> access token' ("HTTP {0}" -f $login.Status)
$auth = @{ 'Authorization' = "Bearer $token" }
foreach ($pkg in $services.Keys) {
    $path = "/api/v1/$pkg/info"
    $r = Invoke-Http "$Gateway$path" $auth
    $json = ConvertFrom-JsonOrNull $r.Body
    $ok = $r.Status -eq 200 -and $null -ne $json -and $json.service -eq $services[$pkg].Name
    Write-Check $ok "GET $path via gateway with a token -> 200 from $($services[$pkg].Name)" ("HTTP {0} {1}" -f $r.Status, $r.Body)
}

# 4. no token: the gateway itself says 401, before any service is called
$r = Invoke-Http "$Gateway/api/v1/course/info"
$json = ConvertFrom-JsonOrNull $r.Body
$ok = $r.Status -eq 401 -and $null -ne $json -and $json.code -eq 'UNAUTHORIZED' -and (Get-Header $r.Headers 'X-Rejected-By') -eq 'api-gateway'
Write-Check $ok 'GET /api/v1/course/info without a token -> 401 from the gateway (X-Rejected-By)' ("HTTP {0} {1}" -f $r.Status, $r.Body)

# 5. request id
$sent = 'smoke-' + [guid]::NewGuid().ToString('N').Substring(0, 12)
$r = Invoke-Http "$Gateway/api/v1/course/info" @{ 'X-Request-Id' = $sent; 'Authorization' = "Bearer $token" }
$echoed = Get-Header $r.Headers 'X-Request-Id'
Write-Check ($echoed -eq $sent) 'X-Request-Id kept and echoed' "sent $sent, got '$echoed'"

$r = Invoke-Http "$Gateway/api/v1/course/info" $auth
$generated = Get-Header $r.Headers 'X-Request-Id'
$isUuid = $false
if ($generated) { $parsed = [guid]::Empty; $isUuid = [guid]::TryParse($generated, [ref] $parsed) }
Write-Check $isUuid 'X-Request-Id generated when missing' "got '$generated'"

if ($script:failures -gt 0) {
    Write-Host ("{0} check(s) failed." -f $script:failures) -ForegroundColor Red
    exit 1
}
Write-Host 'All smoke checks passed.' -ForegroundColor Green
exit 0
