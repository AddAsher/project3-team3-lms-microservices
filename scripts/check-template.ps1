<#
.SYNOPSIS
    Checks that the service template files are identical in all six services.

.DESCRIPTION
    identity-service is the template (docs/SERVICE_TEMPLATE.md, "The template files are the same in all six
    services"). For every other service under services/, each template file of identity-service is renamed
    the way new-service.ps1 renames it (artifact name, Java package, *ServiceApplication class, port, database
    and user, /api/v1/<package>) and compared with that service's copy. Line endings are ignored.

    Whole files: common/, the template part of security/, config/OpenApiConfig.java, the test support/
    package and the template tests, Dockerfile, .dockerignore and the Maven wrapper.
    Sections only: <properties> and <build> of pom.xml (dependencies are the service's own), and the
    top-level blocks server, info, management, logging and springdoc of application.yml, plus management
    of application-test.yml (the spring and lms blocks are the service's own).

    Prints every difference and exits with 1 if there is one (or a template file is missing), else 0.
    Works in Windows PowerShell 5.1 and PowerShell 7 (Windows and Linux). CI runs it in the
    template-parity job (.github/workflows/ci.yml).

.PARAMETER Template
    The template service folder name. Default identity-service.

.EXAMPLE
    .\scripts\check-template.ps1
    pwsh scripts/check-template.ps1
#>
param(
    [string] $Template = 'identity-service'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$servicesDir = [System.IO.Path]::Combine($repoRoot, 'services')

# Template files, relative to the service folder. {pkg} is the service's Java package folder.
$wholeFiles = @(
    'src/main/java/com/syskan/lms/{pkg}/common/ApiException.java'
    'src/main/java/com/syskan/lms/{pkg}/common/BadRequestException.java'
    'src/main/java/com/syskan/lms/{pkg}/common/ConflictException.java'
    'src/main/java/com/syskan/lms/{pkg}/common/ErrorResponse.java'
    'src/main/java/com/syskan/lms/{pkg}/common/ErrorResponseWriter.java'
    'src/main/java/com/syskan/lms/{pkg}/common/ForbiddenException.java'
    'src/main/java/com/syskan/lms/{pkg}/common/GlobalExceptionHandler.java'
    'src/main/java/com/syskan/lms/{pkg}/common/NotFoundException.java'
    'src/main/java/com/syskan/lms/{pkg}/common/RequestIdFilter.java'
    'src/main/java/com/syskan/lms/{pkg}/common/UnauthorizedException.java'
    'src/main/java/com/syskan/lms/{pkg}/common/package-info.java'
    'src/main/java/com/syskan/lms/{pkg}/config/OpenApiConfig.java'
    'src/main/java/com/syskan/lms/{pkg}/security/RestAccessDeniedHandler.java'
    'src/main/java/com/syskan/lms/{pkg}/security/RestAuthenticationEntryPoint.java'
    'src/main/java/com/syskan/lms/{pkg}/security/RestAuthenticationFailureHandler.java'
    'src/main/java/com/syskan/lms/{pkg}/security/SecurityConfig.java'
    'src/main/java/com/syskan/lms/{pkg}/security/package-info.java'
    'src/test/java/com/syskan/lms/{pkg}/ActuatorIntegrationTest.java'
    'src/test/java/com/syskan/lms/{pkg}/ApplicationStartupIntegrationTest.java'
    'src/test/java/com/syskan/lms/{pkg}/common/ApiExceptionTest.java'
    'src/test/java/com/syskan/lms/{pkg}/common/GlobalExceptionHandlerIntegrationTest.java'
    'src/test/java/com/syskan/lms/{pkg}/common/RequestIdFilterTest.java'
    'src/test/java/com/syskan/lms/{pkg}/security/JwksUnavailableIntegrationTest.java'
    'src/test/java/com/syskan/lms/{pkg}/security/JwtIssuerAudienceValidationTest.java'
    'src/test/java/com/syskan/lms/{pkg}/security/JwtRolesMappingTest.java'
    'src/test/java/com/syskan/lms/{pkg}/security/RestAccessDeniedHandlerTest.java'
    'src/test/java/com/syskan/lms/{pkg}/security/SecurityIntegrationTest.java'
    'src/test/java/com/syskan/lms/{pkg}/security/SecurityPublicPathsTest.java'
    'src/test/java/com/syskan/lms/{pkg}/support/AbstractIntegrationTest.java'
    'src/test/java/com/syskan/lms/{pkg}/support/PostgresTestcontainer.java'
    'src/test/java/com/syskan/lms/{pkg}/support/PostgresTestcontainerLifecycleIntegrationTest.java'
    'src/test/java/com/syskan/lms/{pkg}/support/TestAdminController.java'
    'src/test/java/com/syskan/lms/{pkg}/support/TestErrorController.java'
    'Dockerfile'
    '.dockerignore'
    'mvnw'
    'mvnw.cmd'
    '.mvn/wrapper/maven-wrapper.properties'
)

# File -> what to compare: XML elements (pom) or top-level YAML blocks.
$pomSections = @('properties', 'build')
$yamlBlocks = [ordered]@{
    'src/main/resources/application.yml'      = @('server', 'info', 'management', 'logging', 'springdoc')
    'src/main/resources/application-test.yml' = @('management')
}

function Read-Text([string] $path) {
    # Line endings and a trailing newline don't count.
    $text = [System.IO.File]::ReadAllText($path)
    return $text.Replace("`r`n", "`n").TrimEnd("`n")
}

function Get-ServiceInfo([string] $name) {
    $dir = [System.IO.Path]::Combine($servicesDir, $name)
    $javaRoot = [System.IO.Path]::Combine($dir, 'src', 'main', 'java', 'com', 'syskan', 'lms')
    $packages = @(Get-ChildItem -LiteralPath $javaRoot -Directory)
    if ($packages.Count -ne 1) { throw "$name has $($packages.Count) packages under com/syskan/lms, expected 1" }
    $package = $packages[0].Name
    $app = @(Get-ChildItem -LiteralPath $packages[0].FullName -Filter '*ServiceApplication.java' -File)
    if ($app.Count -ne 1) { throw "$name has no single *ServiceApplication.java" }
    $yaml = Read-Text ([System.IO.Path]::Combine($dir, 'src', 'main', 'resources', 'application.yml'))
    $port = [regex]::Match($yaml, '\$\{SERVER_PORT:(\d+)\}').Groups[1].Value
    $db = [regex]::Match($yaml, 'jdbc:postgresql://[^/]+/(\w+)_db').Groups[1].Value
    if (-not $port -or -not $db) { throw "$name application.yml: port or database not found" }
    return [pscustomobject]@{
        Name = $name; Dir = $dir; Package = $package; Port = $port; Db = $db
        Class = [System.IO.Path]::GetFileNameWithoutExtension($app[0].Name)
    }
}

# The same renames as new-service.ps1, from the template service to $to.
function Convert-ToService([string] $text, $from, $to) {
    $pairs = [ordered]@{
        $from.Class                     = $to.Class
        "com.syskan.lms.$($from.Package)" = "com.syskan.lms.$($to.Package)"
        $from.Name                      = $to.Name
        "$($from.Db)_db"                = "$($to.Db)_db"
        "$($from.Db)_user"              = "$($to.Db)_user"
        "/api/v1/$($from.Package)"      = "/api/v1/$($to.Package)"
    }
    # Kept on purpose, like the JWKS port below: where the template names itself as the token issuer
    # ("identity-service's public keys", "a discovery endpoint identity-service does not have"), every
    # service names identity-service too.
    $keep = [char]0 + 'TEMPLATE' + [char]0
    $text = [regex]::Replace($text, "$([regex]::Escape($from.Name))(?='s )|(?<=endpoint )$([regex]::Escape($from.Name))", $keep)
    foreach ($key in $pairs.Keys) { $text = $text.Replace($key, $pairs[$key]) }
    $text = $text.Replace($keep, $from.Name)
    # The JWKS URI keeps identity-service's port in every service.
    return [regex]::Replace($text, "$($from.Port)(?!/\.well-known/jwks\.json)", $to.Port)
}

function Get-PomSection([string] $text, [string] $element) {
    $m = [regex]::Match($text, "(?s)\n(\s*<$element>.*?</$element>)")
    if ($m.Success) { return $m.Groups[1].Value }
    return $null
}

# A top-level YAML block: its key line and every following line that is blank or indented.
function Get-YamlBlock([string] $text, [string] $key) {
    $lines = $text -split "`n"
    $out = New-Object System.Collections.Generic.List[string]
    $inside = $false
    foreach ($line in $lines) {
        if ($inside) {
            if ($line -match '^\S') { break }
            $out.Add($line)
        } elseif ($line -eq "${key}:") {
            $inside = $true
            $out.Add($line)
        }
    }
    if (-not $inside) { return $null }
    return ($out -join "`n").TrimEnd("`n", ' ')
}

# The first lines where two texts differ, for the report.
function Show-Difference([string] $expected, [string] $actual) {
    $a = $expected -split "`n"
    $b = $actual -split "`n"
    $max = [Math]::Max($a.Count, $b.Count)
    $shown = 0
    for ($i = 0; $i -lt $max -and $shown -lt 3; $i++) {
        $left = if ($i -lt $a.Count) { $a[$i] } else { '<end of file>' }
        $right = if ($i -lt $b.Count) { $b[$i] } else { '<end of file>' }
        if ($left -ne $right) {
            Write-Host ("      line {0}: template: {1}" -f ($i + 1), $left.Trim())
            Write-Host ("      line {0}: service:  {1}" -f ($i + 1), $right.Trim())
            $shown++
        }
    }
}

$from = Get-ServiceInfo $Template
$others = @(Get-ChildItem -LiteralPath $servicesDir -Directory | Where-Object { $_.Name -ne $Template } |
    Sort-Object Name | ForEach-Object { Get-ServiceInfo $_.Name })

$problems = 0
$checked = 0
foreach ($to in $others) {
    $items = New-Object System.Collections.Generic.List[object]
    foreach ($rel in $wholeFiles) {
        $items.Add(@{ Rel = $rel; Kind = 'file'; Part = $null })
    }
    $items.Add(@{ Rel = 'pom.xml'; Kind = 'pom'; Part = $null })
    foreach ($rel in $yamlBlocks.Keys) { $items.Add(@{ Rel = $rel; Kind = 'yaml'; Part = $yamlBlocks[$rel] }) }

    foreach ($item in $items) {
        $srcPath = [System.IO.Path]::Combine($from.Dir, $item.Rel.Replace('{pkg}', $from.Package))
        $dstRel = $item.Rel.Replace('{pkg}', $to.Package)
        $dstPath = [System.IO.Path]::Combine($to.Dir, $dstRel)
        if (-not (Test-Path -LiteralPath $srcPath -PathType Leaf)) {
            Write-Host "MISSING in template: services/$($from.Name)/$($item.Rel.Replace('{pkg}', $from.Package))"
            $problems++
            continue
        }
        if (-not (Test-Path -LiteralPath $dstPath -PathType Leaf)) {
            Write-Host "MISSING: services/$($to.Name)/$dstRel"
            $problems++
            continue
        }
        $expected = Convert-ToService (Read-Text $srcPath) $from $to
        $actual = Read-Text $dstPath
        $pairs = @()
        switch ($item.Kind) {
            'file' { $pairs = @(@{ Label = ''; E = $expected; A = $actual }) }
            'pom' {
                $pairs = @($pomSections | ForEach-Object {
                    @{ Label = " <$_>"; E = (Get-PomSection $expected $_); A = (Get-PomSection $actual $_) } })
            }
            'yaml' {
                $pairs = @($item.Part | ForEach-Object {
                    @{ Label = " block '$_'"; E = (Get-YamlBlock $expected $_); A = (Get-YamlBlock $actual $_) } })
            }
        }
        foreach ($pair in $pairs) {
            $checked++
            if ($pair.E -cne $pair.A) {
                Write-Host "DIFFERS: services/$($to.Name)/$dstRel$($pair.Label)"
                if ($null -eq $pair.A) { Write-Host '      missing in the service' }
                elseif ($null -eq $pair.E) { Write-Host '      missing in the template' }
                else { Show-Difference $pair.E $pair.A }
                $problems++
            }
        }
    }
}

if ($problems -gt 0) {
    Write-Host ''
    Write-Host "Template parity FAILED: $problems difference(s). Template files must match services/$Template" `
        '(docs/SERVICE_TEMPLATE.md). Fix the template in identity-service first, then copy it to every service.'
    exit 1
}
Write-Host ("Template parity OK: {0} template files and sections identical in {1} services ({2} comparisons)." -f `
    ($wholeFiles.Count + $pomSections.Count + @($yamlBlocks.Values | ForEach-Object { $_ }).Count), ($others.Count + 1), $checked)
exit 0
