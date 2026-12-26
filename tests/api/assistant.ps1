<#
.SYNOPSIS
    Checks the Knowledge Assistant (P4, ASSUMPTIONS D-25) through the gateway on the running dev stack.

.DESCRIPTION
    Needs P4 as well as P3: in the P4 repo, docker compose -f compose.yml -f compose.p3.yml up -d --build.
    Without it the script stops with a message and exits 1. For that reason it isn't part of P3's CI.

    Seven checks, one PASS/FAIL line each:
       1. no token -> 401 from the gateway (X-Rejected-By);
       2. learner1 asks -> 200 with an answer, sources, grounded: true and a session id;
       3. a follow-up with that session id keeps it;
       4. a question containing "abstain" -> grounded: false and no sources (only with -StubMode);
       5. learner1 uploads a document -> 403 from the gateway;
       6. admin1 uploads a small Markdown file -> 202, and its status can be read;
       7. an extra "role" field in a question -> 400: identity only ever comes from the token.

    Seed users are only read. Check 6 leaves one small test document in P4.
    The rate-limit buckets are emptied first (reset-rate-limits.ps1, dev only).
    Exits 1 if any check fails. Windows PowerShell 5.1 and PowerShell 7.

.PARAMETER Gateway
    Gateway base URL. Default http://localhost:8080. Alias -BaseUrl.

.PARAMETER StubMode
    P4 still runs its stubs, so run check 4 too. Leave it out once the real RAG code is in: "abstain" is then
    a word like any other.

.PARAMETER SkipCertificateCheck
    Accept any TLS certificate. Windows PowerShell 5.1 and 7.

.PARAMETER SkipRateLimitReset
    Don't empty the dev stack's rate-limit buckets.

.EXAMPLE
    .\tests\api\assistant.ps1 -StubMode
