"""Servidor local de STARK.

Sirve la carpeta del repo con los tipos MIME correctos. El servidor normal de
Python (python -m http.server) en Windows a veces entrega los .js y .mjs como
texto plano, y entonces el navegador se niega a cargar los módulos.

Uso:
    python servidor.py          (puerto 8000)
    python servidor.py 8080     (otro puerto)

Después abre http://localhost:8000/operador.html en Chrome o Edge.
Usa siempre "localhost": la calibración y el permiso de la cámara se guardan
por dirección, y 127.0.0.1 cuenta como otra.
"""

import functools
import http.server
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".json": "application/json",
        ".wasm": "application/wasm",
        ".task": "application/octet-stream",
        ".svg": "image/svg+xml",
    }

    def end_headers(self):
        # Sin caché: así cada cambio en el código se ve al recargar.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    handler = functools.partial(Handler, directory=str(ROOT))
    # Solo escucha en esta computadora, no en la red del lugar.
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as httpd:
        print(f"STARK listo en http://localhost:{port}/operador.html  (Ctrl+C para cerrar)")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
