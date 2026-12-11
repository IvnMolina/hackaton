#!/bin/sh
# Doble clic para arrancar STARK en Mac (en Linux: ./iniciar-stark.command).
# La primera vez en Mac: clic derecho > Abrir, porque el archivo no está firmado.
# Necesita Python 3.

cd "$(dirname "$0")" || exit 1
PUERTO="${1:-8000}"
URL="http://localhost:$PUERTO/aplicacion/operador.html"

if command -v python3 >/dev/null 2>&1; then
  PY=python3
elif command -v python >/dev/null 2>&1; then
  PY=python
else
  echo "No encuentro Python 3. Instálalo desde https://www.python.org/downloads/ y vuelve a abrir este archivo."
  echo "Presiona Enter para cerrar."
  read -r _
  exit 1
fi

echo "STARK: iniciando el servidor en $URL"
echo "Para apagarlo, cierra esta ventana o presiona Ctrl+C."

# Abre el navegador 2 segundos después (Chrome si está instalado).
(
  sleep 2
  if [ "$(uname)" = "Darwin" ]; then
    open -a "Google Chrome" "$URL" 2>/dev/null || open "$URL"
  else
    xdg-open "$URL" >/dev/null 2>&1
  fi
) &

"$PY" servidor.py "$PUERTO"
