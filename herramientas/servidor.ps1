# Servidor de respaldo para Windows sin Python. INICIAR-STARK.bat lo usa solo si no
# encuentra Python. Sirve la carpeta del repo en http://localhost:PUERTO/ (solo en esta
# computadora) con los tipos de archivo que necesita el navegador.
#
# Uso manual: powershell -ExecutionPolicy Bypass -File herramientas\servidor.ps1 -Puerto 8000

param([int]$Puerto = 8000)

$raiz = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path.TrimEnd('\') + '\'
$tipos = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "text/javascript; charset=utf-8"
  ".mjs"  = "text/javascript; charset=utf-8"
  ".json" = "application/json"
  ".wasm" = "application/wasm"
  ".task" = "application/octet-stream"
  ".png"  = "image/png"
  ".svg"  = "image/svg+xml"
  ".md"   = "text/plain; charset=utf-8"
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Puerto/")
try {
  $listener.Start()
} catch {
  Write-Host "No pude abrir el puerto $Puerto. Quizas ya hay otro servidor corriendo."
  Write-Host $_.Exception.Message
  exit 1
}
Write-Host "STARK listo en http://localhost:$Puerto/aplicacion/operador.html"
Write-Host "Para apagarlo, cierra esta ventana."

$rutasAnteriores = @{
  "/" = "/aplicacion/operador.html"
  "/operador.html" = "/aplicacion/operador.html"
  "/index.html" = "/aplicacion/index.html"
  "/preview" = "/interfaz/"
  "/preview/" = "/interfaz/"
  "/preview/index.html" = "/interfaz/"
  "/interfaz" = "/interfaz/"
  "/aplicacion" = "/aplicacion/"
}

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $res = $ctx.Response
  try {
    $url = $ctx.Request.Url
    $ruta = [Uri]::UnescapeDataString($url.AbsolutePath)
    if ($rutasAnteriores.ContainsKey($ruta)) {
      $res.Redirect($rutasAnteriores[$ruta] + $url.Query)
      continue
    }
    if ($ruta -in "/interfaz/", "/aplicacion/") { $ruta += "index.html" }
    $ruta = $ruta.TrimStart('/')
    $archivo = [IO.Path]::GetFullPath((Join-Path $raiz $ruta))
    # Solo archivos dentro de la carpeta del repo.
    if (-not $archivo.StartsWith($raiz, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $archivo -PathType Leaf)) {
      $res.StatusCode = 404
    } else {
      $ext = [IO.Path]::GetExtension($archivo).ToLower()
      $res.ContentType = if ($tipos.ContainsKey($ext)) { $tipos[$ext] } else { "application/octet-stream" }
      $res.Headers.Add("Cache-Control", "no-store")
      $fs = [IO.File]::OpenRead($archivo)
      try {
        $res.ContentLength64 = $fs.Length
        if ($ctx.Request.HttpMethod -ne "HEAD") { $fs.CopyTo($res.OutputStream) }
      } finally {
        $fs.Close()
      }
    }
  } catch {
    try { $res.StatusCode = 500 } catch {}
  } finally {
    try { $res.Close() } catch {}
  }
}
