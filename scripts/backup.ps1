<#
.SYNOPSIS
    Backs up the six databases of the running stage or prod-like stack (NFR-002, ASSUMPTIONS D-22).

.DESCRIPTION
    A thin wrapper over ".\scripts\lms.ps1 backup", so a scheduler (for example Windows Task Scheduler,
    nightly) has one script to call. The backup service pg_dumps each database into the named volume
    pgbackups, under <env>/<UTC timestamp>, and keeps the last 7 runs. Restore with
    ".\scripts\lms.ps1 restore <timestamp>". Works on Windows PowerShell 5.1 and PowerShell 7.

.PARAMETER Command
    backup (default) or list (shows the backups kept for the running environment).

.EXAMPLE
    .\scripts\backup.ps1
.EXAMPLE
    .\scripts\backup.ps1 list
#>
param(
    [ValidateSet('backup', 'list')]
    [string] $Command = 'backup'
)

$lms = Join-Path $PSScriptRoot 'lms.ps1'
if ($Command -eq 'list') {
    & $lms backup list
} else {
    & $lms backup
}
exit $LASTEXITCODE
