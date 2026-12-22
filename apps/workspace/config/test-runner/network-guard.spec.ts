// @vitest-environment node
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, it } from 'vitest'
import { NETWORK_REFUSED_HEADER } from './network-guard'

it('refuses a request to another machine from a spec without a DOM', async () => {
  const answer = await fetch('https://example.com/')
  expect(answer.status).toBe(503)
  expect(answer.headers.get(NETWORK_REFUSED_HEADER)).toBe('refused')
})

it('lets a spec reach the server it started on this machine', async () => {
  const server = createServer((_request, response) => response.end('here'))
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening))
  try {
    const { port } = server.address() as AddressInfo
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe('here')
  } finally {
    server.close()
  }
})
