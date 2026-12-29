import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { APP, baseVersion, bundle, prepare } from './bundle.mjs'
import { assemble } from './inject.mjs'
import { macApp } from './mac-app.mjs'
import { HERE, nodeBinary, TARGETS } from './node-binaries.mjs'

const { values: options } = parseArgs({
  options: {
    /** `linux-x64`, several of them, `all`; without one, what runs here. */
    for: { type: 'string', multiple: true },
    /** The build number behind the version of package.json. */
    build: { type: 'string', default: '0' },
    /** `id=file` of a public key this build trusts for updates besides the pinned ones. For tests. */
    'release-key': { type: 'string', multiple: true, default: [] },
    entry: { type: 'string' },
    out: { type: 'string', default: join(APP, 'dist') },
  },
})

if (!/^\d{1,9}$/.test(options.build)) throw new Error('--build is a number')
const version = `${baseVersion()}.${options.build}`
const targets = !options.for ? [HERE] : options.for.includes('all') ? Object.keys(TARGETS) : options.for
const unknown = targets.filter((target) => !Object.hasOwn(TARGETS, target))
if (unknown.length > 0) throw new Error(`Not a system: ${unknown.join(', ')}. There are: ${Object.keys(TARGETS).join(', ')}`)
const releaseKeys = Object.fromEntries(options['release-key'].map((given) => [given.slice(0, given.indexOf('=')), readFileSync(given.slice(given.indexOf('=') + 1), 'utf8')]))

const out = resolve(options.out)
const work = join(out, `.work-${process.pid}`)
mkdirSync(work, { recursive: true })
try {
  const { script, licences } = await bundle({ entry: options.entry && resolve(options.entry), version, releaseKeys, out: work })
  const blob = await prepare({ script, licences, out: work })
  const programs = []
  const built = (kind, { system, arch }, file, began) => {
    const path = join(out, file)
    const bytes = statSync(path).size
    programs.push({ kind, system, arch, file, sha256: createHash('sha256').update(readFileSync(path)).digest('hex'), bytes })
    console.log(`${file}  ${(bytes / 1e6).toFixed(1)} MB  ${((Date.now() - began) / 1000).toFixed(1)} s`)
  }
  for (const target of targets) {
    const { system } = TARGETS[target]
    const began = Date.now()
    const file = `file-server-${target}-${version}${system === 'windows' ? '.exe' : ''}`
    const draft = join(work, file)
    await assemble({ system, node: await nodeBinary(target), blob, version, path: draft })
    renameSync(draft, join(out, file))
    built('program', TARGETS[target], file, began)
  }
  const macs = programs.filter(({ system }) => system === 'macos')
  if (macs.length > 0) {
    const began = Date.now()
    const arch = macs.length > 1 ? 'universal' : macs[0].arch
    const zip = `file-server-macos-${version}.app.zip`
    await macApp({ programs: macs.map(({ file }) => join(out, file)), version, work: join(work, 'app'), path: join(work, zip) })
    renameSync(join(work, zip), join(out, zip))
    built('app', { system: 'macos', arch }, zip, began)
  }
  renameSync(licences, join(out, 'LICENSES.txt'))
  writeFileSync(join(out, 'programs.json'), `${JSON.stringify({ version, bundleBytes: statSync(script).size, programs }, null, 2)}\n`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
