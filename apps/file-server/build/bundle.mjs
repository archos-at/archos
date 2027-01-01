import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { nodeHere, nodeLicense } from './node-binaries.mjs'
import { PINNED_IN } from './pinned-in.mjs'

export const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const FONT = 'fonts/GeneralSans-Variable.woff2'
const CONTRACT = resolve(APP, '../..', PINNED_IN.program)
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))

export const baseVersion = () => readJson(join(APP, 'package.json')).version

/** The version of this build and, for a test build only, the release keys it trusts besides the pinned ones. */
function builtIn({ version, releaseKeys }) {
  const json = (contents) => ({ contents: JSON.stringify(contents), loader: 'json' })
  return {
    name: 'built-in',
    setup({ onLoad }) {
      onLoad({ filter: /[\\/]package\.json$/ }, ({ path }) => (path === join(APP, 'package.json') ? json({ version }) : undefined))
      onLoad({ filter: /[\\/]file-server-release\.json$/ }, () => {
        const { schema, keys } = readJson(CONTRACT)
        return json({ schema, keys: { ...keys, ...releaseKeys } })
      })
    },
  }
}

/** The whole program as one CommonJS file, which is what a single executable of Node 24 holds. */
export async function bundle({ entry = join(APP, 'src/cli.ts'), version, releaseKeys = {}, out }) {
  mkdirSync(out, { recursive: true })
  const outfile = join(out, 'file-server.cjs')
  const { metafile } = await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    minifySyntax: true,
    minifyWhitespace: true,
    legalComments: 'none',
    define: { 'import.meta.url': '__moduleUrl', 'process.env.NODE_ENV': '"production"' },
    banner: { js: "const __moduleUrl = require('node:url').pathToFileURL(__filename).href;" },
    plugins: [builtIn({ version, releaseKeys })],
    metafile: true,
    logLevel: 'warning',
  })
  const licences = join(out, 'LICENSES.txt')
  writeFileSync(licences, await licenceTexts(metafile))
  return { script: outfile, licences }
}

async function licenceTexts(metafile) {
  const packages = new Set()
  for (const input of Object.keys(metafile.inputs)) {
    const found = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input)
    if (found) packages.add(resolve(process.cwd(), found[1]))
  }
  const texts = [...packages].sort().map((folder) => {
    const { name, version, license } = readJson(join(folder, 'package.json'))
    const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license', 'LICENCE'].map((one) => join(folder, one)).find(existsSync)
    if (!file && !license) throw new Error(`${relative(APP, folder)} names no licence`)
    return `${name} ${version}\n\n${file ? readFileSync(file, 'utf8').trim() : license}`
  })
  return `${[readFileSync(join(APP, 'LICENSE'), 'utf8').trim(), ...texts, `Node.js\n\n${(await nodeLicense()).trim()}`].join(`\n\n${'-'.repeat(72)}\n\n`)}\n`
}

/** What is put into each system's Node.js. The same for all: it holds neither code cache nor snapshot. */
export async function prepare({ script, licences, out }) {
  const config = join(out, 'sea.json')
  const output = join(out, 'file-server.blob')
  writeFileSync(
    config,
    JSON.stringify({ main: basename(script), output, disableExperimentalSEAWarning: true, execArgvExtension: 'none', assets: { 'LICENSES.txt': licences, [FONT]: join(APP, 'src/config', FONT) } }),
  )
  execFileSync(await nodeHere(), ['--experimental-sea-config', config], { cwd: out, stdio: ['ignore', 'ignore', 'pipe'] })
  rmSync(config)
  return readFileSync(output)
}
