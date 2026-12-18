<#
.SYNOPSIS
    NFR-018 check: every endpoint of every service is visible in the gateway's aggregated Swagger UI.

.DESCRIPTION
    Against the running stack (normal or HA mode), one PASS/FAIL line per check:
      1. GET /swagger-ui.html on the gateway -> 200 (after the redirect to the UI page);
      1b. the page and each file it loads (scripts, styles, icons) -> 200 with the Swagger UI's
          Content-Security-Policy (script-src 'self', no 'unsafe-inline'; P3-SEC-001, D-20); the page has no inline
          script and loads nothing from another site, so a browser applying that policy runs the UI unchanged;
      2. the UI's config (/v3/api-docs/swagger-config) lists all six services, each at /v3/api-docs/<service>;
      3. for each service:
         a. GET /v3/api-docs/<service> through the gateway, no token -> 200, valid JSON, servers[0].url "/",
            components.securitySchemes.bearerAuth present;
         b. the service's own /v3/api-docs (on its port; in HA mode, where that port isn't published, from
            inside one of its containers) has exactly the same set of "METHOD path" pairs;
         c. prints the number of endpoints;
      4. the login flow the UI offers works: POST /api/v1/auth/login from identity's document (server "/"
         = the gateway), then the token from it on GET /api/v1/course/info from course's document -> 200.
    Exits 1 if any check fails. Windows PowerShell 5.1 and PowerShell 7.

.PARAMETER Gateway
    Gateway base URL (the edge in HA mode: same URL). Default http://localhost:8080. Alias -BaseUrl: https://localhost:8443 in stage and prod-like (ASSUMPTIONS D-22).

.PARAMETER SkipCertificateCheck
    Accept any TLS certificate (the self-signed one of the stage / prod-like edge). Windows PowerShell 5.1 and 7.

.PARAMETER HostName
    Host for each service's own port. Default localhost.

.EXAMPLE
    .\tests\api\swagger-check.ps1
