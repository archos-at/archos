/** Holds a finished release to what a computer in an office accepts: a trusted key, and every file as named. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { digest, openEnvelope, PINNED_KEYS } from '../src/update/release.ts'

const { values: options } = parseArgs({ options: { from: { type: 'string' }, 'release-key': { type: 'string', multiple: true, default: [] } } })
const given = Object.fromEntries(options['release-key'].map((one) => [one.slice(0, one.indexOf('=')), readFileSync(one.slice(one.indexOf('=') + 1), 'utf8')]))
const { manifest } = openEnvelope(JSON.parse(readFileSync(join(options.from, 'release.json'), 'utf8')), { ...PINNED_KEYS, ...given })
for (const { file, sha256, bytes } of manifest.artifacts) {
  const content = readFileSync(join(options.from, file))
  if (content.byteLength !== bytes || digest(content) !== sha256) throw new Error(`${file} is not the file the release names`)
  console.log(`ok  ${file}`)
}
