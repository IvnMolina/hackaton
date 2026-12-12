"""Servidor local de STARK.

Sirve la carpeta del repo con los tipos MIME correctos. El servidor normal de
Python (python -m http.server) en Windows a veces entrega los .js y .mjs como
texto plano, y entonces el navegador se niega a cargar los módulos.

Uso:
    python servidor.py          (puerto 8000)
    python servidor.py 8080     (otro puerto)

Después abre http://localhost:8000/aplicacion/operador.html en Chrome o Edge.
Usa siempre "localhost": la calibración y el permiso de la cámara se guardan
por dirección, y 127.0.0.1 cuenta como otra.
"""

import functools
import http.server
import os
import socket
import sys
import threading
from pathlib import Path
from urllib.parse import urlsplit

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

    def send_head(self):
        url = urlsplit(self.path)
        destination = {
            "/": "/aplicacion/operador.html",
            "/operador.html": "/aplicacion/operador.html",
            "/index.html": "/aplicacion/index.html",
            "/preview": "/interfaz/",
            "/preview/": "/interfaz/",
            "/preview/index.html": "/interfaz/",
        }.get(url.path)
        if destination:
            self.send_response(302)
            self.send_header("Location", destination + (f"?{url.query}" if url.query else ""))
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        return super().send_head()

    def end_headers(self):
        # Sin caché: así cada cambio en el código se ve al recargar.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class Server4(http.server.ThreadingHTTPServer):
    # En Windows, reusar la dirección deja que dos servidores ocupen el mismo puerto a la
    # vez; así se avisa claramente si el puerto ya está en uso.
    allow_reuse_address = os.name != "nt"


class Server6(Server4):
    address_family = socket.AF_INET6


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    handler = functools.partial(Handler, directory=str(ROOT))

    # Solo escucha en esta computadora, no en la red del lugar. Se abren las dos
    # direcciones locales porque el navegador puede traducir "localhost" a cualquiera:
    # 127.0.0.1 (IPv4) o ::1 (IPv6).
    servers = []
    for server_class, host in ((Server4, "127.0.0.1"), (Server6, "::1")):
        try:
            servers.append(server_class((host, port), handler))
        except OSError as error:
            print(f"Aviso: no pude escuchar en {host} puerto {port} ({error.strerror or error}).")
    if not servers:
        print(f"No pude abrir el puerto {port}. ¿Ya hay otro servidor corriendo? Prueba con: python servidor.py 8080")
        sys.exit(1)

    for server in servers[1:]:
        threading.Thread(target=server.serve_forever, daemon=True).start()
    print(f"STARK listo en http://localhost:{port}/aplicacion/operador.html  (Ctrl+C para cerrar)")
    try:
        servers[0].serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        for server in servers:
            server.server_close()


if __name__ == "__main__":
    main()
