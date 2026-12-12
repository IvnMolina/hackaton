# Corre las pruebas automáticas de STARK con Edge (o Chrome) sin interfaz.
#
# Antes: deja corriendo "python servidor.py" en la carpeta del repo.
# Requiere Node 22 o más nuevo.
#
# Uso (desde la carpeta del repo):
#   powershell -ExecutionPolicy Bypass -File pruebas\correr.ps1
#   powershell -ExecutionPolicy Bypass -File pruebas\correr.ps1 -Prueba calibracion
#
#   powershell -ExecutionPolicy Bypass -File pruebas\correr.ps1 -Prueba angulo-al-soltar
#
# Pruebas: calibracion, mesa-simulada, angulo-al-soltar, camara-simulada, imagenes, modelos.
# Las capturas quedan en pruebas\capturas.

param([string]$Prueba = "todas")

$aqui = Split-Path -Parent $MyInvocation.MyCommand.Path
$perfil = Join-Path $aqui "perfil-navegador"
$capturas = Join-Path $aqui "capturas"
New-Item -ItemType Directory -Force $capturas | Out-Null
$base = if ($env:STARK_URL) { $env:STARK_URL.TrimEnd('/') } else { "http://localhost:8000" }
$puertoCDP = if ($env:CDP_PORT) { $env:CDP_PORT } else { "9333" }

$navegador = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $navegador) { Write-Error "No encuentro Edge ni Chrome."; exit 1 }
$nombre = Split-Path -Leaf $navegador

try { Invoke-WebRequest "$base/aplicacion/index.html" -UseBasicParsing -Method Head | Out-Null }
catch { Write-Error "El servidor no responde. Corre primero: python servidor.py"; exit 1 }

# Cierra solo los procesos del navegador que usan el perfil de estas pruebas.
function Stop-PruebaNavegador {
  $patron = "*" + [WildcardPattern]::Escape($perfil) + "*"
  Get-CimInstance Win32_Process -Filter "Name = '$nombre'" |
    Where-Object { $_.CommandLine -like $patron } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

$lista = if ($Prueba -eq "todas") { @("calibracion", "mesa-simulada", "angulo-al-soltar", "camara-simulada", "imagenes", "modelos") } else { @($Prueba) }
$fallas = 0
foreach ($p in $lista) {
  Write-Host "`n=== $p"
  Stop-PruebaNavegador
  Start-Process -FilePath $navegador -WindowStyle Hidden -ArgumentList "--headless=new", "--remote-debugging-port=$puertoCDP", "--user-data-dir=`"$perfil`"", "--hide-scrollbars", "about:blank" | Out-Null
  Start-Sleep -Seconds 3
  node (Join-Path $aqui "$p.mjs") $capturas
  if ($LASTEXITCODE -ne 0) { $fallas++ }
  Stop-PruebaNavegador
  Start-Sleep -Seconds 1
}

if ($fallas) { Write-Host "`nFallaron $fallas prueba(s)."; exit 1 }
Write-Host "`nTodas las pruebas pasaron."
