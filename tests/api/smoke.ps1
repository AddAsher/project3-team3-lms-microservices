<#
.SYNOPSIS
    Smoke test for the running dev stack: everything is up and the gateway routes to the right service.

.DESCRIPTION
    Checks, printing one PASS/FAIL line each:
      1. config-server readiness (port 8888) is UP;
      2. readiness of every service on its own port is UP, and of the gateway inside its container(s)
         (docker exec + curl: the gateway's actuator port 8090 is not published to the host, D-17).
         A service whose port is not published (HA mode, D-18; stage and prod-like publish only the edge, D-22)
         is checked the same way, in every replica; so is config-server;
      3. signs in once as learner1 (where there is no demo seed, prod-like: as a throwaway learner it registers),
         then GET /api/v1/<pkg>/info through the gateway with that token
         returns 200 JSON whose "service" is that service's name. Only that service answers that path,
         so this proves the route is right;
      4. without a token the gateway itself answers 401 (X-Rejected-By: api-gateway);
      5. the gateway returns X-Request-Id: it keeps a valid one and generates one when it is missing;
      6. gateway metrics: api-gateway:8090/actuator/prometheus answers 200 without a token from another
         container in lms-net (as Prometheus scrapes it), and port 8080 serves no /actuator/** (401, 404).
    Empties the dev stack's rate-limit buckets first (reset-rate-limits.ps1), so the API scripts can run
    back to back. Exits 1 if any check fails, so CI can reuse it. Windows PowerShell 5.1 and PowerShell 7.

.PARAMETER Gateway
    Gateway base URL. Default http://localhost:8080. Alias -BaseUrl: https://localhost:8443 in stage and prod-like (ASSUMPTIONS D-22).

.PARAMETER SkipCertificateCheck
    Accept any TLS certificate (the self-signed one of the stage / prod-like edge). Windows PowerShell 5.1 and 7.

.PARAMETER SkipRateLimitReset
    Don't empty the dev stack's rate-limit buckets first.

.PARAMETER HostName
    Host for the direct readiness checks. Default localhost.

.EXAMPLE
    .\tests\api\smoke.ps1
#>
param(
    [Alias('BaseUrl')]
    [string] $Gateway = 'http://localhost:8080',
    [switch] $SkipCertificateCheck,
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

# Status, headers and body for any status: lib/http.ps1, one code path for PowerShell 5.1 and 7.
# -SkipCertificateCheck: accept the self-signed certificate of the stage / prod-like edge (D-22).
$LmsSkipCertificateCheck = [bool] $SkipCertificateCheck
. ([System.IO.Path]::Combine($PSScriptRoot, 'lib', 'http.ps1'))

function Invoke-Http {
    param([string] $Url, [hashtable] $Headers = @{}, [string] $Method = 'GET', [string] $Json = $null)
    return Send-LmsHttp -Method $Method -Url $Url -Json $Json -Headers $Headers -TimeoutSec 10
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

# Readiness from inside each container of a compose service (every replica), with docker exec + curl.
# For the gateway: its actuator is on port 8090, which is not published to the host (D-17).
function Test-ContainerReadiness([string] $service, [int] $port) {
    $ErrorActionPreference = 'Continue'
    $ids = @(& docker ps -q --filter "label=com.docker.compose.project=lms" --filter "label=com.docker.compose.service=$service" 2>$null)
    if ($LASTEXITCODE -ne 0 -or $ids.Count -eq 0) {
        Write-Check $false "$service readiness UP (docker exec)" 'no running container found (is Docker running and the stack up?)'
        return
    }
    foreach ($id in $ids) {
        $name = (& docker inspect --format '{{.Name}}' $id).TrimStart('/')
        $body = (& docker exec $id curl -fsS "http://localhost:$port/actuator/health/readiness" 2>&1) -join ' '
        $up = $LASTEXITCODE -eq 0 -and $body -match '"status"\s*:\s*"UP"'
        Write-Check $up "$name readiness UP (docker exec, port $port)" $body
    }
}

function ConvertFrom-JsonOrNull([string] $text) {
    if ([string]::IsNullOrWhiteSpace($text)) { return $null }
    try { return $text | ConvertFrom-Json } catch { return $null }
}

Write-Host "Smoke test against $Gateway"
if (-not $SkipRateLimitReset) { & ([System.IO.Path]::Combine($PSScriptRoot, 'reset-rate-limits.ps1')) }

# 1. config-server (not published on the host in stage and prod-like: then inside its container)
$configUrl = "http://${HostName}:8888/actuator/health/readiness"
if ((Invoke-Http $configUrl).Status -eq 0) {
    Test-ContainerReadiness 'config-server' 8888
} else {
    Test-Readiness 'config-server' $configUrl
}

# 2. gateway (inside its container: port 8090 is internal) and services, each on its own port
Test-ContainerReadiness 'api-gateway' 8090
foreach ($pkg in $services.Keys) {
    $port = $services[$pkg].Port
    $url = "http://${HostName}:$port/actuator/health/readiness"
    if ((Invoke-Http $url).Status -eq 0) {
        # Not published on the host: in HA mode (D-18) the replicated services are reached through the edge only.
        Test-ContainerReadiness $services[$pkg].Name $port
    } else {
        Test-Readiness "$pkg-service" $url
    }
}

# 3. routing: with a token (the gateway checks it since M3), 200 JSON from the right service
$login = Invoke-Http "$Gateway/api/v1/auth/login" -Method POST -Json '{"email":"learner1@lms.test","password":"Password123!"}'
$who = 'learner1'
if ($login.Status -eq 401) {
    # No demo seed (prod-like, D-22): a throwaway learner instead (public sign-up, always a LEARNER).
    $who = 'smoke-' + [guid]::NewGuid().ToString('N').Substring(0, 12) + '@example.test'
    $password = 'Smoke-' + [guid]::NewGuid().ToString('N').Substring(0, 12) + '9'
    $registerJson = @{ firstName = 'Smoke'; lastName = 'Test'; email = $who; password = $password } | ConvertTo-Json -Compress
    $register = Invoke-Http "$Gateway/api/v1/auth/register" -Method POST -Json $registerJson
    Write-Check ($register.Status -eq 201) "no learner1 (no demo seed): register throwaway learner $who" ("HTTP {0}" -f $register.Status)
    $loginJsonBody = @{ email = $who; password = $password } | ConvertTo-Json -Compress
    $login = Invoke-Http "$Gateway/api/v1/auth/login" -Method POST -Json $loginJsonBody
}
$token = $null
$loginJson = ConvertFrom-JsonOrNull $login.Body
if ($null -ne $loginJson -and $null -ne $loginJson.PSObject.Properties['accessToken']) { $token = $loginJson.accessToken }
Write-Check ($login.Status -eq 200 -and $token) "sign in as $who -> access token" ("HTTP {0}" -f $login.Status)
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

# 6. gateway metrics: scraped inside lms-net without a token (as Prometheus will), not served on 8080
$ErrorActionPreference = 'Continue'
$scrape = (& docker exec lms-config-server-1 curl -fsS -o /dev/null -w '%{http_code}' http://api-gateway:8090/actuator/prometheus 2>&1) -join ' '
$ErrorActionPreference = 'Stop'
Write-Check ($scrape -eq '200') 'api-gateway:8090/actuator/prometheus from inside lms-net, no token -> 200' "got '$scrape'"
$r = Invoke-Http "$Gateway/actuator/prometheus"
Write-Check ($r.Status -eq 401) "$Gateway/actuator/prometheus without a token -> 401 (no actuator on 8080)" ("HTTP {0}" -f $r.Status)
$r = Invoke-Http "$Gateway/actuator/prometheus" $auth
Write-Check ($r.Status -eq 404) "$Gateway/actuator/prometheus with a token -> 404 (not served)" ("HTTP {0}" -f $r.Status)

if ($script:failures -gt 0) {
    Write-Host ("{0} check(s) failed." -f $script:failures) -ForegroundColor Red
    exit 1
}
Write-Host 'All smoke checks passed.' -ForegroundColor Green
exit 0