#>
param(
    [Alias('BaseUrl')]
    [string] $Gateway = 'http://localhost:8080',
    [switch] $StubMode,
    [switch] $SkipCertificateCheck,
    [switch] $SkipRateLimitReset
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:failures = 0
$SeedPassword = 'Password123!'
# /ask may take up to 60 s at the gateway, so wait a little longer here. The client's own limit is 30 s.
$AskTimeoutSec = 65

trap {
    Write-Host ("FAIL  unexpected error at line {0}: {1}" -f $_.InvocationInfo.ScriptLineNumber, $_.Exception.Message) -ForegroundColor Red
    exit 1
}

$LmsSkipCertificateCheck = [bool] $SkipCertificateCheck
. ([System.IO.Path]::Combine($PSScriptRoot, 'lib', 'http.ps1'))
$script:LmsHttpClient.Timeout = [TimeSpan]::FromSeconds($AskTimeoutSec + 5)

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

function Write-Check([bool] $ok, [string] $label, [object] $response) {
    if ($ok) {
        Write-Host ("PASS  {0}" -f $label) -ForegroundColor Green
        return
    }
    $script:failures++
    $body = [string] $response.Body
    if ($body.Length -gt 300) { $body = $body.Substring(0, 300) + '...' }
    Write-Host ("FAIL  {0}: HTTP {1} X-Rejected-By '{2}' {3}" -f $label, $response.Status, $response.Headers['X-Rejected-By'], $body) -ForegroundColor Red
}

function From-Gateway([object] $response) {
    return $response.Headers['X-Rejected-By'] -eq 'api-gateway'
}

function Get-AccessToken([string] $email) {
    $json = @{ email = $email; password = $SeedPassword } | ConvertTo-Json -Compress
    $response = Send-LmsHttp -Method POST -Url "$Gateway/api/v1/auth/login" -Json $json
    return Get-Field (ConvertFrom-JsonOrNull $response.Body) 'accessToken'
}

function Send-Question([hashtable] $body, [string] $token) {
    $headers = @{}
    if ($token) { $headers['Authorization'] = "Bearer $token" }
    return Send-LmsHttp -Method POST -Url "$Gateway/api/v1/ask" -Json ($body | ConvertTo-Json -Compress) -Headers $headers -TimeoutSec $AskTimeoutSec
}

function Send-Document([string] $token) {
    $form = New-Object System.Net.Http.MultipartFormDataContent
    $bytes = [System.Text.Encoding]::UTF8.GetBytes("# Assistant check`n`nUploaded by tests/api/assistant.ps1.`n")
    # The comma keeps PowerShell from passing the bytes as separate arguments.
    $file = New-Object System.Net.Http.ByteArrayContent(, $bytes)
    $file.Headers.ContentType = New-Object System.Net.Http.Headers.MediaTypeHeaderValue('text/markdown')
    $form.Add($file, 'file', 'assistant-check.md')
    $fields = @{ source_type = 'technical_documentation'; visibility = 'general'; source_version = '1' }
    foreach ($name in $fields.Keys) {
        $form.Add((New-Object System.Net.Http.StringContent($fields[$name])), $name)
    }
    return Send-LmsHttp -Method POST -Url "$Gateway/api/v1/documents" -Content $form -Headers @{ Authorization = "Bearer $token" }
}

Write-Host "Knowledge Assistant checks against $Gateway"
if (-not $SkipRateLimitReset) { & ([System.IO.Path]::Combine($PSScriptRoot, 'reset-rate-limits.ps1')) }

$learner = Get-AccessToken 'learner1@lms.test'
$admin = Get-AccessToken 'admin1@lms.test'
if (-not ($learner -and $admin)) {
    Write-Host 'FAIL  could not sign in as learner1 and admin1 (is the P3 stack up?)' -ForegroundColor Red
    exit 1
}

$question = @{ question = 'What are the prerequisites for Java training?' }
$asked = Send-Question $question $learner
if ($asked.Status -eq 503) {
    Write-Host 'FAIL  the assistant (P4) is not running or not ready: HTTP 503. Start it in the P4 repo:' -ForegroundColor Red
    Write-Host '      docker compose -f compose.yml -f compose.p3.yml up -d --build'
    exit 1
}

# 1. no token
$r = Send-Question $question $null
Write-Check ($r.Status -eq 401 -and (From-Gateway $r)) '1. no token -> 401 from the gateway' $r

# 2. a question
$answer = ConvertFrom-JsonOrNull $asked.Body
$session = Get-Field $answer 'session_id'
Write-Check ($asked.Status -eq 200 -and (Get-Field $answer 'answer') -and @(Get-Field $answer 'sources' | Where-Object { $_ }).Count -gt 0 `
        -and (Get-Field $answer 'grounded') -eq $true -and $session) `
    '2. learner1 asks -> 200 with an answer, sources, grounded and a session id' $asked

# 3. a follow-up
$r = Send-Question @{ question = 'And how long does it take?'; session_id = [string] $session } $learner
Write-Check ($session -and $r.Status -eq 200 -and (Get-Field (ConvertFrom-JsonOrNull $r.Body) 'session_id') -eq $session) `
    '3. a follow-up keeps the session id' $r

# 4. no answer found: the stub abstains on this word
if ($StubMode) {
    $r = Send-Question @{ question = 'Please abstain from answering this.' } $learner
    $body = ConvertFrom-JsonOrNull $r.Body
    Write-Check ($r.Status -eq 200 -and (Get-Field $body 'grounded') -eq $false -and @(Get-Field $body 'sources' | Where-Object { $_ }).Count -eq 0) `
        '4. a question without an answer -> grounded: false, no sources' $r
} else {
    Write-Host 'SKIP  4. a question without an answer (only with -StubMode)'
}

# 5. wrong role
$r = Send-Document $learner
Write-Check ($r.Status -eq 403 -and (From-Gateway $r)) '5. learner1 uploads a document -> 403 from the gateway' $r

# 6. an upload and its status
$r = Send-Document $admin
$id = Get-Field (ConvertFrom-JsonOrNull $r.Body) 'document_id'
$accepted = $r.Status -eq 202 -and $id
if ($accepted) { $r = Send-LmsHttp -Url "$Gateway/api/v1/documents/$id" -Headers @{ Authorization = "Bearer $admin" } }
Write-Check ($accepted -and $r.Status -eq 200 -and (Get-Field (ConvertFrom-JsonOrNull $r.Body) 'document_id') -eq $id) `
    '6. admin1 uploads a Markdown file -> 202, and its status can be read' $r

# 7. identity can't be sent in the body
$r = Send-Question @{ question = $question.question; role = 'ADMIN' } $learner
Write-Check ($r.Status -eq 400) '7. an extra "role" field -> 400' $r

if ($script:failures -gt 0) {
    Write-Host ("{0} check(s) failed." -f $script:failures) -ForegroundColor Red
    exit 1
}
Write-Host 'All assistant checks passed.' -ForegroundColor Green
