<#
.SYNOPSIS
    Creates a new service under services/ by copying the identity-service template.

.DESCRIPTION
    Copies services/identity-service to services/<Name> (skipping build output and IDE files)
    and renames everything identity-specific: artifact and application name, Java package and
    folders, the *ServiceApplication class, port, database and user, the /api/v1/<package> path
    and the README. The JWKS URI keeps port 8081 and the token issuer stays "lms-identity" on
    purpose: every service validates tokens against identity-service's keys and issuer.

    Works in Windows PowerShell 5.1 and PowerShell 7. Run it from anywhere.

.PARAMETER Name
    Service folder and artifact name, e.g. course-service. Must end in "-service".

.PARAMETER Package
    Last part of the Java package (com.syskan.lms.<Package>) and of the API path
    (/api/v1/<Package>), e.g. course.

.PARAMETER Port
    HTTP port, e.g. 8082.

.PARAMETER Db
    Database prefix: gives <Db>_db and <Db>_user, e.g. course.

.PARAMETER Owns
    Optional one-line summary of the data the service owns, for its README (HLD section 3.3).

.EXAMPLE
    .\scripts\new-service.ps1 -Name course-service -Package course -Port 8082 -Db course
#>
# A plain param block (no [CmdletBinding]) on purpose: advanced scripts get a -Debug
# parameter whose alias "-db" would clash with -Db.
param(
    [ValidatePattern('^[a-z][a-z0-9]*(-[a-z0-9]+)*-service$')]
    [string] $Name = $(throw "-Name is required, e.g. -Name course-service"),

    [ValidatePattern('^[a-z][a-z0-9]*$')]
    [string] $Package = $(throw "-Package is required, e.g. -Package course"),

    [ValidateRange(1024, 65535)]
    [int] $Port = $(throw "-Port is required, e.g. -Port 8082"),

    [ValidatePattern('^[a-z][a-z0-9_]*$')]
    [string] $Db = $(throw "-Db is required, e.g. -Db course"),

    [string] $Owns = '_To be filled in by the service owner (see HLD section 3.3)._'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# ---- Template values (what gets replaced) ------------------------------------------------
$templateName    = 'identity-service'
$templatePackage = 'identity'
$templatePort    = '8081'
$templateDb      = 'identity'
$templateClass   = 'IdentityServiceApplication'

$excludedDirs  = @('target', '.idea', '.vscode', '.settings', 'node_modules', 'out')
$excludedFiles = @('.classpath', '.project', '.factorypath')
$binaryExts    = @('.jar', '.class', '.png', '.jpg', '.jpeg', '.gif', '.ico', '.zip', '.exe')

# ---- Paths --------------------------------------------------------------------------------
$repoRoot = Split-Path -Parent $PSScriptRoot
$source   = [System.IO.Path]::Combine($repoRoot, 'services', $templateName)
$target   = [System.IO.Path]::Combine($repoRoot, 'services', $Name)

if (-not (Test-Path -LiteralPath $source -PathType Container)) {
    throw "Template not found: $source"
}
if (Test-Path -LiteralPath $target) {
    throw "Target already exists: $target. Delete it first or pick another -Name."
}
if ($Name -eq $templateName) {
    throw "-Name must differ from the template ($templateName)."
}

# course-service -> CourseServiceApplication; enrolment-assessment-service -> EnrolmentAssessmentServiceApplication
$baseName = $Name.Substring(0, $Name.Length - '-service'.Length)
$pascal = (($baseName -split '-') | ForEach-Object { $_.Substring(0, 1).ToUpperInvariant() + $_.Substring(1) }) -join ''
$newClass = $pascal + 'ServiceApplication'

# Ordered literal replacements for file contents (case-sensitive).
$replacements = [ordered]@{
    $templateClass                         = $newClass
    "com.syskan.lms.$templatePackage"      = "com.syskan.lms.$Package"
    $templateName                          = $Name
    "${templateDb}_db"                     = "${Db}_db"
    "${templateDb}_user"                   = "${Db}_user"
    "/api/v1/$templatePackage"             = "/api/v1/$Package"
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Convert-Content([string] $text, [string] $relativePath) {
    foreach ($key in $replacements.Keys) {
        $text = $text.Replace($key, $replacements[$key])
    }
    # Port: everywhere except the JWKS URI, which always points at identity-service.
    $text = [regex]::Replace($text, "$templatePort(?!/\.well-known/jwks\.json)", [string] $Port)
    if ((Split-Path -Leaf $relativePath) -eq 'README.md') {
        $text = [regex]::Replace($text, '(?m)^\*\*Owns:\*\*.*$', "**Owns:** $Owns")
    }
    return $text
}

function Convert-RelativePath([string] $relativePath) {
    $sep = '[\\/]'
    $p = [regex]::Replace($relativePath, "(^|$sep)com($sep)syskan($sep)lms($sep)$templatePackage(?=$sep|$)",
        "`$1com`$2syskan`$3lms`$4$Package")
    return $p.Replace($templateClass, $newClass)
}

# ---- Copy and rewrite ---------------------------------------------------------------------
$sourceRoot = (Resolve-Path -LiteralPath $source).ProviderPath.TrimEnd('\', '/')
$copied = 0
$leftovers = New-Object System.Collections.Generic.List[string]

Get-ChildItem -LiteralPath $sourceRoot -Recurse -Force -File | ForEach-Object {
    $relative = $_.FullName.Substring($sourceRoot.Length).TrimStart('\', '/')
    $segments = $relative -split '[\\/]'
    $dirSegments = @()
    if ($segments.Length -gt 1) { $dirSegments = $segments[0..($segments.Length - 2)] }

    foreach ($segment in $dirSegments) {
        if ($excludedDirs -contains $segment) { return }
    }
    if ($excludedFiles -contains $_.Name -or $_.Extension -eq '.iml') { return }

    $newRelative = Convert-RelativePath $relative
    $destination = [System.IO.Path]::Combine($target, $newRelative)
    $destinationDir = Split-Path -Parent $destination
    if (-not (Test-Path -LiteralPath $destinationDir)) {
        New-Item -ItemType Directory -Path $destinationDir -Force | Out-Null
    }

    if ($binaryExts -contains $_.Extension.ToLowerInvariant()) {
        Copy-Item -LiteralPath $_.FullName -Destination $destination
    } else {
        $text = [System.IO.File]::ReadAllText($_.FullName)
        $converted = Convert-Content $text $relative
        [System.IO.File]::WriteAllText($destination, $converted, $utf8NoBom)
        # "lms-identity" is the token issuer every service checks (D-14), so it is meant to stay.
        if (($converted -replace 'lms-identity', '') -match '(?i)identity' -or $newRelative -match '(?i)identity') {
            $leftovers.Add($newRelative)
        }
    }
    $copied++
}

Write-Host "Created services/$Name ($copied files): package com.syskan.lms.$Package, class $newClass, port $Port, database ${Db}_db / ${Db}_user."
if ($leftovers.Count -gt 0) {
    Write-Warning ("'identity' still appears in: " + ($leftovers -join ', ') + '. Check these by hand.')
}
Write-Host "Next: cd services\$Name; .\mvnw.cmd verify   (Docker Desktop must be running)"
