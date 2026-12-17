# QdotPDF local server for Windows. Needs no installs: it uses the PowerShell built into Windows.
# Start it with Start-QdotPDF.cmd. It only answers requests from this computer.
# It uses the web server built into Windows (HttpListener), which takes many requests at once,
# so a page with many scripts, fonts and images never waits on an idle browser connection.
param([int]$Port = 8080)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

# A short log next to this file helps find problems: serve-log.txt
$logPath = Join-Path $root 'serve-log.txt'
$logWriter = $null
try {
  $logWriter = New-Object System.IO.StreamWriter($logPath, $false)
  $logWriter.AutoFlush = $true
} catch { $logWriter = $null }
function Write-Log([string]$text) {
  if ($logWriter -ne $null) { try { $logWriter.WriteLine((Get-Date).ToString('HH:mm:ss.fff') + '  ' + $text) } catch {} }
}
Write-Log ('QdotPDF server starting. PowerShell ' + $PSVersionTable.PSVersion + ', folder ' + $root)

$types = @{
  '.html' = 'text/html; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
  '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'; '.xml' = 'application/xml; charset=utf-8'
  '.txt' = 'text/plain; charset=utf-8'; '.md' = 'text/plain; charset=utf-8'
  '.svg' = 'image/svg+xml'; '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.jpeg' = 'image/jpeg'; '.webm' = 'video/webm'
  '.webp' = 'image/webp'; '.gif' = 'image/gif'; '.ico' = 'image/x-icon'
  '.wasm' = 'application/wasm'; '.gz' = 'application/gzip'; '.bcmap' = 'application/octet-stream'
  '.woff' = 'font/woff'; '.woff2' = 'font/woff2'; '.ttf' = 'font/ttf'; '.otf' = 'font/otf'
  '.pfb' = 'application/octet-stream'
}

# Use the first free port from 8080 upwards. Try localhost and 127.0.0.1 together;
# if Windows allows only localhost for a normal user, use localhost alone.
$listener = $null
for ($p = $Port; $p -lt $Port + 20 -and $listener -eq $null; $p++) {
  foreach ($hosts in @(@('localhost', '127.0.0.1'), @('localhost'))) {
    $candidate = New-Object System.Net.HttpListener
    foreach ($name in $hosts) { $candidate.Prefixes.Add('http://' + $name + ':' + $p + '/') }
    try {
      $candidate.Start()
      $listener = $candidate
      $Port = $p
      Write-Log ('Listening on port ' + $p + ' for ' + ($hosts -join ' and '))
      break
    } catch {
      Write-Log ('Port ' + $p + ' (' + ($hosts -join ' and ') + ') not available: ' + $_.Exception.Message)
      try { $candidate.Close() } catch {}
    }
  }
}

if ($listener -eq $null) {
  Write-Log 'The built-in Windows web server could not start. Using the backup server.'
  if ($logWriter -ne $null) { $logWriter.Close() }
  & (Join-Path $root 'serve-tcp.ps1') -Port $Port
  exit $LASTEXITCODE
}

$address = 'http://localhost:' + $Port + '/'
Write-Host ''
Write-Host ('  QdotPDF is running at ' + $address)
Write-Host '  Your browser should open by itself. If not, open that address in Chrome or Edge.'
Write-Host '  Keep this window open while you use QdotPDF. Close it to stop.'
Write-Host ''
try { Start-Process $address } catch { Write-Host '  Open the address above in your browser.' }

$served = 0
while ($listener.IsListening) {
  try { $context = $listener.GetContext() } catch { Write-Log ('Stopped: ' + $_.Exception.Message); break }
  $request = $context.Request
  $response = $context.Response
  $local = ''
  try {
    $response.AddHeader('X-Content-Type-Options', 'nosniff')
    $response.AddHeader('Cache-Control', 'no-cache')
    $method = $request.HttpMethod
    if ($method -ne 'GET' -and $method -ne 'HEAD') {
      $response.StatusCode = 405
      $body = [System.Text.Encoding]::ASCII.GetBytes('Method not allowed')
    } else {
      $path = [System.Uri]::UnescapeDataString($request.Url.AbsolutePath)
      if ($path -eq '/') { $local = 'index.html' } else { $local = $path.Substring(1) }
      # Same rule as serve.mjs: plain names only, nothing hidden, no going up a folder.
      $safe = $local -match '^(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_.-]+$'
      foreach ($segment in $local.Split('/')) { if ($segment.StartsWith('.')) { $safe = $false } }
      $file = Join-Path $root ($local.Replace('/', '\'))
      if (-not $safe -or -not (Test-Path -LiteralPath $file -PathType Leaf)) {
        $response.StatusCode = 404
        # Stage 1.35: show the branded "page not found" page, like the live site.
        $notFoundPage = Join-Path $root '404.html'
        if (Test-Path -LiteralPath $notFoundPage -PathType Leaf) {
          $response.ContentType = 'text/html; charset=utf-8'
          $body = [System.IO.File]::ReadAllBytes($notFoundPage)
        } else {
          $response.ContentType = 'text/plain'
          $body = [System.Text.Encoding]::ASCII.GetBytes('Not found')
        }
        Write-Log ('404 ' + $local)
      } else {
        $extension = [System.IO.Path]::GetExtension($file).ToLowerInvariant()
        $type = $types[$extension]
        if ($type -eq $null) { $type = 'application/octet-stream' }
        $response.ContentType = $type
        $body = [System.IO.File]::ReadAllBytes($file)
      }
    }
    $response.ContentLength64 = $body.Length
    if ($method -ne 'HEAD' -and $body.Length -gt 0) { $response.OutputStream.Write($body, 0, $body.Length) }
    $served++
    if ($served -le 3 -or $served % 100 -eq 0) { Write-Log ('Served ' + $served + ' files so far (last: ' + $local + ')') }
  } catch {
    # The browser closed the page or the connection. Carry on with the next request.
    Write-Log ('Could not send ' + $local + ': ' + $_.Exception.Message)
  } finally {
    try { $response.Close() } catch {}
  }
}
