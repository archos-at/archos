import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { APP } from './bundle.mjs'
import { PINNED_IN } from './pinned-in.mjs'

const ENVIRONMENT = 'file-server-release'
const SECRET = 'FILE_SERVER_RELEASE_SIGNING_KEY'
const PUBLISHES = 'FILE_SERVER_RELEASE_PUBLISH'
const RELEASED_FROM = 'develop'

const { values: options } = parseArgs({
  options: {
    /** Where the private key is kept besides GitHub, which never shows a secret again. */
    backup: { type: 'string' },
    repository: { type: 'string', default: 'archos-at/archos' },
    root: { type: 'string', default: join(APP, '../..') },
  },
})
const stop = (why) => {
  console.error(why)
  process.exit(1)
}

const root = resolve(options.root)
const { repository } = options
if (!options.backup) stop('Say where to keep a copy of the private key: --backup FILE, outside this repository. Without the key no installed program can ever be updated.')
const backup = resolve(options.backup)
const fromRoot = relative(root, backup)
if (!fromRoot.startsWith('..') && !isAbsolute(fromRoot)) stop(`${backup} lies in the repository, where it could be committed. Choose a place outside it.`)

const contractPath = join(root, PINNED_IN.program)
const pinsPath = join(root, PINNED_IN.workspace)
const contract = readFileSync(contractPath, 'utf8')
const pins = readFileSync(pinsPath, 'utf8')
const { keyId, keys } = JSON.parse(contract)
const [NO_KEYS, NO_PINS] = ['"keys": {},', '= {}\n']
if (Object.keys(keys).length > 0) stop(`${Object.keys(keys).join(', ')} is pinned already. Installed programs trust only that key, so it is not replaced here.`)
if (!contract.includes(NO_KEYS) || !pins.endsWith(NO_PINS)) stop('The two files that pin the key do not look as expected. Nothing was changed.')

const gh = (args, input) => execFileSync('gh', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })
const environment = `repos/${repository}/environments/${ENVIRONMENT}`
const isThere = () => {
  try {
    gh(['api', environment])
    return true
  } catch (error) {
    if (/HTTP 404/.test(error.stderr)) return false
    throw error
  }
}

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256', publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } })
try {
  if (!isThere()) {
    gh(['api', '-X', 'PUT', environment, '--input', '-'], JSON.stringify({ deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } }))
    gh(['api', '-X', 'POST', `${environment}/deployment-branch-policies`, '-f', `name=${RELEASED_FROM}`])
  }
  writeFileSync(backup, privateKey, { mode: 0o600, flag: 'wx' })
  gh(['secret', 'set', SECRET, '--env', ENVIRONMENT, '--repo', repository], privateKey)
  gh(['variable', 'set', PUBLISHES, '--body', 'true', '--repo', repository])
} catch (error) {
  if (error.code === 'EEXIST') stop(`${backup} exists already and is not overwritten. Choose another file.`)
  if (error.code === 'ENOENT' && error.syscall?.startsWith('spawn')) stop('The GitHub command line `gh` is missing: https://cli.github.com')
  stop(`GitHub refused. No key is pinned, so nothing trusts this one: solve it, then run this again with another --backup file.\n${error.stderr || error.message}`)
}

const lines = publicKey.trimEnd().split('\n')
writeFileSync(contractPath, contract.replace(NO_KEYS, `"keys": {\n    ${JSON.stringify(keyId)}: ${JSON.stringify(publicKey)}\n  },`))
writeFileSync(pinsPath, `${pins.slice(0, -NO_PINS.length)}= {\n  '${keyId}':\n${lines.map((line, at) => `    '${line}\\n'${at < lines.length - 1 ? ' +' : ','}`).join('\n')}\n}\n`)

console.log(`The private key is in GitHub (environment ${ENVIRONMENT}) and in ${backup}. Move that file to the office's password safe.
Its public half is pinned in two files. Commit both and merge them into ${RELEASED_FROM}: a run of the file server workflow started by hand there builds, signs and publishes the first release.`)