#>
param(
    [Alias('BaseUrl')]
    [string] $Gateway = 'http://localhost:8080',
    [switch] $SkipCertificateCheck,
    [string] $HostName = 'localhost'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:failures = 0

# Service name (the dropdown entry and /v3/api-docs/<name>) -> its port
$services = [ordered]@{
    'identity-service'               = 8081
    'course-service'                 = 8082
    'content-service'                = 8083
    'enrolment-assessment-service'   = 8084
    'review-service'                 = 8085
    'notification-reporting-service' = 8086
}

# Status, headers and body for any status: lib/http.ps1, one code path for PowerShell 5.1 and 7.
# -SkipCertificateCheck: accept the self-signed certificate of the stage / prod-like edge (D-22).
$LmsSkipCertificateCheck = [bool] $SkipCertificateCheck
. ([System.IO.Path]::Combine($PSScriptRoot, 'lib', 'http.ps1'))

function Invoke-Http {
    param([string] $Url, [string] $Method = 'GET', [string] $Json = $null, [hashtable] $Headers = @{})
    return Send-LmsHttp -Method $Method -Url $Url -Json $Json -Headers $Headers -TimeoutSec 15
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

# The set of "METHOD path" pairs in an OpenAPI document, sorted.
function Get-Operations($doc) {
    $operations = @()
    $paths = Get-Field $doc 'paths'
    if ($null -eq $paths) { return ,$operations }
    foreach ($path in $paths.PSObject.Properties) {
        foreach ($method in $path.Value.PSObject.Properties) {
            if ($method.Name -in @('get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace')) {
                $operations += ('{0} {1}' -f $method.Name.ToUpperInvariant(), $path.Name)
            }
        }
    }
    return ,@($operations | Sort-Object)
}

# A service's own /v3/api-docs: on its host port, or (HA mode: port not published) inside one of its containers.
function Get-OwnApiDocs([string] $service, [int] $port) {
    $r = Invoke-Http ("http://{0}:{1}/v3/api-docs" -f $HostName, $port)
    if ($r.Status -ne 0) { return [pscustomobject]@{ Status = $r.Status; Body = $r.Body; Via = "port $port" } }
    $ErrorActionPreference = 'Continue'
    $id = @(& docker ps -q --filter 'label=com.docker.compose.project=lms' --filter "label=com.docker.compose.service=$service" 2>$null) | Select-Object -First 1
    if (-not $id) { return [pscustomobject]@{ Status = 0; Body = "port $port not reachable and no container found"; Via = 'none' } }
    $body = (& docker exec $id curl -fsS "http://localhost:$port/v3/api-docs" 2>&1) -join "`n"
    $status = 0
    if ($LASTEXITCODE -eq 0) { $status = 200 }
    $name = (& docker inspect --format '{{.Name}}' $id).TrimStart('/')
    return [pscustomobject]@{ Status = $status; Body = $body; Via = "docker exec $name" }
}

Write-Host "Aggregated Swagger check (NFR-018) against $Gateway"

# 1. the UI page
$r = Invoke-Http "$Gateway/swagger-ui.html"
Write-Check ($r.Status -eq 200 -and $r.Body -match 'swagger-ui') 'GET /swagger-ui.html -> 200 (Swagger UI page)' ("HTTP {0}" -f $r.Status)

# 1b. what a browser would load for the page, and the policy it would apply (lib/http.ps1 follows the redirect,
#     so these are the final page's headers).
$page = Invoke-Http "$Gateway/swagger-ui/index.html"
$cspProblems = @()
$refs = @([regex]::Matches([string] $page.Body, '(?:src|href)\s*=\s*"([^"]+)"') | ForEach-Object { $_.Groups[1].Value })
$inline = @([regex]::Matches([string] $page.Body, '<script(?![^>]*\bsrc=)[^>]*>\s*\S') ).Count
if ($inline -gt 0) { $cspProblems += "$inline inline script(s) in the page" }
foreach ($ref in @('index.html') + $refs) {
    if ($ref -match '^(https?:)?//') { $cspProblems += "external reference '$ref'"; continue }
    $file = Invoke-Http ("$Gateway/swagger-ui/" + $ref.TrimStart('.', '/'))
    $csp = Get-Header $file.Headers 'Content-Security-Policy'
    if ($file.Status -ne 200) { $cspProblems += "$ref HTTP $($file.Status)" }
    if ($null -eq $csp -or $csp -notmatch "script-src 'self'" -or $csp -match 'unsafe-inline' -or $csp -match ',') {
        $cspProblems += "$ref Content-Security-Policy '$csp'"
    }
}
Write-Check ($page.Status -eq 200 -and $refs.Count -gt 0 -and $cspProblems.Count -eq 0) `
    ("Swagger UI page and its {0} file(s): 200, same-site only, no inline script, CSP script-src 'self'" -f $refs.Count) `
    ("HTTP {0}; {1}" -f $page.Status, ($cspProblems -join '; '))

# 2. the dropdown
$r = Invoke-Http "$Gateway/v3/api-docs/swagger-config"
$config = ConvertFrom-JsonOrNull $r.Body
$listed = @{}
foreach ($entry in @(Get-Field $config 'urls')) {
    if ($null -ne $entry) { $listed[[string] (Get-Field $entry 'name')] = [string] (Get-Field $entry 'url') }
}
$missing = @($services.Keys | Where-Object { $listed[$_] -ne "/v3/api-docs/$_" })
Write-Check ($r.Status -eq 200 -and $missing.Count -eq 0 -and $listed.Count -eq $services.Count) `
    ('Swagger UI config lists all {0} services at /v3/api-docs/<service>' -f $services.Count) `
    ("HTTP {0}; listed: {1}; missing or wrong: {2}" -f $r.Status, (($listed.Keys | Sort-Object) -join ', '), ($missing -join ', '))

# 3. each service: through the gateway vs its own document
$docs = @{}
$total = 0
foreach ($service in $services.Keys) {
    $r = Invoke-Http "$Gateway/v3/api-docs/$service"
    $doc = ConvertFrom-JsonOrNull $r.Body
    $docs[$service] = $doc
    $server = $null
    $servers = @(Get-Field $doc 'servers')
    if ($servers.Count -gt 0 -and $null -ne $servers[0]) { $server = Get-Field $servers[0] 'url' }
    $bearer = Get-Field (Get-Field (Get-Field $doc 'components') 'securitySchemes') 'bearerAuth'
    Write-Check ($r.Status -eq 200 -and $null -ne $doc -and $server -eq '/' -and $null -ne $bearer) `
        "$service : /v3/api-docs/$service via gateway -> 200 JSON, server '/', bearerAuth" `
        ("HTTP {0}; servers[0].url '{1}'; bearerAuth {2}" -f $r.Status, $server, ($null -ne $bearer))

    $own = Get-OwnApiDocs $service $services[$service]
    $ownDoc = ConvertFrom-JsonOrNull $own.Body
    $viaGateway = Get-Operations $doc
    $direct = Get-Operations $ownDoc
    $diff = @(Compare-Object -ReferenceObject $direct -DifferenceObject $viaGateway | ForEach-Object {
        if ($_.SideIndicator -eq '<=') { "missing via gateway: $($_.InputObject)" } else { "extra via gateway: $($_.InputObject)" }
    })
    $same = $own.Status -eq 200 -and $null -ne $ownDoc -and $direct.Count -gt 0 -and $diff.Count -eq 0
    Write-Check $same ("{0} : same {1} endpoint(s) as its own /v3/api-docs ({2})" -f $service, $direct.Count, $own.Via) `
        ("own docs HTTP {0}; {1}" -f $own.Status, ($diff -join '; '))
    $total += $viaGateway.Count
    Write-Host ("      {0,-31} {1,3} endpoint(s)" -f $service, $viaGateway.Count)
}
Write-Host ("      {0,-31} {1,3} endpoint(s)" -f 'total', $total)

# 4. what the UI lets a user do: sign in from identity's document, Authorize, call another service
$identityServer = '/'
$loginPath = '/api/v1/auth/login'
$hasLogin = $null -ne $docs['identity-service'] -and $null -ne (Get-Field (Get-Field (Get-Field $docs['identity-service'] 'paths') $loginPath) 'post')
$base = $Gateway.TrimEnd('/') + $identityServer.TrimEnd('/')
$login = Invoke-Http "$base$loginPath" -Method POST -Json '{"email":"learner1@lms.test","password":"Password123!"}'
$token = Get-Field (ConvertFrom-JsonOrNull $login.Body) 'accessToken'
$infoPath = '/api/v1/course/info'
$hasInfo = $null -ne $docs['course-service'] -and $null -ne (Get-Field (Get-Field (Get-Field $docs['course-service'] 'paths') $infoPath) 'get')
$info = Invoke-Http "$base$infoPath" -Headers @{ Authorization = "Bearer $token" }
Write-Check ($hasLogin -and $hasInfo -and $login.Status -eq 200 -and $token -and $info.Status -eq 200) `
    'Swagger flow: POST /api/v1/auth/login (identity doc) -> token -> GET /api/v1/course/info (course doc) -> 200' `
    ("login in doc {0}, HTTP {1}; info in doc {2}, HTTP {3}" -f $hasLogin, $login.Status, $hasInfo, $info.Status)

if ($script:failures -gt 0) {
    Write-Host ("{0} check(s) failed." -f $script:failures) -ForegroundColor Red
    exit 1
}
Write-Host 'All Swagger checks passed (NFR-018: 100% of endpoints visible through the gateway).' -ForegroundColor Green
exit 0
