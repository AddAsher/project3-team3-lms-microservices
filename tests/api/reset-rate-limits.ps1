<#
.SYNOPSIS
    DEV ONLY: empties the gateway's rate-limit buckets in the dev stack's Redis.

.DESCRIPTION
    The API scripts sign in many times, and the gateway allows 20 sign-in requests per minute per IP
    (D-17). So that smoke.ps1, identity-flow.ps1 and gateway-security.ps1 can run back to back in any
    order, each one calls this first.

    Deletes only the rate limiter's keys (request_rate_limiter.*). Never the token revocation markers
    (lms:tokens-valid-after:*): those must stay, or a revoked token would work again.

    Needs Docker and the dev stack's Redis container (lms-redis-1). If it isn't there, prints a warning
    and does nothing, so the scripts still run against other environments (where they may hit the limits).

.EXAMPLE
    .\tests\api\reset-rate-limits.ps1
#>
param(
    [string] $Container = 'lms-redis-1'
)

Set-StrictMode -Version Latest
# Continue, not Stop: in Windows PowerShell 5.1 a native command writing to stderr would otherwise throw.
$ErrorActionPreference = 'Continue'

# One Lua call: find and delete the rate limiter's keys, return how many. KEYS is fine for a dev Redis.
$script = "local n = 0 for _, k in ipairs(redis.call('KEYS', ARGV[1])) do redis.call('DEL', k) n = n + 1 end return n"
$output = & docker exec $Container redis-cli EVAL $script 0 'request_rate_limiter.*' 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host ("WARN  rate limits not reset (dev stack Redis '{0}' not reachable): {1}" -f $Container, ($output -join ' ')) -ForegroundColor Yellow
    return
}
Write-Host ("Rate-limit buckets reset ({0} key(s) removed; revocation markers kept)." -f (($output -join '').Trim()))
