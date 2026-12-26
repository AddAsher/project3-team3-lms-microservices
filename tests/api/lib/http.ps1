# Shared by the API scripts in tests/api (dot-sourced): one HTTP code path for Windows PowerShell 5.1
# and PowerShell 7 (Windows and Linux, as in CI).
#
# Why not Invoke-WebRequest: it throws on every 4xx/5xx, and the two versions throw different exceptions
# (WebException in 5.1, HttpResponseException in 7) with the body and headers in different places; 5.1
# sometimes loses the body entirely. HttpClient is the same .NET class in both and never throws on a status.

Add-Type -AssemblyName System.Net.Http

# -SkipCertificateCheck (stage and prod-like, ASSUMPTIONS D-22): a script sets $LmsSkipCertificateCheck before it
# dot-sources this file, and then every client made here accepts any server certificate (the edge's self-signed
# one). Only when asked: by default certificates are checked as usual.
#   PowerShell 7 (.NET): HttpClientHandler.DangerousAcceptAnyServerCertificateValidator.
#   Windows PowerShell 5.1 (.NET Framework 4.8): a small compiled callback. A PowerShell script block can't be
#   the callback: HttpClient calls it on a thread-pool thread, which has no PowerShell runspace.
$script:LmsSkipCertificateCheck = [bool] (Get-Variable -Name LmsSkipCertificateCheck -ValueOnly -ErrorAction SilentlyContinue)
if ($PSVersionTable.PSEdition -ne 'Core') {
    # .NET Framework uses a process-wide protocol list: make sure TLS 1.2 is in it (the edge allows 1.2 and 1.3).
    [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor [System.Net.SecurityProtocolType]::Tls12
    if ($script:LmsSkipCertificateCheck -and -not ('LmsAcceptAnyCertificate' -as [type])) {
        Add-Type -ReferencedAssemblies System.Net.Http -TypeDefinition @'
using System.Net.Http;
using System.Net.Security;
using System.Security.Cryptography.X509Certificates;

public static class LmsAcceptAnyCertificate {
    public static void Apply(HttpClientHandler handler) {
        handler.ServerCertificateCustomValidationCallback = Accept;
    }

    private static bool Accept(HttpRequestMessage request, X509Certificate2 certificate, X509Chain chain,
            SslPolicyErrors errors) {
        return true;
    }
}
'@
    }
}

# A handler for every HttpClient of the API scripts: redirects followed (like Invoke-WebRequest, e.g.
# /swagger-ui.html -> the UI page), no cookies, and the certificate check skipped only with -SkipCertificateCheck.
function New-LmsHttpHandler {
    $handler = New-Object System.Net.Http.HttpClientHandler
    $handler.AllowAutoRedirect = $true
    $handler.UseCookies = $false
    if ($script:LmsSkipCertificateCheck) {
        if ($PSVersionTable.PSEdition -eq 'Core') {
            $handler.ServerCertificateCustomValidationCallback = [System.Net.Http.HttpClientHandler]::DangerousAcceptAnyServerCertificateValidator
        } else {
            [LmsAcceptAnyCertificate]::Apply($handler)
        }
    }
    return $handler
}

if ($null -eq (Get-Variable -Name LmsHttpClient -Scope Script -ErrorAction SilentlyContinue)) {
    $script:LmsHttpClient = New-Object System.Net.Http.HttpClient((New-LmsHttpHandler))
    $script:LmsHttpClient.Timeout = [TimeSpan]::FromSeconds(30)
}

<#
    Sends one request and returns [pscustomobject] @{ Status; Headers; Body }, for any status:
      Status   the HTTP status (int), or 0 when there was no answer (connection refused, timeout);
      Headers  a hashtable (keys case-insensitive) of response and content headers, values joined with ",";
      Body     the body as UTF-8 text, or the error message when Status is 0.
    -Content takes any HttpContent instead of -Json, e.g. MultipartFormDataContent for an upload.
#>
function Send-LmsHttp {
    param(
        [string] $Method = 'GET',
        [Parameter(Mandatory = $true)] [string] $Url,
        [string] $Json = $null,
        [object] $Content = $null,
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
    if ($null -ne $Content) { $request.Content = $Content }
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
