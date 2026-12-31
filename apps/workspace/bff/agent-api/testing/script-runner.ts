import type { AddressInfo } from 'node:net'
import { type WebSocket, WebSocketServer } from 'ws'

interface Run {
  source: string
  input?: unknown
  tools: string[]
}

type Reply = { id: number; ok: boolean; value?: unknown; error?: string }

/** The runner’s side of a script-run: runs the module and sends each call of `tools` over the socket, as the sandbox does. */
async function execute(socket: WebSocket, { source, input, tools }: Run): Promise<unknown> {
  const waiting = new Map<number, (reply: Reply) => void>()
  socket.on('message', (raw) => {
    const reply = JSON.parse(String(raw)) as Reply
    waiting.get(reply.id)?.(reply)
  })
  const call = (name: string) => (args: unknown) =>
    new Promise<unknown>((resolve, reject) => {
      const id = waiting.size
      waiting.set(id, ({ ok, value, error }) => (ok ? resolve(value) : reject(new Error(error))))
      socket.send(JSON.stringify({ type: 'tool_call', id, name, args }))
    })
  const named = Object.fromEntries(tools.map((name) => [name, call(name)]))
  const main = new Function('tools', source.replace('export default', 'return')) as (of: typeof named) => (given: unknown) => Promise<unknown>
  return main(named)(input)
}

export async function scriptRunner(): Promise<{ url: string; close: () => void }> {
  const server = new WebSocketServer({ port: 0, path: '/run' })
  server.on('connection', (socket) => {
    const end = (outcome: object) => socket.send(JSON.stringify({ type: 'result', status: 200, body: { ...outcome, stdout: '', stderr: '', files: [], durationMs: 1 } }))
    socket.once('message', (raw) => {
      void execute(socket, JSON.parse(String(raw)) as Run).then(
        (value) => end({ status: 'ok', value }),
        (error: unknown) => end({ status: 'error', error: { name: 'Error', message: String(error) } }),
      )
    })
  })
  await new Promise((listening) => server.once('listening', listening))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() }
}
