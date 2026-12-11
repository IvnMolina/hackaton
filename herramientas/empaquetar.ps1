# Genera dist\STARK.zip con lo que está guardado (commit) en la rama actual, para pasarlo
# al equipo por Drive, USB o WhatsApp. No incluye cambios sin guardar ni interfaz/.
#
# Uso (desde la carpeta del repo):
#   powershell -ExecutionPolicy Bypass -File herramientas\empaquetar.ps1

$raiz = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $raiz

$pendientes = git status --porcelain -- . ":(exclude)interfaz"
if ($pendientes) {
  Write-Host "Aviso: hay cambios sin commit que NO van a entrar al paquete:"
  $pendientes | ForEach-Object { Write-Host "  $_" }
}

New-Item -ItemType Directory -Force (Join-Path $raiz "dist") | Out-Null
$zip = Join-Path $raiz "dist\STARK.zip"
$rama = git branch --show-current
$commit = git rev-parse --short HEAD
git archive --format=zip --prefix=STARK/ -o $zip HEAD -- . ":(exclude)interfaz"
if ($LASTEXITCODE -ne 0) { Write-Error "No se pudo generar el paquete."; exit 1 }

$mb = [Math]::Round((Get-Item $zip).Length / 1MB, 1)
Write-Host "Listo: $zip ($mb MB, rama $rama, commit $commit)"
