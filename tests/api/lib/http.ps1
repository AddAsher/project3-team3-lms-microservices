# Shared by the API scripts in tests/api (dot-sourced): one HTTP code path for Windows PowerShell 5.1
# and PowerShell 7 (Windows and Linux, as in CI).
#
# Why not Invoke-WebRequest: it throws on every 4xx/5xx, and the two versions throw different exceptions
# (WebException in 5.1, HttpResponseException in 7) with the body and headers in different places; 5.1
# sometimes loses the body entirely. HttpClient is the same .NET class in both and never throws on a status.

Add-Type -AssemblyName System.Net.Http

if ($null -eq (Get-Variable -Name LmsHttpClient -Scope Script -ErrorAction SilentlyContinue)) {
    $handler = New-Object System.Net.Http.HttpClientHandler
    $handler.AllowAutoRedirect = $true          # like Invoke-WebRequest (e.g. /swagger-ui.html -> the UI page)
    $handler.UseCookies = $false
    $script:LmsHttpClient = New-Object System.Net.Http.HttpClient($handler)
    $script:LmsHttpClient.Timeout = [TimeSpan]::FromSeconds(30)
}

<#
    Sends one request and returns [pscustomobject] @{ Status; Headers; Body }, for any status:
      Status   the HTTP status (int), or 0 when there was no answer (connection refused, timeout);
      Headers  a hashtable (keys case-insensitive) of response and content headers, values joined with ",";
      Body     the body as UTF-8 text, or the error message when Status is 0.
#>
function Send-LmsHttp {
    param(
        [string] $Method = 'GET',
        [Parameter(Mandatory = $true)] [string] $Url,
        [string] $Json = $null,
        [hashtable] $Headers = @{},
        [int] $TimeoutSec = 15
    )
    $request = New-Object System.Net.Http.HttpRequestMessage((New-Object System.Net.Http.HttpMethod($Method)), $Url)
    foreach ($key in $Headers.Keys) {
        [void] $request.Headers.TryAddWithoutValidation([string] $key, [string] $Headers[$key])
    }
    if ($null -ne $Json -and $Json -ne '') {
        $request.Content = New-Object System.Net.Http.StringContent($Json, [System.Text.Encoding]::UTF8, 'application/json')
    }
    $cts = New-Object System.Threading.CancellationTokenSource([TimeSpan]::FromSeconds($TimeoutSec))
    $response = $null
    try {
        $response = $script:LmsHttpClient.SendAsync($request, $cts.Token).GetAwaiter().GetResult()
        $bytes = $response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
        $result = @{}
        foreach ($h in $response.Headers) { $result[$h.Key] = (@($h.Value) -join ',') }
        foreach ($h in $response.Content.Headers) { $result[$h.Key] = (@($h.Value) -join ',') }
        return [pscustomobject]@{
            Status  = [int] $response.StatusCode
            Headers = $result
            Body    = [System.Text.Encoding]::UTF8.GetString($bytes)
        }
    } catch {
        $e = $_.Exception
        while ($null -ne $e.InnerException) { $e = $e.InnerException }
        return [pscustomobject]@{ Status = 0; Headers = @{}; Body = $e.Message }
    } finally {
        if ($null -ne $response) { $response.Dispose() }
        $request.Dispose()
        $cts.Dispose()
    }
}
