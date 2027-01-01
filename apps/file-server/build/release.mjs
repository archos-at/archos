import { createHash, createPrivateKey, sign } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { APP } from './bundle.mjs'
import { namesPublisher } from './publisher.mjs'

const contract = JSON.parse(readFileSync(join(APP, '../../contracts/file-server-release.json'), 'utf8'))
const { values: options } = parseArgs({
  options: {
    from: { type: 'string', default: join(APP, 'dist') },
    /** Where everything of this release will lie, release.json among it. */
    address: { type: 'string' },
    commit: { type: 'string' },
    /** Where a NAS loads the container image of this version from, `ghcr.io/owner/file-server:1.2.3`. */
    image: { type: 'string' },
    'key-id': { type: 'string', default: contract.keyId },
  },
})

const address = options.address?.replace(/\/+$/, '')
if (!address || !/^https:\/\/|^http:\/\/(?:localhost|127\.0\.0\.1)[:/]/.test(address)) throw new Error('--address has to be an https address')
if (!/^[0-9a-f]{40}$/.test(options.commit ?? '')) throw new Error('--commit is the full hash of the commit')
const pem = process.env.FILE_SERVER_RELEASE_KEY
if (!pem) throw new Error('FILE_SERVER_RELEASE_KEY holds the private key (PEM). Without it there is no release.')

const out = resolve(options.from)
const built = JSON.parse(readFileSync(join(out, 'programs.json'), 'utf8'))
const { version } = built

const described = (file) => {
  const path = join(out, file)
  return { file, sha256: createHash('sha256').update(readFileSync(path)).digest('hex'), bytes: statSync(path).size }
}
/** Hashed again here: signing a program afterwards changes it. */
const programs = built.programs.map(({ kind, system, arch, file }) => ({ kind, system, arch, ...described(file), publisherKnown: namesPublisher({ kind, system }, readFileSync(join(out, file))) }))

const template = (name) => readFileSync(join(APP, 'build/installer', name), 'utf8')
function filled(text, values) {
  const written = text.replace(/@([A-Z0-9_]+)@/g, (_, name) => {
    if (!(name in values)) throw new Error(`Nothing to fill in for @${name}@`)
    return values[name]
  })
  if (/[^\x00-\x7f]/.test(written)) throw new Error('An installer script holds only ASCII: consoles read it in many encodings')
  return written
}

const scripts = []
function script(system, file, text) {
  writeFileSync(join(out, file), text)
  scripts.push({ kind: 'script', system, ...described(file) })
}
const windows = programs.find(({ system }) => system === 'windows')
if (windows) script('windows', `install-${version}.ps1`, filled(template('install.ps1'), { VERSION: version, ADDRESS: address, WINDOWS_FILE: windows.file, WINDOWS_SHA256: windows.sha256 }))
const unixes = programs.filter(({ kind, system }) => kind === 'program' && system !== 'windows')
if (unixes.length > 0) {
  const cases = unixes.map(({ system, arch, file, sha256 }) => `    ${system}-${arch}) file='${file}' expected='${sha256}' ;;`).join('\n')
  script('linux', `install-${version}.sh`, filled(template('install.sh'), { VERSION: version, ADDRESS: address, PROGRAMS: cases }))
}

const manifest = { schema: contract.schema, version, commit: options.commit, ...(options.image ? { image: options.image } : {}), publishedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), artifacts: [...programs, ...scripts] }
const payload = Buffer.from(JSON.stringify(manifest, null, 2))
const signature = sign('sha256', payload, { key: createPrivateKey(pem), dsaEncoding: 'ieee-p1363' }).toString('base64')
writeFileSync(join(out, 'release.json'), `${JSON.stringify({ keyId: options['key-id'], payload: payload.toString('base64'), signature }, null, 2)}\n`)
const offer = { version, url: `${address}/release.json`, sha256: createHash('sha256').update(payload).digest('hex'), signature }
console.log(JSON.stringify(offer, null, 2))
