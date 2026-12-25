/**
 * @vitest-environment node
 */
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:https'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

type Stub = (filter: { filter: RegExp; namespace?: string }, answer: () => Record<string, string>) => void

declare const Bun: {
  build(options: Record<string, unknown>): Promise<{ success: boolean; outputs: readonly { path: string }[] }>
}

const UI_ROOT = path.resolve(__dirname, '../..')
const CALLS = `
const [bundle, base] = process.argv.slice(1)
const { openOutbound } = await import(bundle)
const outbound = openOutbound({ maxAnswerBytes: 100 })
const read = async (where) => (await outbound.fetch(base + where)).text().then((text) => text, (error) => 'refused: ' + error.cause?.code)
console.log(JSON.stringify([await read('/'), await read('/moved'), await read('/long')]))
await outbound.close()
`

let server: Server
let built: string

const run = promisify(execFile)

beforeAll(async () => {
  const cache = path.join(UI_ROOT, 'node_modules/.cache')
  await mkdir(cache, { recursive: true })
  built = await mkdtemp(path.join(cache, 'outbound-'))
  const { stdout: pem } = await run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', '-', '-out', '-'])
  server = createServer({ key: pem, cert: pem }, (request, response) => {
    if (request.url === '/moved') return void response.writeHead(302, { location: '/' }).end()
    response.end(request.url === '/long' ? 'x'.repeat(5000) : 'answered')
  })
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening))
})

afterAll(async () => {
  server.close()
  await rm(built, { recursive: true, force: true })
})

describe('the outbound fetch under Node, which the app is served by', () => {
  it('reads an answer, follows a redirect and stops at the size limit', async () => {
    const { outputs } = await Bun.build({
      entrypoints: [path.join(UI_ROOT, 'bff/connectors/outbound.ts')],
      target: 'node',
      packages: 'external',
      outdir: built,
      naming: 'outbound.mjs',
      plugins: [
        {
          name: 'server-only',
          setup(build: { onResolve: Stub; onLoad: Stub }) {
            build.onResolve({ filter: /^server-only$/ }, () => ({ path: 'server-only', namespace: 'empty' }))
            build.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: '', loader: 'js' }))
          },
        },
      ],
    })
    const base = `https://localhost:${(server.address() as AddressInfo).port}`

    const { stdout } = await run('node', ['--input-type=module', '-e', CALLS, outputs[0].path, base], {
      cwd: UI_ROOT,
      env: { ...process.env, BYOK_ALLOW_PRIVATE_BASE_URLS: 'true', NODE_TLS_REJECT_UNAUTHORIZED: '0' },
    })

    expect(JSON.parse(stdout)).toEqual(['answered', 'answered', 'refused: UND_ERR_RES_EXCEEDED_MAX_SIZE'])
  })
})
