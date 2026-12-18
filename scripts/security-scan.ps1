<#
.SYNOPSIS
    Runs the same security scans as CI (.github/workflows/security.yml) on this machine, in Docker.

.DESCRIPTION
    Four scans (P3-SEC-001, ASSUMPTIONS D-20, docs/security/hardening.md), with the settings CI uses:

      secrets       gitleaks over the whole git history, with .gitleaks.toml (the default rules plus the
                    documented false positives).
      dependencies  Trivy filesystem scan of every pom.xml and frontend/package-lock.json:
                    --severity CRITICAL,HIGH --ignore-unfixed. Maven dependencies are read from your
                    ~/.m2 (mounted read-only, --offline-scan), so each project's dependencies are resolved
                    first with its Maven wrapper (-SkipResolve to skip that).
      images        builds the 9 images (docker build, tagged as in compose.yml; -NoBuild to scan the ones
                    you have) and scans each with Trivy: same severity settings, OS packages and the jars
                    inside (the web image: Alpine packages and nginx).
      hardening     scripts/check-hardening.ps1: actuator health/prometheus only, CORS allowlist, Swagger
                    off in prod (NFR-008).

    A finding of severity CRITICAL or HIGH with a fixed version available fails the scan. Accepted findings
    are listed, with a reason, in .trivyignore (Trivy) and .gitleaks.toml (gitleaks).
    Needs Docker. Works in Windows PowerShell 5.1 and PowerShell 7 (Windows and Linux).
    Prints a summary table and exits with 1 if any scan failed, else 0.

.PARAMETER Scan
    Which scans to run: all (default), or one or more of secrets, dependencies, images, hardening.

