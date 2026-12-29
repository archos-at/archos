/** Three releases for tests/e2e/installed.ts: one to install, one to change to, a broken one. Their key is thrown away. */
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { APP } from './bundle.mjs'
import { HERE } from './node-binaries.mjs'

const { values: options } = parseArgs({ options: { for: { type: 'string', multiple: true, default: [HERE] }, out: { type: 'string', default: join(APP, 'dist/test-releases') } } })
const out = resolve(options.out)
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const pinned = join(out, 'key.pub')
writeFileSync(pinned, publicKey.export({ type: 'spki', format: 'pem' }))

const node = (script, args, env = {}) => execFileSync(process.execPath, [join(APP, 'build', script), ...args], { stdio: 'inherit', env: { ...process.env, ...env } })
for (const [number, entry] of [[1], [2], [3, 'tests/e2e/broken-program.ts']]) {
  const folder = join(out, String(number))
  node('build.mjs', [...options.for.flatMap((target) => ['--for', target]), '--build', String(number), '--out', folder, '--release-key', `test=${pinned}`, ...(entry ? ['--entry', join(APP, entry)] : [])])
  node('release.mjs', ['--from', folder, '--address', `http://localhost:18999/${number}`, '--commit', '0'.repeat(40), '--key-id', 'test'], {
    FILE_SERVER_RELEASE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  })
}
