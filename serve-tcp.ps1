# QdotPDF backup local server (raw sockets). serve.ps1 uses it only when Windows refuses the built-in web server.
# It only answers requests from this computer (127.0.0.1).
param([int]$Port = 8080)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$types = @{
  '.html' = 'text/html; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
  '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'; '.xml' = 'application/xml; charset=utf-8'
  '.txt' = 'text/plain; charset=utf-8'; '.md' = 'text/plain; charset=utf-8'
  '.svg' = 'image/svg+xml'; '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.jpeg' = 'image/jpeg'; '.webm' = 'video/webm'
  '.webp' = 'image/webp'; '.gif' = 'image/gif'; '.ico' = 'image/x-icon'
  '.wasm' = 'application/wasm'; '.gz' = 'application/gzip'
  '.woff' = 'font/woff'; '.woff2' = 'font/woff2'; '.ttf' = 'font/ttf'; '.otf' = 'font/otf'
}

# Use the first free port from 8080 upwards.
$listener = $null
for ($p = $Port; $p -lt $Port + 20; $p++) {
  try {
    $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $p)
    $listener.Start()
    $Port = $p
    break
  } catch {
    $listener = $null
  }
}
if ($listener -eq $null) {
  Write-Host 'Could not find a free port between 8080 and 8099. Close other QdotPDF windows and try again.'
  exit 1
}

$address = 'http://127.0.0.1:' + $Port + '/'
Write-Host ''
Write-Host ('  QdotPDF is running at ' + $address)
Write-Host '  Your browser should open by itself. If not, open that address in Chrome or Edge.'
Write-Host '  Keep this window open while you use QdotPDF. Close it to stop.'
Write-Host ''
try { Start-Process $address } catch { Write-Host '  Open the address above in your browser.' }

$ascii = [System.Text.Encoding]::ASCII

function Send-Response($stream, [int]$code, [string]$status, [string]$type, [byte[]]$body, [bool]$headOnly) {
  $header = 'HTTP/1.1 ' + $code + ' ' + $status + "`r`n" +
    'Content-Type: ' + $type + "`r`n" +
    'Content-Length: ' + $body.Length + "`r`n" +
    "X-Content-Type-Options: nosniff`r`nCache-Control: no-cache`r`nConnection: close`r`n`r`n"
  $bytes = $ascii.GetBytes($header)
  $stream.Write($bytes, 0, $bytes.Length)
  if (-not $headOnly -and $body.Length -gt 0) { $stream.Write($body, 0, $body.Length) }
  $stream.Flush()
}

while ($true) {
  $client = $listener.AcceptTcpClient()
  try {
    # Browsers sometimes open a connection and send nothing; do not wait on it for long.
    $client.ReceiveTimeout = 1500
    $client.SendTimeout = 30000
    $stream = $client.GetStream()
    $reader = New-Object System.IO.StreamReader($stream, $ascii, $false, 8192, $true)
    $requestLine = $reader.ReadLine()
    while ($true) {
      $line = $reader.ReadLine()
      if ($line -eq $null -or $line -eq '') { break }
    }
    if ($requestLine -eq $null) { continue }
    $parts = $requestLine.Split(' ')
    $method = $parts[0]
    $notFound = $ascii.GetBytes('Not found')
    if ($parts.Length -lt 2 -or ($method -ne 'GET' -and $method -ne 'HEAD')) {
      Send-Response $stream 405 'Method Not Allowed' 'text/plain' $notFound $false
      continue
    }
    $path = [System.Uri]::UnescapeDataString($parts[1].Split('?')[0].Split('#')[0])
    if ($path -eq '/') { $local = 'index.html' } else { $local = $path.Substring(1) }
    # Same rule as serve.mjs: plain names only, nothing hidden, no going up a folder.
    $safe = $local -match '^(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_.-]+$'
    foreach ($segment in $local.Split('/')) { if ($segment.StartsWith('.')) { $safe = $false } }
    $file = Join-Path $root ($local.Replace('/', '\'))
    if (-not $safe -or -not (Test-Path -LiteralPath $file -PathType Leaf)) {
      Send-Response $stream 404 'Not Found' 'text/plain' $notFound ($method -eq 'HEAD')
      continue
    }
    $extension = [System.IO.Path]::GetExtension($file).ToLowerInvariant()
    $type = $types[$extension]
    if ($type -eq $null) { $type = 'application/octet-stream' }
    $body = [System.IO.File]::ReadAllBytes($file)
    Send-Response $stream 200 'OK' $type $body ($method -eq 'HEAD')
  } catch {
    # A browser closed the connection or sent nothing. Carry on with the next request.
  } finally {
    $client.Close()
  }
}