.PARAMETER NoBuild
    Scan the lms/*:dev images already on this machine instead of building them first.

.PARAMETER NoCache
    Build the images without Docker's layer cache, so the runtime stage's apt-get upgrade fetches the newest Ubuntu
    fixes (a cached layer keeps the packages of the day it was built). CI always builds without a cache.

.PARAMETER SkipResolve
    Don't resolve the Maven dependencies before the dependency scan (they must already be in ~/.m2).

.PARAMETER Image
    Only these images (e.g. course-service, api-gateway, web). Default: all nine. CI scans one per matrix job.

.PARAMETER GitLogOpts
    Only these commits for the secrets scan (git log options, e.g. "base..head"). Default: the whole history.
    CI passes the pull request's commits.

.PARAMETER OutDir
    Where the JSON reports go. Default: lms-security-scan in the temp folder.

.PARAMETER Sarif
    Also convert each Trivy report to SARIF (<report>.sarif) in OutDir, for GitHub code scanning.

.PARAMETER TrivyCache
    Trivy's database cache: a Docker volume name (default trivy-cache) or a folder. CI passes a folder it caches.

.EXAMPLE
    .\scripts\security-scan.ps1
    .\scripts\security-scan.ps1 -Scan secrets,dependencies
    pwsh scripts/security-scan.ps1 -Scan images -NoBuild
#>
param(
    [string[]] $Scan = @('all'),
    [switch] $NoBuild,
    [switch] $NoCache,
    [switch] $SkipResolve,
    [string[]] $Image = @(),
    [string] $GitLogOpts = '',
    [string] $OutDir = '',
    [switch] $Sarif,
    [string] $TrivyCache = 'trivy-cache'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Same versions as .github/workflows/security.yml.
$GitleaksImage = 'ghcr.io/gitleaks/gitleaks:v8.30.1'
$TrivyImage = 'aquasec/trivy:0.77.0'
$TrivyArgs = @('--scanners', 'vuln', '--severity', 'CRITICAL,HIGH', '--ignore-unfixed', '--exit-code', '1', '--no-progress')

$repoRoot = Split-Path -Parent $PSScriptRoot
$projects = @('platform/config-server', 'platform/api-gateway', 'services/identity-service', 'services/course-service',
    'services/content-service', 'services/enrolment-assessment-service', 'services/review-service',
    'services/notification-reporting-service')
# Image name -> build context, as in infra/compose/compose.yml: the eight Java projects and the frontend (web).
$imageContexts = [ordered]@{}
foreach ($project in $projects) { $imageContexts[($project -split '/')[1]] = $project }
$imageContexts['web'] = 'frontend'
$images = @($imageContexts.Keys | ForEach-Object { "lms/${_}:dev" })

# 'a,b' arrives as one string with powershell -File: split it.
$Scan = @($Scan | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$Image = @($Image | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$badScan = @($Scan | Where-Object { $_ -notin 'all', 'secrets', 'dependencies', 'images', 'hardening' })
if ($badScan.Count -gt 0) { throw "Unknown scan(s): $($badScan -join ', '). Use all, secrets, dependencies, images or hardening." }
if ($Scan -contains 'all') { $Scan = @('secrets', 'dependencies', 'images', 'hardening') }
$results = New-Object System.Collections.Generic.List[object]

function Add-Result([string] $name, [bool] $ok, [string] $detail) {
    $results.Add([pscustomobject]@{ Scan = $name; Result = $(if ($ok) { 'PASS' } else { 'FAIL' }); Detail = $detail })
}

# Runs a native command, echoes its output and returns its exit code (stderr is output, not an error).
function Invoke-Native([string] $exe, [string[]] $arguments) {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $exe @arguments 2>&1 | ForEach-Object { Write-Host "    $_" }
        return $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previous
    }
}

# The findings of one Trivy JSON report: one object per vulnerability.
function Read-TrivyReport([string] $path) {
    if (-not (Test-Path $path)) { return @() }
    $report = [System.IO.File]::ReadAllText($path) | ConvertFrom-Json
    $found = @()
    foreach ($result in @($report.Results)) {
        if ($null -eq $result -or $null -eq $result.PSObject.Properties['Vulnerabilities'] -or $null -eq $result.Vulnerabilities) { continue }
        foreach ($v in @($result.Vulnerabilities)) {
            # In an image, the jar the package is in (PkgPath); in a filesystem scan, the pom (Target).
            $where = $result.Target
            if ($null -ne $v.PSObject.Properties['PkgPath'] -and $v.PkgPath) { $where = $v.PkgPath }
            $found += [pscustomobject]@{
                Target = $where; Package = $v.PkgName; Id = $v.VulnerabilityID; Severity = $v.Severity
                Installed = $v.InstalledVersion; Fixed = $v.FixedVersion
            }
        }
    }
    return $found
}

function Show-Findings($findings) {
    if (@($findings).Count -eq 0) { return }
    $findings | Sort-Object Severity, Package, Id, Target -Unique |
        Format-Table -AutoSize Severity, Id, Package, Installed, Fixed, Target | Out-String -Width 220 |
        ForEach-Object { Write-Host $_ }
}

function Invoke-Trivy([string] $report, [string[]] $extraMounts, [string[]] $arguments) {
    $path = [System.IO.Path]::Combine($outDir, $report)
    Remove-Item -Force -ErrorAction SilentlyContinue $path
    $code = Invoke-Native 'docker' (@('run', '--rm', '-v', "${TrivyCache}:/root/.cache", '-v', "${repoRoot}:/repo:ro",
        '-v', "${outDir}:/out") + $extraMounts + @($TrivyImage) + $arguments + $TrivyArgs + $ignoreArgs +
        @('--format', 'json', '--output', "/out/$report"))
    if ($Sarif -and (Test-Path $path)) {
        $sarifName = [System.IO.Path]::ChangeExtension($report, 'sarif')
        $null = Invoke-Native 'docker' @('run', '--rm', '-v', "${outDir}:/out", $TrivyImage, 'convert', '--format', 'sarif',
            '--output', "/out/$sarifName", "/out/$report")
    }
    return [pscustomobject]@{ Code = $code; Findings = @(Read-TrivyReport $path) }
}

$null = Get-Command docker -ErrorAction Stop
if (-not $OutDir) { $OutDir = [System.IO.Path]::Combine([System.IO.Path]::GetTempPath(), 'lms-security-scan') }
$null = New-Item -ItemType Directory -Force $OutDir
$outDir = (Resolve-Path $OutDir).Path
$ignoreArgs = @()
if (Test-Path ([System.IO.Path]::Combine($repoRoot, '.trivyignore'))) { $ignoreArgs = @('--ignorefile', '/repo/.trivyignore') }
if ($Image.Count -gt 0) {
    $unknown = @($Image | Where-Object { $images -notcontains "lms/${_}:dev" })
    if ($unknown.Count -gt 0) { throw "Unknown image(s): $($unknown -join ', '). Known: $($images -join ', ')" }
    $images = @($Image | ForEach-Object { "lms/${_}:dev" })
}

# 1. secrets
if ($Scan -contains 'secrets') {
    $arguments = @('run', '--rm', '-v', "${repoRoot}:/repo", $GitleaksImage, 'git', '/repo',
        '--config', '/repo/.gitleaks.toml', '--redact', '--no-banner', '--exit-code', '1')
    if ($GitLogOpts) {
        Write-Host "== secrets: gitleaks, commits $GitLogOpts"
        $arguments += "--log-opts=$GitLogOpts"
    } else {
        Write-Host '== secrets: gitleaks, whole git history'
    }
    $code = Invoke-Native 'docker' $arguments
    Add-Result 'secrets (gitleaks)' ($code -eq 0) $(if ($code -eq 0) { 'no leaks' } else { "leaks found (exit $code)" })
}

# 2. dependencies
if ($Scan -contains 'dependencies') {
    Write-Host '== dependencies: Trivy filesystem scan (pom.xml, package-lock.json)'
    $m2 = [System.IO.Path]::Combine([Environment]::GetFolderPath('UserProfile'), '.m2')
    if (-not $SkipResolve) {
        foreach ($project in $projects) {
            Write-Host "    resolving $project"
            $dir = [System.IO.Path]::Combine($repoRoot, $project)
            $wrapper = if ($env:OS -eq 'Windows_NT') { [System.IO.Path]::Combine($dir, 'mvnw.cmd') } else { [System.IO.Path]::Combine($dir, 'mvnw') }
            Push-Location $dir
            try {
                $code = Invoke-Native $wrapper @('-q', '-B', '-ntp', 'dependency:resolve')
            } finally {
                Pop-Location
            }
            if ($code -ne 0) { throw "Could not resolve the dependencies of $project (exit $code)" }
        }
    }
    # --offline-scan: Trivy reads the dependencies' poms from ~/.m2 instead of asking Maven Central (which
    # answers a scan of eight projects with HTTP 429).
    $run = Invoke-Trivy 'dependencies.json' @('-v', "${m2}:/root/.m2:ro", '-w', '/repo') @('fs', '--offline-scan',
        '--skip-dirs', '**/target', '--skip-dirs', '**/node_modules', '.')
    Show-Findings $run.Findings
    $ok = $run.Code -eq 0 -and $run.Findings.Count -eq 0
    Add-Result 'dependencies (Trivy fs)' $ok $(if ($ok) { 'no critical/high with a fix' } else { "$($run.Findings.Count) finding(s) (exit $($run.Code))" })
}

