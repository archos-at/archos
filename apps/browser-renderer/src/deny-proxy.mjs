import { createServer } from "node:http";

export async function startDenyProxy() {
  const server = createServer((_req, res) => {
    res.writeHead(403, { "content-type": "text/plain", connection: "close" });
    res.end("Refused: the browser renderer has no network.\n");
  });
  const refuseSocket = (_req, socket) => {
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
  };
  server.on("connect", refuseSocket);
  server.on("upgrade", refuseSocket);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: server.address().port,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
