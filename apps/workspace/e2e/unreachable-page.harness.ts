import { createReadStream } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

const WORKER = new URL('../public/sw.js', import.meta.url)

export interface StoppableServer {
  port: () => number
  start: () => Promise<void>
  stop: () => Promise<void>
}

export function serverWithTheWorker(): StoppableServer {
  let server: Server | null = null
  let port = 0
  return {
    port: () => port,
    start: async () => {
      const started = createServer((request, response) => {
        if (request.url === '/sw.js') {
          response.setHeader('content-type', 'text/javascript')
          createReadStream(WORKER).pipe(response)
          return
        }
        response.setHeader('content-type', 'text/html')
        response.end(`<h1>Workspace ${request.url}</h1>`)
      })
      await new Promise<void>((resolve) => started.listen(port, '127.0.0.1', resolve))
      port = (started.address() as AddressInfo).port
      server = started
    },
    stop: async () => {
      server?.closeAllConnections()
      await new Promise((resolve) => (server ? server.close(resolve) : resolve(null)))
    },
  }
}
