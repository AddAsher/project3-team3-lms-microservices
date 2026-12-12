<#
.SYNOPSIS
    One command for the LMS dev stack (Postgres, Kafka, Redis, config-server, six services, gateway).

.DESCRIPTION
    Wraps "docker compose" with the right compose file, env file and project name, so nobody has to
    remember them. Works in Windows PowerShell 5.1 and PowerShell 7. Run it from anywhere.

      up                 Build what changed, start everything, wait until every container is healthy.
                         Creates .env.dev from .env.example the first time.
                         Creates the dev JWT signing key secrets/jwt_private.pem the first time.
                         (git-ignored; made with a throwaway OpenSSL container, as Windows has no OpenSSL).
      down               Stop and remove the containers. Data (database, Kafka) is kept.
      ps                 Show container status and health.
      logs [name]        Follow logs of one container, or of all of them.
      rebuild <name>     Rebuild one image and restart only that container.
      restart <name>     Restart one container without rebuilding (e.g. config-server after editing config-repo/).
      reset              Stop everything AND delete the database and Kafka volumes. Asks first.

    Mac and Linux: the Makefile in the repo root has the same targets (make up ENV=dev).

.PARAMETER Command
    up, down, ps, logs, rebuild, restart or reset.

.PARAMETER Name
    Container name for logs, rebuild and restart, e.g. course-service.

.PARAMETER EnvName
    Environment (alias -Env): reads .env.<EnvName> from the repo root. Default dev.

.EXAMPLE
    .\scripts\lms.ps1 up

.EXAMPLE
    .\scripts\lms.ps1 rebuild course-service
