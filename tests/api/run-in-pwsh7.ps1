<#
.SYNOPSIS
    Runs one of the API scripts under PowerShell 7 on Linux (in Docker), against the stack on this machine.

.DESCRIPTION
    CI runs the API scripts with PowerShell 7 on Linux (.github/workflows/ci.yml, job "stack"). This runs
    them the same way from a Windows machine, without installing PowerShell 7:

      - a small local image, lms-pwsh7: mcr.microsoft.com/powershell plus the Docker CLI (the scripts use
        docker exec), built the first time;
      - the repo mounted at /repo and the Docker socket mounted, so docker exec reaches the lms containers;
      - the stack reached at host.docker.internal (Docker Desktop forwards it to the host's published ports,
        including the ones published on 127.0.0.1 only), passed as -Gateway, -HostName and -Identity.

    For Docker Desktop (Windows, Mac). On a Linux host, run the scripts with pwsh directly, as CI does.
    Works in Windows PowerShell 5.1 and PowerShell 7. Exits with the script's exit code.

.PARAMETER Script
    smoke, identity-flow, gateway-security, swagger-check or assistant.

.PARAMETER BaseUrl
    The gateway as seen from this machine, e.g. https://localhost:8443 (stage, prod-like). Default: dev's gateway.
    localhost becomes host.docker.internal inside the container.

.PARAMETER SkipCertificateCheck
    Passed on: accept the self-signed certificate of the stage / prod-like edge (ASSUMPTIONS D-22).

.PARAMETER StubMode
    Only for assistant, passed on: P4 runs its stubs.

.EXAMPLE
    .\tests\api\run-in-pwsh7.ps1 smoke

.EXAMPLE
    .\tests\api\run-in-pwsh7.ps1 smoke -BaseUrl https://localhost:8443 -SkipCertificateCheck
#>
param(
    [ValidateSet('smoke', 'identity-flow', 'gateway-security', 'swagger-check', 'assistant')]
    [string] $Script = $(throw '-Script is required: smoke, identity-flow, gateway-security, swagger-check or assistant'),
    [string] $BaseUrl = '',
    [switch] $SkipCertificateCheck,
    [switch] $StubMode
)

Set-StrictMode -Version Latest
# Continue: Windows PowerShell 5.1 turns docker's progress on stderr into errors. Exit codes are checked.
$ErrorActionPreference = 'Continue'

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$image = 'lms-pwsh7'
$hostName = 'host.docker.internal'

& docker image inspect $image *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Building $image (PowerShell 7 + Docker CLI), once."
    $dockerfile = "FROM docker:cli AS cli`nFROM mcr.microsoft.com/powershell:latest`n" +
        "COPY --from=cli /usr/local/bin/docker /usr/local/bin/docker`n"
    $dockerfile | & docker build -q -t $image - | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not build $image." }
}

$gateway = "http://${hostName}:8080"
if ($BaseUrl) { $gateway = $BaseUrl -replace '://(localhost|127\.0\.0\.1)', "://$hostName" }
$scriptArgs = @('-Gateway', $gateway)
if ($SkipCertificateCheck) { $scriptArgs += '-SkipCertificateCheck' }
switch ($Script) {
    'smoke'         { $scriptArgs += @('-HostName', $hostName) }
    'swagger-check' { $scriptArgs += @('-HostName', $hostName) }
    'identity-flow' { $scriptArgs += @('-Identity', "http://${hostName}:8081") }
    'assistant'     { if ($StubMode) { $scriptArgs += '-StubMode' } }
}

& docker run --rm -v '/var/run/docker.sock:/var/run/docker.sock' -v "${repoRoot}:/repo" -w /repo $image `
    pwsh -NoProfile -File "./tests/api/$Script.ps1" @scriptArgs
exit $LASTEXITCODE
