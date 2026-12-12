<#
.SYNOPSIS
    Smoke test for the running dev stack: everything is up and the gateway routes to the right service.

.DESCRIPTION
    Checks, printing one PASS/FAIL line each:
      1. config-server readiness (port 8888) is UP;
      2. readiness of the gateway and every service on its own port is UP;
      3. GET /api/v1/<pkg>/info through the gateway returns 401 JSON whose "path" is that service's
         info path. Only that service answers that path, so this proves the route is right;
      4. the gateway returns X-Request-Id: it keeps a valid one and generates one when it is missing.
    Exits 1 if any check fails, so CI can reuse it. Windows PowerShell 5.1 and PowerShell 7.

.PARAMETER Gateway
    Gateway base URL. Default http://localhost:8080.

.PARAMETER HostName
    Host for the direct readiness checks. Default localhost.

.EXAMPLE
    .\tests\api\smoke.ps1
#>
param(
    [string] $Gateway = 'http://localhost:8080',
    [string] $HostName = 'localhost'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:failures = 0

$services = [ordered]@{
    'identity'     = 8081
    'course'       = 8082
    'content'      = 8083
    'enrolment'    = 8084
    'review'       = 8085
    'notification' = 8086
}

# Invoke-WebRequest throws on 4xx/5xx in PowerShell 5.1; this returns status, headers and body either way.
function Invoke-Http {
    param([string] $Url, [hashtable] $Headers = @{})
    try {
        $response = Invoke-WebRequest -Uri $Url -Headers $Headers -UseBasicParsing -TimeoutSec 10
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

Write-Host "Smoke test against $Gateway"

# 1. config-server
Test-Readiness 'config-server' "http://${HostName}:8888/actuator/health/readiness"

# 2. gateway and services, each on its own port
Test-Readiness 'api-gateway' "$Gateway/actuator/health/readiness"
foreach ($pkg in $services.Keys) {
    Test-Readiness "$pkg-service" ("http://{0}:{1}/actuator/health/readiness" -f $HostName, $services[$pkg])
}

# 3. routing: 401 JSON from the right service, through the gateway
foreach ($pkg in $services.Keys) {
    $path = "/api/v1/$pkg/info"
    $r = Invoke-Http "$Gateway$path"
    $json = $null
    try { $json = $r.Body | ConvertFrom-Json } catch { $json = $null }
    $ok = $r.Status -eq 401 -and $null -ne $json -and $json.code -eq 'UNAUTHORIZED' -and $json.path -eq $path
    Write-Check $ok "GET $path via gateway -> 401 JSON from $pkg" ("HTTP {0} {1}" -f $r.Status, $r.Body)
}

# 4. request id
$sent = 'smoke-' + [guid]::NewGuid().ToString('N').Substring(0, 12)
$r = Invoke-Http "$Gateway/api/v1/course/info" @{ 'X-Request-Id' = $sent }
$echoed = Get-Header $r.Headers 'X-Request-Id'
Write-Check ($echoed -eq $sent) 'X-Request-Id kept and echoed' "sent $sent, got '$echoed'"

$r = Invoke-Http "$Gateway/api/v1/course/info"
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
