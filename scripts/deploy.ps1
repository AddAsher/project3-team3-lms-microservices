<#
.SYNOPSIS
    Deploys one commit's images to dev, stage or prod-like on this machine, smoke-tests it, and rolls back to the
    previous version if the smoke test fails (P3-CI-002, ASSUMPTIONS D-23, docs/CD.md).

.DESCRIPTION
    What the CD workflow (.github/workflows/cd.yml) runs on the self-hosted runner, and what you run by hand to deploy
    a given commit. Windows PowerShell 5.1 and PowerShell 7.

      1. Pulls the nine images CI built for the commit (<registry><name>:<sha>; ghcr.io/addasher/lms-<name>:<sha>)
         and records their digests. With -ExpectDigests (prod-like after stage) it stops, before starting anything,
         if one differs from what the previous environment ran: the same digests are promoted (NFR-015).
      2. Stops another environment if one runs (they share the host ports: a deploy replaces what runs), then
         ".\scripts\lms.ps1 up -Env <env> -Tag <sha>": pulled images, never a build; up --wait until every container
         is healthy. Flyway migrates each database at service start; the demo seed applies per profile (dev, stage).
      3. Runs tests/api/smoke.ps1 against the environment (over HTTPS with the self-signed certificate in stage and
         prod-like). -SimulateFailure fails this step on purpose (to prove the rollback).
      4. Success: writes deploy-state.json (this environment's "current" deployment: sha, digests, time; the one
         before it becomes "previous") and exits 0.
      5. Failure: records it as "lastFailure", redeploys the environment's current (last good) version with
         compose.rollback.yml (Flyway ignores migrations the older image doesn't know, D-23), smoke-tests it again,
         and exits 1 whether or not the rollback worked: a failed deploy is a red job.
    Writes a Markdown summary to $env:GITHUB_STEP_SUMMARY and the digests to $env:GITHUB_OUTPUT when they are set
    (GitHub Actions), and prints it otherwise. Never prints a secret: the repository's Actions logs are public.

    Passwords, keys and env files: LMS_CONFIG_DIR (default %USERPROFILE%\lms-deploy), so they survive the runner wiping
    its checkout and every deploy uses the same ones as the volumes were created with. deploy-state.json is kept in
    the same folder unless -StateFile says otherwise. Nothing there is ever committed.

.PARAMETER EnvName
    dev, stage or prod-like (alias -Env).

.PARAMETER Sha
    The commit whose images to deploy (the full 40-character git SHA the images are tagged with).

.PARAMETER Registry
    Image name prefix. Default ghcr.io/addasher/lms- (GHCR needs lower case).

.PARAMETER StateFile
    Default: deploy-state.json in LMS_CONFIG_DIR.

.PARAMETER ExpectDigests
    JSON object {"<image name>": "sha256:..."}: stop before starting if a pulled image has another digest.

.PARAMETER SimulateFailure
    Fail the smoke step on purpose, so the rollback runs (cd.yml's simulate_failure input).

.EXAMPLE
    .\scripts\deploy.ps1 -Env stage -Sha 0123456789abcdef0123456789abcdef01234567
#>
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('dev', 'stage', 'prod-like')]
    [Alias('Env')]
    [string] $EnvName,
    [Parameter(Mandatory = $true)]
    [string] $Sha,
    [string] $Registry = 'ghcr.io/addasher/lms-',
    [string] $StateFile = '',
    [string] $ExpectDigests = '',
    [switch] $SimulateFailure
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$lms      = [System.IO.Path]::Combine($repoRoot, 'scripts', 'lms.ps1')
$smoke    = [System.IO.Path]::Combine($repoRoot, 'tests', 'api', 'smoke.ps1')
$images   = @('config-server', 'api-gateway', 'identity-service', 'course-service', 'content-service',
    'enrolment-assessment-service', 'review-service', 'notification-reporting-service', 'web')
$appServices = @('identity-service', 'course-service', 'content-service', 'enrolment-assessment-service',
    'review-service', 'notification-reporting-service')

# A docker tag: the full git SHA in practice. Anything else could reach a command line.
if ($Sha -notmatch '^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$') { throw "Not an image tag: '$Sha'." }
$Registry = $Registry.ToLowerInvariant()
if ($Registry -notmatch '^[a-z0-9.:/_-]+$') { throw "Not an image name prefix: '$Registry'." }

$configDir = $env:LMS_CONFIG_DIR
if ([string]::IsNullOrWhiteSpace($configDir)) { $configDir = [System.IO.Path]::Combine($env:USERPROFILE, 'lms-deploy') }
$configDir = [System.IO.Path]::GetFullPath($configDir)
New-Item -ItemType Directory -Force -Path $configDir | Out-Null
if ($StateFile -eq '') { $StateFile = [System.IO.Path]::Combine($configDir, 'deploy-state.json') }

# The PowerShell that runs this script runs the others too, each in its own process (their own variables and exit code).
$psExe = (Get-Process -Id $PID).Path
$summary = New-Object System.Collections.Generic.List[string]

function Write-Step([string] $text) {
    Write-Host ''
    Write-Host "==> $text" -ForegroundColor Cyan
}

function Invoke-Script([string] $path, [string[]] $arguments) {
    $ErrorActionPreference = 'Continue'
    # LMS_CONFIG_DIR for the child only: the PowerShell window that ran deploy.ps1 keeps its own value (or none).
    $saved = $env:LMS_CONFIG_DIR
    $env:LMS_CONFIG_DIR = $configDir
    try {
        # Out-Host: the script's output goes to the log, not into this function's return value.
        & $psExe -NoProfile -ExecutionPolicy Bypass -File $path @arguments | Out-Host
        $code = $LASTEXITCODE
    } finally {
        $env:LMS_CONFIG_DIR = $saved
    }
    return ($code -eq 0)
}

function Get-ShortSha([string] $value) {
    if ($value.Length -gt 12) { return $value.Substring(0, 12) }
    return $value
}

# ---- deploy-state.json -----------------------------------------------------------------------------------------------

function Read-State {
    if (-not (Test-Path -LiteralPath $StateFile -PathType Leaf)) { return $null }
    return (Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json)
}

function Get-EnvState($state, [string] $name) {
    if ($null -eq $state -or $null -eq $state.PSObject.Properties['environments']) { return $null }
    $entry = $state.environments.PSObject.Properties[$name]
    if ($null -eq $entry) { return $null }
    return $entry.Value
}

function Get-Field($object, [string] $name) {
    if ($null -eq $object) { return $null }
    $p = $object.PSObject.Properties[$name]
    if ($null -eq $p) { return $null }
    return $p.Value
}

# Rewrites the file with this environment's entry replaced; the other environments are kept as they were.
function Save-EnvState($state, [string] $name, $entry) {
    $environments = [ordered] @{}
    if ($null -ne $state -and $null -ne $state.PSObject.Properties['environments']) {
        foreach ($p in $state.environments.PSObject.Properties) { $environments[$p.Name] = $p.Value }
    }
    $environments[$name] = $entry
    $document = [ordered] @{
        description  = 'Deployments on this machine (scripts/deploy.ps1, docs/CD.md). Never committed.'
        updatedAt    = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
        environments = $environments
    }
    $temp = "$StateFile.tmp"
    [System.IO.File]::WriteAllText($temp, ($document | ConvertTo-Json -Depth 10), (New-Object System.Text.UTF8Encoding($false)))
    Move-Item -LiteralPath $temp -Destination $StateFile -Force
}

function New-Deployment([string] $sha, $digests, [string] $outcome) {
    $run = $null
    if ($env:GITHUB_SERVER_URL -and $env:GITHUB_REPOSITORY -and $env:GITHUB_RUN_ID) {
        $run = "$($env:GITHUB_SERVER_URL)/$($env:GITHUB_REPOSITORY)/actions/runs/$($env:GITHUB_RUN_ID)"
    }
    return [ordered] @{
        env        = $EnvName
        sha        = $sha
        registry   = $Registry
        digests    = $digests
        deployedAt = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
        outcome    = $outcome
        run        = $run
    }
}

# ---- Images -------------------------------------------------------------------------------------------------------

# Pulls the nine images of one tag and returns {name: digest}. Throws when one can't be pulled.
function Get-ImageDigests([string] $tag) {
    $ErrorActionPreference = 'Continue'
    $digests = [ordered] @{}
    foreach ($name in $images) {
        $ref = "$Registry${name}:$tag"
        $output = & docker pull --quiet $ref 2>&1
        if ($LASTEXITCODE -ne 0) {
            throw "Could not pull $ref ($($output -join ' ')). Did images.yml build this commit, and are the packages public (docs/CD.md)?"
        }
        # Parsed into a variable first: Windows PowerShell 5.1's ConvertFrom-Json emits a JSON array as one object.
        $repoDigests = (& docker image inspect --format '{{json .RepoDigests}}' $ref 2>$null) | ConvertFrom-Json
        $digest = $null
        foreach ($d in $repoDigests) {
            if ([string] $d -like "$Registry$name@*") { $digest = ([string] $d).Split('@')[1] }
        }
        if ($null -eq $digest) { throw "No registry digest for $ref." }
        $digests[$name] = $digest
    }
    return $digests
}

function Write-DigestTable($digests) {
    $summary.Add('| image | digest |')
    $summary.Add('|---|---|')
    foreach ($k in $digests.Keys) { $summary.Add("| ``$Registry$k`` | ``$($digests[$k])`` |") }
}

# ---- Environment -----------------------------------------------------------------------------------------------------

# The running stack's environment from the compose files recorded on its containers (as lms.ps1 does), or $null.
function Get-RunningEnv {
    $ErrorActionPreference = 'Continue'
    $ids = @(& docker ps -a -q --filter 'label=com.docker.compose.project=lms' 2>$null)
    if ($ids.Count -eq 0) { return $null }
    $files = (@(& docker inspect --format '{{json .Config.Labels}}' @ids 2>$null) | ForEach-Object {
        $label = ($_ | ConvertFrom-Json).PSObject.Properties['com.docker.compose.project.config_files']
        if ($null -ne $label) { [string] $label.Value }
    }) -join ','
    if ($files -match 'compose\.prod-like\.yml') { return 'prod-like' }
    if ($files -match 'compose\.stage\.yml') { return 'stage' }
    if ($files -match 'compose\.ha\.yml') { return 'dev-ha' }
    return 'dev'
}

# dev on the runner: a .env.dev with random passwords (as CI's stack job makes), never .env.example's change-me.
function Assert-DevEnvFile {
    $envFile = [System.IO.Path]::Combine($configDir, '.env.dev')
    if (Test-Path -LiteralPath $envFile -PathType Leaf) { return }
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $lines = foreach ($line in (Get-Content -LiteralPath ([System.IO.Path]::Combine($repoRoot, '.env.example')))) {
        if ($line -match '^([A-Z_]+)=change-me$') {
            $bytes = New-Object byte[] 16
            $rng.GetBytes($bytes)
            "$($Matches[1])=$(-join ($bytes | ForEach-Object { $_.ToString('x2') }))"
        } else { $line }
    }
    $rng.Dispose()
    [System.IO.File]::WriteAllLines($envFile, [string[]] $lines, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "Created $envFile with random passwords (never committed)."
}

function Start-Version([string] $tag, [bool] $rollback) {
    $running = Get-RunningEnv
    if ($null -ne $running -and $running -ne $EnvName) {
        Write-Host "$running is running; stopping it (data kept): the environments share the host ports."
        if (-not (Invoke-Script $lms @('down'))) { return $false }
    }
    $arguments = @('up', '-Env', $EnvName, '-Tag', $tag, '-Registry', $Registry)
    if ($rollback) { $arguments += '-Rollback' }
    return (Invoke-Script $lms $arguments)
}

function Test-Smoke([bool] $simulate) {
    $arguments = @()
    if ($EnvName -ne 'dev') { $arguments = @('-BaseUrl', 'https://localhost:8443', '-SkipCertificateCheck') }
    $ok = Invoke-Script $smoke $arguments
    if ($simulate) {
        Write-Host 'simulate_failure: the smoke step fails on purpose, so the rollback runs.' -ForegroundColor Yellow
        return $false
    }
    return $ok
}

# compose.rollback.yml is in effect: every app container has Flyway's ignore patterns.
function Test-RollbackFlyway {
    $ErrorActionPreference = 'Continue'
    foreach ($service in $appServices) {
        $ids = @(& docker ps -q --filter 'label=com.docker.compose.project=lms' --filter "label=com.docker.compose.service=$service" 2>$null)
        if ($ids.Count -eq 0) { return $false }
        foreach ($id in $ids) {
            $envVars = (& docker inspect --format '{{json .Config.Env}}' $id 2>$null) | ConvertFrom-Json
            if (-not (@($envVars) -contains 'SPRING_FLYWAY_IGNOREMIGRATIONPATTERNS=*:missing,*:future')) { return $false }
        }
    }
    return $true
}

function Write-Outputs([hashtable] $values) {
    if ([string]::IsNullOrWhiteSpace($env:GITHUB_OUTPUT)) { return }
    foreach ($k in $values.Keys) {
        [System.IO.File]::AppendAllText($env:GITHUB_OUTPUT, "$k=$($values[$k])`n", (New-Object System.Text.UTF8Encoding($false)))
    }
}

function Exit-Deploy([int] $code) {
    $text = ($summary -join "`n") + "`n"
    if (-not [string]::IsNullOrWhiteSpace($env:GITHUB_STEP_SUMMARY)) {
        [System.IO.File]::AppendAllText($env:GITHUB_STEP_SUMMARY, $text, (New-Object System.Text.UTF8Encoding($false)))
    }
    Write-Host ''
    Write-Host $text
    exit $code
}

# ---- Deploy ------------------------------------------------------------------------------------------------------------

$timer = [System.Diagnostics.Stopwatch]::StartNew()
$state = Read-State
$envState = Get-EnvState $state $EnvName
$current = Get-Field $envState 'current'
$previous = Get-Field $envState 'previous'
# What to go back to if this fails: what ran before (or, when this very commit is redeployed, the one before it).
$rollbackTo = $current
if ($null -ne $current -and (Get-Field $current 'sha') -eq $Sha) { $rollbackTo = $previous }

$summary.Add("## Deploy ${EnvName}: ``$(Get-ShortSha $Sha)``")
$summary.Add('')
$summary.Add("- commit: ``$Sha``")
$summary.Add("- images: ``$Registry<name>:$Sha``")
if ($null -ne $current) { $summary.Add("- running before: ``$(Get-ShortSha (Get-Field $current 'sha'))`` (deployed $(Get-Field $current 'deployedAt'))") }
else { $summary.Add('- running before: nothing recorded (first deploy of this environment)') }
$summary.Add('')

$failure = $null
$digests = $null
Write-Step "Pull the nine images for $Sha"
try {
    $digests = Get-ImageDigests $Sha
} catch {
    $failure = "pull: $($_.Exception.Message)"
}

if ($null -eq $failure -and $ExpectDigests -ne '') {
    Write-Step 'Same digests as the previous environment (NFR-015)'
    try {
        $expected = $ExpectDigests | ConvertFrom-Json
    } catch {
        # e.g. the JSON's quotes stripped by a command line (pass it in-process, or through a variable).
        $summary.Add("**Stopped before starting:** -ExpectDigests is not JSON: $($_.Exception.Message)")
        Exit-Deploy 1
    }
    $different = @()
    foreach ($name in $images) {
        $want = Get-Field $expected $name
        if ($null -eq $want -or $want -ne $digests[$name]) { $different += "$name (expected $want, pulled $($digests[$name]))" }
    }
    if ($different.Count -gt 0) {
        # Nothing was started: this is not a deploy that failed, so there is nothing to roll back.
        $summary.Add("**Stopped before starting:** the images differ from what the previous environment ran: $($different -join '; ').")
        Exit-Deploy 1
    }
    $summary.Add('- **NFR-015:** all nine digests are the ones the previous environment ran (same images, promoted).')
}

if ($null -eq $failure) {
    if ($EnvName -eq 'dev') { Assert-DevEnvFile }
    Write-Step "Start $EnvName with these images (lms.ps1 up -Tag)"
    if (-not (Start-Version $Sha $false)) { $failure = 'start: lms.ps1 up failed (a container did not become healthy)' }
}
if ($null -eq $failure) {
    Write-Step 'Smoke test'
    if (-not (Test-Smoke ([bool] $SimulateFailure))) {
        $failure = if ($SimulateFailure) { 'smoke: failed on purpose (simulate_failure)' } else { 'smoke: smoke.ps1 failed' }
    }
}

if ($null -ne $digests) {
    Write-DigestTable $digests
    $summary.Add('')
    Write-Outputs @{ sha = $Sha; digests = ($digests | ConvertTo-Json -Compress) }
}

if ($null -eq $failure) {
    $entry = [ordered] @{ current = (New-Deployment $Sha $digests 'deployed'); previous = $current }
    if ($null -ne $current -and (Get-Field $current 'sha') -eq $Sha) { $entry.previous = $previous }
    $entry.lastFailure = Get-Field $envState 'lastFailure'
    Save-EnvState $state $EnvName $entry
    $summary.Add(("**Deployed** ``{0}`` to {1} and the smoke test passed ({2:mm\:ss}). Recorded in deploy-state.json." -f (Get-ShortSha $Sha), $EnvName, $timer.Elapsed))
    Exit-Deploy 0
}

# ---- Rollback ----------------------------------------------------------------------------------------------------------

Write-Host "Deploy failed: $failure" -ForegroundColor Red
$summary.Add("**Deploy failed** at $failure.")
$summary.Add('')
$failedDeployment = New-Deployment $Sha $digests "failed: $failure"

if ($null -eq $rollbackTo) {
    $summary.Add('**No rollback:** deploy-state.json has no earlier deployment of this environment to go back to.')
    Save-EnvState $state $EnvName ([ordered] @{ current = $current; previous = $previous; lastFailure = $failedDeployment })
    Exit-Deploy 1
}

$backSha = [string] (Get-Field $rollbackTo 'sha')
$backRegistry = [string] (Get-Field $rollbackTo 'registry')
if (-not [string]::IsNullOrWhiteSpace($backRegistry)) { $Registry = $backRegistry }
Write-Step "Rollback: redeploy $backSha (with compose.rollback.yml)"
$rollbackOk = Start-Version $backSha $true
$flywayOk = $false
$smokeOk = $false
if ($rollbackOk) {
    $flywayOk = Test-RollbackFlyway
    Write-Step 'Smoke test after the rollback'
    $smokeOk = Test-Smoke $false
}

$summary.Add("### Rollback to ``$(Get-ShortSha $backSha)``")
$summary.Add('')
$summary.Add("| step | result |")
$summary.Add("|---|---|")
$summary.Add("| start the previous images (``lms.ps1 up -Tag $(Get-ShortSha $backSha) -Rollback``) | $(if ($rollbackOk) { 'ok' } else { '**failed**' }) |")
$summary.Add("| Flyway ignores unknown migrations in all six services (compose.rollback.yml) | $(if ($flywayOk) { 'yes' } elseif ($rollbackOk) { '**no**' } else { 'not checked' }) |")
$summary.Add("| smoke test after the rollback | $(if ($smokeOk) { 'passed' } elseif ($rollbackOk) { '**failed**' } else { 'not run' }) |")
$summary.Add('')

if ($rollbackOk -and $smokeOk) {
    $back = New-Deployment $backSha (Get-Field $rollbackTo 'digests') 'rolled back to'
    Save-EnvState $state $EnvName ([ordered] @{ current = $back; previous = $previous; lastFailure = $failedDeployment })
    $summary.Add(("**Rolled back:** {0} runs ``{1}`` again and passes the smoke test. The job still fails: the deploy of ``{2}`` did not work ({3:mm\:ss})." -f $EnvName, (Get-ShortSha $backSha), (Get-ShortSha $Sha), $timer.Elapsed))
} else {
    Save-EnvState $state $EnvName ([ordered] @{ current = $current; previous = $previous; lastFailure = $failedDeployment })
    $summary.Add("**Rollback failed too.** Look at the containers (``.\scripts\lms.ps1 ps``, ``logs <name>``) on the runner machine; docs/CD.md, Rollback.")
}
Exit-Deploy 1
