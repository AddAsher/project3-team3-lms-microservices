<#
.SYNOPSIS
    One command for the LMS stack: dev (the default), stage or prod-like (Postgres, Kafka, Redis, config-server,
    six services, the gateway and the web app).

.DESCRIPTION
    Wraps "docker compose" with the right compose files, env file and project name, so nobody has to remember
    them. Works in Windows PowerShell 5.1 and PowerShell 7. Run it from anywhere.

      up                 Build what changed, start everything, wait until every container is healthy.
                         dev: creates .env.dev from .env.example and the dev JWT key secrets/jwt_private.pem the
                         first time (git-ignored; made with a throwaway OpenSSL container, as Windows has no OpenSSL).
                         Web app http://localhost:5173, gateway http://localhost:8080.
      up -Ha             dev in HA mode (compose.yml + compose.ha.yml, ASSUMPTIONS D-18): two replicas of api-gateway,
                         identity, course and enrolment-assessment, and an nginx edge on 8080.
      up -Env stage      Stage (compose.yml + compose.stage.yml, D-22): profile stage, TLS edge (API
                         https://localhost:8443, web app https://localhost:5443, http://localhost:8080 redirects),
                         docker secrets, JSON logs, the demo seed, CPU and memory limits, nothing else on the host.
      up -Env prod-like  Prod-like (compose.yml + compose.ha.yml + compose.stage.yml + compose.prod-like.yml):
                         stage plus the HA replicas, profile prod (no demo seed, Swagger off), strict CORS and a
                         bootstrap admin. Always HA.
                         stage and prod-like: the first time, creates .env.<env> (no passwords in it), random
                         passwords and a JWT key in secrets\<env>\, and a self-signed TLS certificate for localhost
                         in secrets\tls\ (all git-ignored). prod-like prints the bootstrap admin's sign-in once.
      down               Stop and remove the containers. Data (database, Kafka) is kept.
      ps                 Show container status and health.
      logs [name]        Follow logs of one container, or of all of them.
      rebuild <name>     Rebuild one image and restart only that container (e.g. web after a frontend change).
      restart <name>     Restart one container without rebuilding (e.g. config-server after editing config-repo/).
      reset              Stop everything AND delete that environment's database and Kafka volumes. Asks first.
      backup [list]      stage and prod-like: pg_dump of the six databases into the pgbackups volume (last 7 kept),
                         or list the backups (NFR-002, D-22).
      restore <stamp>    stage and prod-like: stop the six services, restore that backup, start them again.

    Only one environment runs at a time (they share the host ports). down, ps, logs, rebuild, restart, reset, backup
    and restore find the running one by themselves (compose records its files on every container), so -Env is only
    needed for up, or for reset when nothing runs. up refuses to start another environment, or another mode,
    while one runs ("down" first).

    Mac and Linux: the Makefile in the repo root has the same targets (make up ENV=dev|stage|prod-like, make up-ha).

.PARAMETER Command
    up, down, ps, logs, rebuild, restart, reset, backup or restore.

.PARAMETER Name
    Container name for logs, rebuild and restart (e.g. course-service), the backup timestamp for restore, or
    "list" for backup.

.PARAMETER Ha
    dev in HA mode: also use infra/compose/compose.ha.yml. Needed only for up; the other commands detect it.
    prod-like is always HA; stage never is.

.PARAMETER Yes
    Don't ask before reset and restore (scripts, the recovery drill, CD).

.PARAMETER EnvName
    Environment (alias -Env): dev (default), stage or prod-like. Reads .env.<EnvName> from the repo root.

.EXAMPLE
    .\scripts\lms.ps1 up

.EXAMPLE
    .\scripts\lms.ps1 up -Env stage

.EXAMPLE
    .\scripts\lms.ps1 rebuild course-service

.EXAMPLE
    .\scripts\lms.ps1 restore 20261218T221500Z
#>
# A plain param block (no [CmdletBinding]), like new-service.ps1.
param(
    [string] $Command = '',
    [string] $Name = '',
    [switch] $Ha,
    [switch] $Yes,
    [ValidateSet('dev', 'stage', 'prod-like')]
    [Alias('Env')]
    [string] $EnvName = 'dev'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot    = Split-Path -Parent $PSScriptRoot
$composeDir  = [System.IO.Path]::Combine($repoRoot, 'infra', 'compose')
$envExample  = [System.IO.Path]::Combine($repoRoot, '.env.example')
$secretsDir  = [System.IO.Path]::Combine($repoRoot, 'secrets')
$jwtKeyFile  = [System.IO.Path]::Combine($secretsDir, 'jwt_private.pem')
$tlsDir      = [System.IO.Path]::Combine($secretsDir, 'tls')
$project     = 'lms'
$appServices = @('identity-service', 'course-service', 'content-service', 'enrolment-assessment-service',
    'review-service', 'notification-reporting-service')

# ---- Modes: dev, dev-ha, stage, prod-like ----------------------------------------------------------------------

function Get-ComposeFiles([string] $mode) {
    $names = switch ($mode) {
        'dev'       { @('compose.yml') }
        'dev-ha'    { @('compose.yml', 'compose.ha.yml') }
        'stage'     { @('compose.yml', 'compose.stage.yml') }
        'prod-like' { @('compose.yml', 'compose.ha.yml', 'compose.stage.yml', 'compose.prod-like.yml') }
    }
    return @($names | ForEach-Object { [System.IO.Path]::Combine($composeDir, $_) })
}

function Get-EnvOfMode([string] $mode) {
    if ($mode -eq 'dev-ha') { return 'dev' }
    return $mode
}

# The running (or stopped but not removed) stack's mode, from the compose files recorded on its containers;
# $null when there is none.
function Get-RunningMode {
    $ErrorActionPreference = 'Continue'
    $ids = @(& docker ps -a -q --filter "label=com.docker.compose.project=$project" 2>$null)
    if ($LASTEXITCODE -ne 0 -or $ids.Count -eq 0) { return $null }
    # Labels as JSON: a Go template with a quoted label name would lose its quotes in Windows PowerShell 5.1.
    $found = @()
    foreach ($json in @(& docker inspect --format '{{json .Config.Labels}}' @ids 2>$null)) {
        $label = ($json | ConvertFrom-Json).PSObject.Properties['com.docker.compose.project.config_files']
        if ($null -ne $label) { $found += [string] $label.Value }
    }
    if ($found.Count -eq 0) { return $null }
    $files = $found -join ','
    if ($files -match 'compose\.prod-like\.yml') { return 'prod-like' }
    if ($files -match 'compose\.stage\.yml') { return 'stage' }
    if ($files -match 'compose\.ha\.yml') { return 'dev-ha' }
    return 'dev'
}

function Get-ModeLabel([string] $mode) {
    switch ($mode) {
        'dev'       { 'dev' }
        'dev-ha'    { 'dev in HA mode' }
        'stage'     { 'stage' }
        'prod-like' { 'prod-like' }
    }
}

function Invoke-Compose {
    param([string[]] $ComposeArgs)
    $files = @()
    foreach ($f in (Get-ComposeFiles $script:mode)) { $files += @('-f', $f) }
    $allArgs = @('compose', '-p', $project) + $files + @('--env-file', $script:envFile) + $ComposeArgs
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

# ---- Files created on first use ---------------------------------------------------------------------------------

function Write-SecretFile([string] $path, [string] $value) {
    # No newline, no BOM: the file's content is the value (Postgres *_FILE and Spring's config tree read it as is).
    [System.IO.File]::WriteAllText($path, $value, (New-Object System.Text.UTF8Encoding($false)))
}

# A random password: 18 random bytes, base64 without + / = (24 characters), with a letter and a digit around it
# so it always meets the sign-up rules (the bootstrap admin uses one).
function New-RandomPassword {
    $bytes = New-Object byte[] 18
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $text = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', 'x').Replace('/', 'y')
    return "L$text" + '7'
}

function Assert-EnvFile {
    if (Test-Path -LiteralPath $script:envFile) { return }
    if ($script:envName -eq 'dev') {
        Copy-Item -LiteralPath $envExample -Destination $script:envFile
        Write-Warning ".env.dev did not exist, so it was created from .env.example. Change every 'change-me' password in it, then run '.\scripts\lms.ps1 reset' and 'up' again (the database keeps the passwords it was created with)."
        return
    }
    # stage / prod-like: no passwords in the env file. The keys stay because compose.yml requires them; the
    # environment's override file removes them from every container and mounts secrets\<env>\ instead.
    $springProfile = if ($script:envName -eq 'prod-like') { 'prod' } else { 'stage' }
    $lines = @(
        "# .env.$($script:envName): created by .\scripts\lms.ps1 from .env.example (git-ignored). ASSUMPTIONS D-22."
        "# NO passwords here: they are docker secrets in secrets\$($script:envName)\. The *_PASSWORD keys below only say"
        '# "docker-secret" because compose.yml requires them; the override file removes them from every container.'
    )
    foreach ($line in (Get-Content -LiteralPath $envExample)) {
        if ($line -match '^SPRING_PROFILES_ACTIVE=') { $lines += "SPRING_PROFILES_ACTIVE=$springProfile"; continue }
        if ($line -match '^([A-Z_]+)=change-me$') { $lines += "$($Matches[1])=docker-secret"; continue }
        $lines += $line
    }
    if ($script:envName -eq 'prod-like') {
        $lines += ''
        $lines += '# Strict CORS (prod): the only origin the gateway allows, the web app on the TLS edge. No default in prod.'
        $lines += 'CORS_ALLOWED_ORIGINS=https://localhost:5443'
    }
    [System.IO.File]::WriteAllLines($script:envFile, [string[]] $lines, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "Created .env.$($script:envName) (no passwords in it; git-ignored)."
}

# Runs one shell command in a throwaway alpine/openssl container with secrets\ mounted at /out.
function Invoke-OpenSsl([string] $shellCommand, [string] $what) {
    New-Item -ItemType Directory -Force -Path $secretsDir | Out-Null
    $ErrorActionPreference = 'Continue'
    $output = & docker run --rm -v "${secretsDir}:/out" --entrypoint sh alpine/openssl -c $shellCommand 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "Could not create $what with the alpine/openssl container (exit code $LASTEXITCODE): $($output -join ' ')"
    }
}

function Assert-JwtKey {
    # identity-service signs tokens with this key (compose mounts it as the secret jwt_private.pem). Dev only;
    # stage and prod-like have their own in secrets\<env>\ (Assert-EnvSecrets).
    if (Test-Path -LiteralPath $jwtKeyFile -PathType Container) {
        throw "$jwtKeyFile is a folder (docker creates one when the file is missing). Delete it and run up again."
    }
    if (Test-Path -LiteralPath $jwtKeyFile -PathType Leaf) { return }
    Write-Host "Creating the dev JWT signing key secrets\jwt_private.pem (RSA 2048, git-ignored)."
    # chmod 0644: on Linux hosts the bind-mounted file keeps its mode, and the container runs as uid 10001.
    Invoke-OpenSsl 'openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out /out/jwt_private.pem && chmod 0644 /out/jwt_private.pem' $jwtKeyFile
}

function Assert-TlsCertificate {
    $crt = [System.IO.Path]::Combine($tlsDir, 'tls.crt')
    $key = [System.IO.Path]::Combine($tlsDir, 'tls.key')
    if ((Test-Path -LiteralPath $crt -PathType Leaf) -and (Test-Path -LiteralPath $key -PathType Leaf)) { return }
    Write-Host 'Creating a self-signed TLS certificate for localhost in secrets\tls\ (RSA 2048, 825 days, git-ignored).'
    New-Item -ItemType Directory -Force -Path $tlsDir | Out-Null
    Invoke-OpenSsl ('openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 825 -subj /CN=localhost ' +
        '-addext subjectAltName=DNS:localhost,IP:127.0.0.1 -keyout /out/tls/tls.key -out /out/tls/tls.crt ' +
        '&& chmod 0644 /out/tls/tls.key /out/tls/tls.crt') 'the TLS certificate'
}

# stage / prod-like: random passwords and a JWT key in secrets\<env>\, made once.
function Assert-EnvSecrets {
    $dir = [System.IO.Path]::Combine($secretsDir, $script:envName)
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $names = @('postgres_admin_password', 'identity_db_password', 'course_db_password', 'content_db_password',
        'enrolment_db_password', 'review_db_password', 'notification_db_password')
    $created = @()
    foreach ($n in $names) {
        $path = [System.IO.Path]::Combine($dir, $n)
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
            Write-SecretFile $path (New-RandomPassword)
            $created += $n
        }
    }
    if ($created.Count -gt 0) {
        Write-Host "Created random passwords in secrets\$($script:envName)\: $($created -join ', ')."
    }
    $key = [System.IO.Path]::Combine($dir, 'jwt_private.pem')
    if (-not (Test-Path -LiteralPath $key -PathType Leaf)) {
        Write-Host "Creating the $($script:envName) JWT signing key secrets\$($script:envName)\jwt_private.pem."
        Invoke-OpenSsl ("openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out /out/$($script:envName)/jwt_private.pem " +
            "&& chmod 0644 /out/$($script:envName)/jwt_private.pem") $key
    }
    if ($script:envName -eq 'prod-like') {
        $emailFile = [System.IO.Path]::Combine($dir, 'bootstrap_admin_email')
        $passwordFile = [System.IO.Path]::Combine($dir, 'bootstrap_admin_password')
        if (-not (Test-Path -LiteralPath $emailFile -PathType Leaf) -or -not (Test-Path -LiteralPath $passwordFile -PathType Leaf)) {
            $email = 'admin@lms.local'
            $password = New-RandomPassword
            Write-SecretFile $emailFile $email
            Write-SecretFile $passwordFile $password
            Write-Host ''
            Write-Host 'prod-like bootstrap admin (shown ONCE; identity-service creates it when no admin exists):' -ForegroundColor Yellow
            Write-Host "  email:    $email" -ForegroundColor Yellow
            Write-Host "  password: $password" -ForegroundColor Yellow
            Write-Host "  Stored in secrets\prod-like\bootstrap_admin_email and bootstrap_admin_password (git-ignored)." -ForegroundColor Yellow
            Write-Host ''
        }
    }
}

function Assert-Name([string] $what, [string] $example) {
    if ([string]::IsNullOrWhiteSpace($Name)) {
        throw "Give a name: .\scripts\lms.ps1 $what <name>   (e.g. $example)"
    }
}

function Assert-BackupEnv {
    if ($script:envName -eq 'dev') {
        throw 'backup and restore are for stage and prod-like (their Postgres password is a docker secret). In dev, "reset" starts over from the seed.'
    }
}

# ---- Which environment ------------------------------------------------------------------------------------------

$requestedMode = $EnvName
if ($EnvName -eq 'dev' -and $Ha) { $requestedMode = 'dev-ha' }
if ($Ha -and $EnvName -eq 'stage') { throw 'stage has no HA mode. Use -Env prod-like for the HA replicas behind the TLS edge.' }
$runningMode = $null
if ($Command -ne '') { $runningMode = Get-RunningMode }

if ($Command -eq 'up' -or $null -eq $runningMode) {
    $script:mode = $requestedMode
} else {
    # Every other command acts on what is running. An explicit -Env (or -Ha) that disagrees is a mistake.
    $explicit = $PSBoundParameters.ContainsKey('EnvName') -or $Ha
    if ($explicit -and (Get-EnvOfMode $runningMode) -ne (Get-EnvOfMode $requestedMode)) {
        throw "$(Get-ModeLabel $runningMode) is running, not $(Get-ModeLabel $requestedMode). Leave out -Env, or 'down' first."
    }
    $script:mode = $runningMode
}
$script:envName = Get-EnvOfMode $script:mode
$script:envFile = [System.IO.Path]::Combine($repoRoot, ".env.$($script:envName)")
if ($script:mode -ne 'dev' -and $Command -ne '') {
    Write-Host "Environment: $(Get-ModeLabel $script:mode) ($((Get-ComposeFiles $script:mode | ForEach-Object { Split-Path -Leaf $_ }) -join ' + '))."
}

switch ($Command) {
    'up' {
        Assert-Docker
        if ($null -ne $runningMode -and $runningMode -ne $script:mode) {
            throw "$(Get-ModeLabel $runningMode) is running (the environments share the host ports). Run '.\scripts\lms.ps1 down' first, then 'up' again."
        }
        Assert-EnvFile
        if ($script:envName -eq 'dev') {
            Assert-JwtKey
        } else {
            Assert-EnvSecrets
            Assert-TlsCertificate
        }
        $timer = [System.Diagnostics.Stopwatch]::StartNew()
        # Build first, then start: "up --wait" times out if it has to wait for a long first build.
        Invoke-Compose @('build')
        $built = $timer.Elapsed
        Invoke-Compose @('up', '-d', '--wait', '--wait-timeout', '420')
        $timer.Stop()
        Write-Host ("Build {0:mm\:ss}, start {1:mm\:ss}, total {2:mm\:ss}." -f $built, ($timer.Elapsed - $built), $timer.Elapsed)
        switch ($script:mode) {
            'dev'       { Write-Host 'Stack is up. Web app: http://localhost:5173   Gateway: http://localhost:8080   Smoke test: .\tests\api\smoke.ps1' }
            'dev-ha'    { Write-Host 'HA stack is up. Edge (to the two gateways): http://localhost:8080   Web app: http://localhost:5173   Drill: .\tests\api\ha-drill.ps1' }
            default     {
                Write-Host "$($script:mode) is up. Web app: https://localhost:5443   API: https://localhost:8443   (self-signed certificate: docs\ENVIRONMENTS.md)"
                Write-Host 'Smoke test: .\tests\api\smoke.ps1 -BaseUrl https://localhost:8443 -SkipCertificateCheck'
            }
        }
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
        Assert-Name 'rebuild' 'course-service'
        Assert-Docker
        Assert-EnvFile
        if ($script:envName -eq 'dev') { Assert-JwtKey } else { Assert-EnvSecrets; Assert-TlsCertificate }
        Invoke-Compose @('build', $Name)
        Invoke-Compose @('up', '-d', '--no-deps', '--wait', '--wait-timeout', '300', $Name)
    }
    'restart' {
        Assert-Name 'restart' 'config-server'
        Assert-EnvFile
        Invoke-Compose @('restart', $Name)
    }
    'reset' {
        Assert-EnvFile
        Write-Warning "This stops the stack and DELETES the $($script:envName) database and Kafka volumes. All of that environment's data is lost."
        if (-not $Yes) { $answer = Read-Host 'Type RESET to confirm' } else { $answer = 'RESET' }
        if ($answer -cne 'RESET') {
            Write-Host 'Cancelled. Nothing was deleted.'
            return
        }
        Invoke-Compose @('down', '-v')
        Write-Host 'Stack stopped and volumes deleted. The next "up" starts with empty databases.'
    }
    'backup' {
        Assert-BackupEnv
        Assert-Docker
        Assert-EnvFile
        if ($Name -eq 'list') {
            Invoke-Compose @('run', '--rm', '--no-deps', 'backup', 'list')
        } else {
            $timer = [System.Diagnostics.Stopwatch]::StartNew()
            Invoke-Compose @('run', '--rm', '--no-deps', 'backup', 'backup')
            Write-Host ("Backup took {0:N1} s." -f $timer.Elapsed.TotalSeconds)
        }
    }
    'restore' {
        Assert-BackupEnv
        Assert-Name 'restore' '20261218T221500Z (see: .\scripts\lms.ps1 backup list)'
        Assert-Docker
        Assert-EnvFile
        Write-Warning "This replaces the six $($script:envName) databases with backup $Name. Changes made since then are lost."
        if (-not $Yes) { $answer = Read-Host 'Type RESTORE to confirm' } else { $answer = 'RESTORE' }
        if ($answer -cne 'RESTORE') {
            Write-Host 'Cancelled. Nothing was changed.'
            return
        }
        $timer = [System.Diagnostics.Stopwatch]::StartNew()
        # The services hold connections and caches: stop them, restore, start them again.
        Invoke-Compose (@('stop') + $appServices)
        Invoke-Compose @('run', '--rm', '--no-deps', 'backup', 'restore', $Name)
        Invoke-Compose @('up', '-d', '--wait', '--wait-timeout', '420')
        Write-Host ("Restored {0} and the stack is healthy again ({1:N1} s)." -f $Name, $timer.Elapsed.TotalSeconds)
    }
    default {
        Write-Host 'Usage: .\scripts\lms.ps1 up [-Env dev|stage|prod-like] [-Ha] | down | ps | logs [name] | rebuild <name> | restart <name> | reset | backup [list] | restore <timestamp>'
        Write-Host 'Details: Get-Help .\scripts\lms.ps1 -Detailed'
        if ($Command -ne '') { exit 1 }
    }
}
