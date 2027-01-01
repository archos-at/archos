import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import http from 'node:http'
import { type AddressInfo, connect as dial } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { FakeWorkspace } from '../../tests/fake-workspace.ts'
import { Network, trustSystemCertificates, workspaceOrigin } from './network.ts'

const folder = mkdtempSync(join(tmpdir(), 'file-server-net-'))
const ends: (() => unknown)[] = [() => rmSync(folder, { recursive: true, force: true })]
afterAll(async () => {
  for (const end of ends.reverse()) await end()
})

describe('the address of the workspace', () => {
  test.each([
    ['app.example.com', 'https://app.example.com'],
    [' https://app.example.com/app/projects?x=1 ', 'https://app.example.com'],
    ['http://localhost:3000/', 'http://localhost:3000'],
    ['http://127.0.0.1:3000', 'http://127.0.0.1:3000'],
  ])('%s', (written, origin) => {
    expect(workspaceOrigin(written)).toBe(origin)
  })

  test.each(['http://app.example.com', 'http://localhost.example.com', 'ftp://app.example.com', 'https://somebody:secret@app.example.com', 'https://', ''])('“%s” is refused', (written) => {
    expect(() => workspaceOrigin(written)).toThrow(expect.objectContaining({ kind: 'address' }))
  })
})

describe('an office that opens encrypted connections and allows only its proxy', () => {
  const certificate = join(folder, 'authority.pem')
  const key = join(folder, 'authority.key')
  let fake: FakeWorkspace
  let proxy: http.Server
  const tunnels: string[] = []

  beforeAll(async () => {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', key, '-out', certificate, '-days', '2', '-subj', '/CN=workspace.test', '-addext', 'subjectAltName=DNS:workspace.test,DNS:localhost'], { stdio: 'ignore' })
    fake = await new FakeWorkspace({ tls: { key: readFileSync(key, 'utf8'), cert: readFileSync(certificate, 'utf8') } }).start()
    ends.push(() => fake.stop())
    fake.intercept = (_, response) => {
      response.end('{}')
      return true
    }
    proxy = http.createServer().on('connect', (request, line, first) => {
      tunnels.push(request.url ?? '')
      if (request.headers['proxy-authorization'] === undefined && request.url?.startsWith('strict')) return line.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n')
      const onward = dial(Number(new URL(fake.url).port), '127.0.0.1', () => {
        line.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        onward.write(first)
        onward.pipe(line).pipe(onward)
      })
      onward.on('error', () => line.destroy())
      line.on('error', () => onward.destroy())
    })
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
    ends.push(() => proxy.close())
  })

  const ask = async (network: Network, url: string) => {
    try {
      const answer = await network.ask(url, { method: 'GET', silentMs: 5_000 })
      answer.body.resume()
      return answer.status
    } finally {
      network.close()
    }
  }

  test('a certificate nobody vouches for is refused and named as such', async () => {
    await expect(ask(new Network(null), fake.url)).rejects.toMatchObject({ kind: 'certificate' })
  })

  test('an authority the operating system knows is enough, through the proxy, by name', async () => {
    vi.stubEnv('SSL_CERT_FILE', certificate)
    trustSystemCertificates()
    const through = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`
    await expect(ask(new Network(through, {}), 'https://workspace.test/api')).resolves.toBe(200)
    expect(tunnels).toEqual(['workspace.test:443'])
  })

  test('a proxy that wants a sign-in is named as such', async () => {
    const through = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`
    await expect(ask(new Network(through, {}), 'https://strict.test/api')).rejects.toMatchObject({ kind: 'proxy' })
  })

  test('a workspace nobody answers for is unreachable', async () => {
    await expect(ask(new Network(null), 'http://localhost:1/')).rejects.toMatchObject({ kind: 'unreachable', details: { host: 'localhost:1' } })
  })
})