#>
# A plain param block (no [CmdletBinding]), like new-service.ps1.
param(
    [string] $Command = '',
    [string] $Name = '',
    [ValidatePattern('^[a-z][a-z-]*$')]
    [Alias('Env')]
    [string] $EnvName = 'dev'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot    = Split-Path -Parent $PSScriptRoot
$composeFile = [System.IO.Path]::Combine($repoRoot, 'infra', 'compose', 'compose.yml')
$envFile     = [System.IO.Path]::Combine($repoRoot, ".env.$EnvName")
$envExample  = [System.IO.Path]::Combine($repoRoot, '.env.example')
$secretsDir  = [System.IO.Path]::Combine($repoRoot, 'secrets')
$jwtKeyFile  = [System.IO.Path]::Combine($secretsDir, 'jwt_private.pem')
$project     = 'lms'

function Invoke-Compose {
    param([string[]] $ComposeArgs)
    $allArgs = @('compose', '-p', $project, '-f', $composeFile, '--env-file', $envFile) + $ComposeArgs
    # docker compose writes progress to stderr. When output is redirected, Windows PowerShell 5.1 turns
    # each stderr line into an error record, which "Stop" would treat as fatal. Judge by the exit code.
    $ErrorActionPreference = 'Continue'
    & docker @allArgs
    if ($LASTEXITCODE -ne 0) {
        throw "docker compose $($ComposeArgs -join ' ') failed (exit code $LASTEXITCODE)."
    }
}

function Assert-Docker {
    $ErrorActionPreference = 'Continue'
    & docker info --format '{{.ServerVersion}}' *> $null
    if ($LASTEXITCODE -ne 0) {
        throw 'Docker is not running. Start Docker Desktop, wait until it says "running", and try again.'
    }
}

function Assert-EnvFile {
    if (Test-Path -LiteralPath $envFile) { return }
    if ($EnvName -ne 'dev') {
        throw "Missing $envFile. Create it from .env.example first."
    }
    Copy-Item -LiteralPath $envExample -Destination $envFile
    Write-Warning ".env.dev did not exist, so it was created from .env.example. Change every 'change-me' password in it, then run '.\scripts\lms.ps1 reset' and 'up' again (the database keeps the passwords it was created with)."
}

function Assert-JwtKey {
    # identity-service signs tokens with this key (compose mounts it as the secret jwt_private.pem).
    # Dev only: stage and prod get their key from a real secret store, never from this script.
    if (Test-Path -LiteralPath $jwtKeyFile -PathType Container) {
        throw "$jwtKeyFile is a folder (docker creates one when the file is missing). Delete it and run up again."
    }
    if (Test-Path -LiteralPath $jwtKeyFile -PathType Leaf) { return }
    New-Item -ItemType Directory -Force -Path $secretsDir | Out-Null
    Write-Host "Creating the dev JWT signing key secrets\jwt_private.pem (RSA 2048, git-ignored)."
    $ErrorActionPreference = 'Continue'
    # chmod 0644: on Linux hosts the bind-mounted file keeps its mode, and the container runs as uid 10001.
    $output = & docker run --rm -v "${secretsDir}:/out" --entrypoint sh alpine/openssl -c `
        'openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out /out/jwt_private.pem && chmod 0644 /out/jwt_private.pem' 2>&1
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $jwtKeyFile -PathType Leaf)) {
        throw "Could not create $jwtKeyFile with the alpine/openssl container (exit code $LASTEXITCODE): $($output -join ' ')"
    }
}

function Assert-Name([string] $what) {
    if ([string]::IsNullOrWhiteSpace($Name)) {
        throw "Give a container name: .\scripts\lms.ps1 $what <name>   (e.g. course-service)"
    }
}

switch ($Command) {
    'up' {
        Assert-Docker
        Assert-EnvFile
        Assert-JwtKey
        $timer = [System.Diagnostics.Stopwatch]::StartNew()
        # Build first, then start: "up --wait" times out if it has to wait for a long first build.
        Invoke-Compose @('build')
        $built = $timer.Elapsed
        Invoke-Compose @('up', '-d', '--wait', '--wait-timeout', '420')
        $timer.Stop()
        Write-Host ("Build {0:mm\:ss}, start {1:mm\:ss}, total {2:mm\:ss}." -f $built, ($timer.Elapsed - $built), $timer.Elapsed)
        Write-Host 'Stack is up. Gateway: http://localhost:8080   Smoke test: .\tests\api\smoke.ps1'
    }
    'down' {
        Assert-EnvFile
        Invoke-Compose @('down')
    }
    'ps' {
        Assert-EnvFile
        Invoke-Compose @('ps', '--all')
    }
    'logs' {
        Assert-EnvFile
        if ([string]::IsNullOrWhiteSpace($Name)) {
            Invoke-Compose @('logs', '-f', '--tail', '200')
        } else {
            Invoke-Compose @('logs', '-f', '--tail', '200', $Name)
        }
    }
    'rebuild' {
        Assert-Name 'rebuild'
        Assert-Docker
        Assert-EnvFile
        Assert-JwtKey
        Invoke-Compose @('build', $Name)
        Invoke-Compose @('up', '-d', '--no-deps', '--wait', '--wait-timeout', '300', $Name)
    }
    'restart' {
        Assert-Name 'restart'
        Assert-EnvFile
        Invoke-Compose @('restart', $Name)
    }
    'reset' {
        Assert-EnvFile
        Write-Warning 'This stops the stack and DELETES the database and Kafka volumes. All local data is lost.'
        $answer = Read-Host 'Type RESET to confirm'
        if ($answer -cne 'RESET') {
            Write-Host 'Cancelled. Nothing was deleted.'
            return
        }
        Invoke-Compose @('down', '-v')
        Write-Host 'Stack stopped and volumes deleted. The next "up" starts with empty databases.'
    }
    default {
        Write-Host 'Usage: .\scripts\lms.ps1 up | down | ps | logs [name] | rebuild <name> | restart <name> | reset'
        Write-Host 'Details: Get-Help .\scripts\lms.ps1 -Detailed'
        if ($Command -ne '') { exit 1 }
    }
}