# 3. images
if ($Scan -contains 'images') {
    if (-not $NoBuild) {
        # The same images and tags as infra/compose/compose.yml (build context: the project folder).
        foreach ($image in $images) {
            $name = ($image -split '[/:]')[1]
            $project = $imageContexts[$name]
            Write-Host "== images: building $image from $project"
            $buildArgs = @('build', '-q', '--pull')
            if ($NoCache) { $buildArgs += '--no-cache' }
            $code = Invoke-Native 'docker' ($buildArgs + @('-t', $image, [System.IO.Path]::Combine($repoRoot, $project)))
            if ($code -ne 0) { throw "docker build of $image failed (exit $code)" }
        }
    }
    foreach ($image in $images) {
        Write-Host "== images: Trivy $image"
        $name = ($image -split '[/:]')[1]
        $run = Invoke-Trivy "image-$name.json" @('-v', '/var/run/docker.sock:/var/run/docker.sock') @('image', $image)
        Show-Findings $run.Findings
        $ok = $run.Code -eq 0 -and $run.Findings.Count -eq 0
        Add-Result "image $name" $ok $(if ($ok) { 'no critical/high with a fix' } else { "$($run.Findings.Count) finding(s) (exit $($run.Code))" })
    }
}

# 4. hardening
if ($Scan -contains 'hardening') {
    Write-Host '== hardening: scripts/check-hardening.ps1'
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    & ([System.IO.Path]::Combine($PSScriptRoot, 'check-hardening.ps1'))
    $code = $LASTEXITCODE
    $ErrorActionPreference = $previous
    Add-Result 'hardening (NFR-008)' ($code -eq 0) $(if ($code -eq 0) { 'actuator, CORS, prod Swagger OK' } else { 'see the problems above' })
}

Write-Host ''
Write-Host 'Security scan summary'
$results | Format-Table -AutoSize Scan, Result, Detail | Out-String -Width 200 | ForEach-Object { Write-Host $_ }
Write-Host "Trivy reports (JSON): $outDir"
if (@($results | Where-Object { $_.Result -eq 'FAIL' }).Count -gt 0) {
    Write-Host 'Security scan FAILED. Fix what has a fixed version (docs/security/hardening.md); never lower the severity.' -ForegroundColor Red
    exit 1
}
Write-Host 'Security scan passed.' -ForegroundColor Green
exit 0
