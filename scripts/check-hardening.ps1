<#
.SYNOPSIS
    Checks the NFR-008 / P3-SEC-001 hardening rules in the configuration files.

.DESCRIPTION
    Reads every application*.yml of the services and platform projects (src/main/resources) and every
    file in config-repo/, plus infra/compose/*.yml and .env.example, and checks:

      1. Actuator: every management.endpoints.web.exposure.include lists only health and/or prometheus,
         and nothing turns more on through an environment variable (MANAGEMENT_ENDPOINTS_WEB_EXPOSURE_*).
      2. CORS: every allowed-origins / allowed-origin-patterns value on the gateway is an explicit list
         (no '*'), and no Java code under src/main allows every origin.
      3. Prod: the prod profile turns Swagger off: config-repo/application-prod.yml (every service) and
         config-repo/api-gateway-prod.yml set springdoc.api-docs.enabled and springdoc.swagger-ui.enabled
         to false, the gateway's prod file also sets lms.gateway.api-docs.enabled to false, and its CORS
         origins come from CORS_ALLOWED_ORIGINS with no default.

    The running stack is checked by the tests instead (ActuatorIntegrationTest, ManagementPortTest,
    ConfigServerIntegrationTest, SecurityHeadersTest) and by tests/api/gateway-security.ps1 in CI.

    Prints every problem and exits with 1 if there is one, else 0. Works in Windows PowerShell 5.1 and
    PowerShell 7 (Windows and Linux). Run by scripts/security-scan.ps1 and the hardening job of
    .github/workflows/security.yml. ASSUMPTIONS D-20.

.EXAMPLE
    .\scripts\check-hardening.ps1
    pwsh scripts/check-hardening.ps1
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$script:problems = New-Object System.Collections.Generic.List[string]
$script:checks = 0

function Add-Problem([string] $message) { $script:problems.Add($message) }

function Get-RepoPath([string] $path) {
    $full = [System.IO.Path]::GetFullPath($path)
    return $full.Substring($repoRoot.Length + 1).Replace('\', '/')
}

# A small YAML reader: block mappings only (enough for these files). Returns one entry per key with a
# scalar value: Path (dotted keys, e.g. management.endpoints.web.exposure.include), Value, Line.
function Read-YamlScalars([string] $file) {
    $result = New-Object System.Collections.Generic.List[object]
    $stack = New-Object System.Collections.Generic.List[object]
    $lineNo = 0
    foreach ($line in [System.IO.File]::ReadAllLines($file)) {
        $lineNo++
        if ($line -match '^\s*(#|$)' -or $line -match '^\s*-') { continue }
        if ($line -notmatch '^(\s*)([^:#\s][^:#]*?):(\s+(.*))?$') { continue }
        $indent = $Matches[1].Length
        $key = $Matches[2].Trim().Trim("'", '"')
        $value = if ($Matches[4]) { ($Matches[4] -replace '\s+#.*$', '').Trim().Trim("'", '"') } else { '' }
        while ($stack.Count -gt 0 -and $stack[$stack.Count - 1].Indent -ge $indent) { $stack.RemoveAt($stack.Count - 1) }
        $path = (@($stack | ForEach-Object { $_.Key }) + $key) -join '.'
        if ($value -eq '') {
            $stack.Add([pscustomobject]@{ Indent = $indent; Key = $key })
        } else {
            $result.Add([pscustomobject]@{ Path = $path; Value = $value; Line = $lineNo })
        }
    }
    return $result
}

function Get-YamlValue($scalars, [string] $path) {
    $match = @($scalars | Where-Object { $_.Path -eq $path })
    if ($match.Count -eq 0) { return $null }
    return $match[$match.Count - 1].Value
}

# The configuration files: each project's application*.yml and config-repo/.
$yamlFiles = New-Object System.Collections.Generic.List[string]
foreach ($group in 'services', 'platform') {
    foreach ($project in Get-ChildItem -Directory ([System.IO.Path]::Combine($repoRoot, $group))) {
        $resources = [System.IO.Path]::Combine($project.FullName, 'src', 'main', 'resources')
        if (Test-Path $resources) {
            Get-ChildItem -File $resources -Filter 'application*.y*ml' | ForEach-Object { $yamlFiles.Add($_.FullName) }
        }
    }
}
Get-ChildItem -File ([System.IO.Path]::Combine($repoRoot, 'config-repo')) -Filter '*.y*ml' |
    ForEach-Object { $yamlFiles.Add($_.FullName) }

$exposures = 0
$origins = 0
foreach ($file in $yamlFiles) {
    $rel = Get-RepoPath $file
    foreach ($entry in Read-YamlScalars $file) {
        # 1. Actuator exposure (D-20: health and prometheus only).
        if ($entry.Path -like '*management.endpoints.web.exposure.*') {
            $exposures++
            $script:checks++
            $leaf = $entry.Path.Substring($entry.Path.LastIndexOf('.') + 1)
            $names = @($entry.Value -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
            $extra = @($names | Where-Object { $_ -notin 'health', 'prometheus' })
            if ($leaf -eq 'include' -and $extra.Count -gt 0) {
                Add-Problem "${rel}:$($entry.Line) exposes actuator endpoint(s) $($extra -join ', '): only health and prometheus are allowed (D-20)"
            } elseif ($leaf -ne 'include' -and $leaf -ne 'exclude') {
                Add-Problem "${rel}:$($entry.Line) sets $($entry.Path): only exposure.include (health,prometheus) is expected"
            }
        }
        # 2. CORS origins: an explicit list, never '*'.
        if ($entry.Path -match '(allowed-origins|allowed-origin-patterns|allowedOrigins|allowedOriginPatterns)$') {
            $origins++
            $script:checks++
            if ($entry.Value -match '\*') {
                Add-Problem "${rel}:$($entry.Line) $($entry.Path) is '$($entry.Value)': CORS must list the allowed origins, no wildcard"
            }
        }
    }
}
if ($exposures -eq 0) { Add-Problem 'No management.endpoints.web.exposure.include found: the check found nothing to check' }
if ($origins -eq 0) { Add-Problem 'No CORS allowed-origins found on the gateway: the check found nothing to check' }

# Environment variables that could widen the actuator or CORS at deploy time.
$envFiles = @(Get-ChildItem -File ([System.IO.Path]::Combine($repoRoot, 'infra', 'compose')) -Filter '*.y*ml' |
    ForEach-Object { $_.FullName })
$envExample = [System.IO.Path]::Combine($repoRoot, '.env.example')
if (Test-Path $envExample) { $envFiles += $envExample }
foreach ($file in $envFiles) {
    $rel = Get-RepoPath $file
    $lineNo = 0
    foreach ($line in [System.IO.File]::ReadAllLines($file)) {
        $lineNo++
        if ($line -match '^\s*#') { continue }
        $script:checks++
        if ($line -match 'MANAGEMENT_ENDPOINTS_WEB_EXPOSURE|MANAGEMENT_ENDPOINT_\w+_ENABLED') {
            Add-Problem "${rel}:$lineNo sets the actuator exposure through the environment: '$($line.Trim())'"
        }
        if ($line -match 'CORS_ALLOWED_ORIGINS\s*[:=]\s*\S*\*') {
            Add-Problem "${rel}:$lineNo CORS_ALLOWED_ORIGINS has a wildcard: '$($line.Trim())'"
        }
    }
}

# Java code that allows every origin.
foreach ($group in 'services', 'platform') {
    $sources = Get-ChildItem -Recurse -File ([System.IO.Path]::Combine($repoRoot, $group)) -Filter '*.java' |
        Where-Object { $_.FullName -match '[\\/]src[\\/]main[\\/]' }
    foreach ($source in $sources) {
        $script:checks++
        $hits = Select-String -Path $source.FullName -Pattern `
            'allowedOrigins\(\s*"\*"|addAllowedOrigin(Pattern)?\(\s*"\*"|CorsConfiguration\.ALL|@CrossOrigin(?!\s*\(\s*origins\s*=\s*"[^*"]+")'
        foreach ($hit in @($hits)) {
            Add-Problem "$(Get-RepoPath $source.FullName):$($hit.LineNumber) allows every CORS origin: '$($hit.Line.Trim())'"
        }
    }
}

# 3. Prod: Swagger off, CORS from the environment with no default.
function Assert-Value([string] $file, [string] $path, [string] $expected) {
    $full = [System.IO.Path]::Combine($repoRoot, $file)
    $script:checks++
    if (-not (Test-Path $full)) { Add-Problem "$file is missing"; return }
    $actual = Get-YamlValue (Read-YamlScalars $full) $path
    if ($actual -cne $expected) {
        Add-Problem "$file sets $path to '$actual', expected '$expected' (prod: no Swagger, D-19)"
    }
}
foreach ($file in 'config-repo/application-prod.yml', 'config-repo/api-gateway-prod.yml') {
    Assert-Value $file 'springdoc.api-docs.enabled' 'false'
    Assert-Value $file 'springdoc.swagger-ui.enabled' 'false'
}
Assert-Value 'config-repo/api-gateway-prod.yml' 'lms.gateway.api-docs.enabled' 'false'
Assert-Value 'config-repo/api-gateway-prod.yml' `
    'spring.cloud.gateway.server.webflux.globalcors.cors-configurations.[/**].allowed-origins' '${CORS_ALLOWED_ORIGINS}'

if ($script:problems.Count -gt 0) {
    $script:problems | ForEach-Object { Write-Host "PROBLEM: $_" }
    Write-Host ''
    Write-Host "Hardening check FAILED: $($script:problems.Count) problem(s) (NFR-008, P3-SEC-001, docs/security/hardening.md)."
    exit 1
}
Write-Host ("Hardening check OK: actuator health/prometheus only ({0} settings), CORS allowlist ({1} settings)," -f $exposures, $origins) `
    ("Swagger off in prod; {0} checks in {1} config files." -f $script:checks, $yamlFiles.Count)
exit 0
