import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from cad_simulator.archicad import Archicad, ArchicadQuit
from cad_simulator.commands import answer
from cad_simulator.switches import turn

FIRST_PORT, LAST_PORT = 19723, 19743
SWITCH_PATH = "/simulator/"


class ArchicadServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 64

    def __init__(self, archicad: Archicad, port: int) -> None:
        super().__init__(("127.0.0.1", port), _Handler)
        self.archicad = archicad

    @property
    def port(self) -> int:
        return self.server_address[1]

    def stop(self) -> None:
        self.shutdown()
        self.server_close()


class _Handler(BaseHTTPRequestHandler):
    server: ArchicadServer

    def do_POST(self) -> None:
        body = self.rfile.read(int(self.headers["Content-Length"]))
        if self.path.startswith(SWITCH_PATH):
            self._turn(self.path.removeprefix(SWITCH_PATH), json.loads(body or b"[]"))
            return
        archicad = self.server.archicad
        try:
            reply = answer(archicad, json.loads(body)) if archicad.running else None
        except ArchicadQuit:
            reply = None
        if reply is None or not archicad.running:
            self._vanish()
            return
        self._send(200, reply)

    def _turn(self, name: str, arguments: list[str]) -> None:
        try:
            state = turn(self.server.archicad, name, arguments)
        except (ValueError, TypeError) as error:
            self._send(400, {"error": str(error)})
            return
        self._send(200, state)
        if not self.server.archicad.running:
            self._vanish()

    def _vanish(self) -> None:
        self.close_connection = True
        threading.Thread(target=self.server.stop, daemon=True).start()

    def _send(self, status: int, document: dict) -> None:
        body = json.dumps(document, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self._headers_buffer.append(b"\r\n" + body)
        self.flush_headers()

    def log_message(self, format: str, *arguments: object) -> None:
        return


def start_server(archicad: Archicad, port: int | None = None) -> ArchicadServer:
    server = ArchicadServer(archicad, port) if port else _on_first_free_port(archicad)
    threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True).start()
    return server


def _on_first_free_port(archicad: Archicad) -> ArchicadServer:
    for port in range(FIRST_PORT, LAST_PORT):
        try:
            return ArchicadServer(archicad, port)
        except OSError:
            continue
    raise OSError(f"No port from {FIRST_PORT} to {LAST_PORT - 1} is free.")
