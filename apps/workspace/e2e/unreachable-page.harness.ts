import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

const WORKER = new URL('../public/sw.js', import.meta.url)

export interface StoppableServer {
  port: () => number
  timesAsked: (path: string) => number
  start: () => Promise<void>
  stop: () => Promise<void>
}

export function serverWithTheWorker(): StoppableServer {
  let server: Server | null = null
  let port = 0
  let release = 0
  const asked: string[] = []
  return {
    port: () => port,
    timesAsked: (path) => asked.filter((each) => each === path).length,
    start: async () => {
      release += 1
      const started = createServer((request, response) => {
        if (request.url === '/sw.js') {
          response.setHeader('content-type', 'text/javascript')
          response.end(`${readFileSync(WORKER, 'utf8')}\n// ${release}`)
          return
        }
        asked.push(request.url ?? '')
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
