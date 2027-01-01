import { spawnSync } from 'node:child_process'
import { createPrivateKey, createPublicKey } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { PINNED_IN } from '../build/pinned-in.mjs'

const SCRIPT = fileURLToPath(new URL('../build/release-key.mjs', import.meta.url))
const { program: CONTRACT, workspace: PINS } = PINNED_IN
const EMPTY = { [CONTRACT]: '{\n  "keyId": "file-server-release-1",\n  "keys": {},\n  "schema": 1\n}\n', [PINS]: 'export const FILE_SERVER_RELEASE_KEYS: Readonly<Record<string, string>> = {}\n' }

/** Writes down what it was asked and given, and refuses what the test says. */
const GH = `#!/bin/sh
given="$(cat; echo .)"
echo "$*" >> "$GH_SEEN/asked"
case "$*" in
  "api repos/"*) echo 'gh: Not Found (HTTP 404)' >&2; exit 1 ;;
  "secret set"*) [ -n "$GH_REFUSES" ] && { echo 'HTTP 403' >&2; exit 1; }; printf %s "\${given%.}" > "$GH_SEEN/secret" ;;
esac
`

let at = ''
beforeEach(() => {
  at = mkdtempSync(join(tmpdir(), 'release-key-'))
  for (const [file, text] of Object.entries(EMPTY)) {
    mkdirSync(join(at, 'repository', file, '..'), { recursive: true })
    writeFileSync(join(at, 'repository', file), text)
  }
  mkdirSync(join(at, 'bin'))
  writeFileSync(join(at, 'bin/gh'), GH)
  chmodSync(join(at, 'bin/gh'), 0o755)
})
afterEach(() => rmSync(at, { recursive: true, force: true }))

const contractNow = (): string => readFileSync(join(at, 'repository', CONTRACT), 'utf8')
const pinnedNow = async (): Promise<unknown> => (await import(pathToFileURL(join(at, 'repository', PINS)).href)).FILE_SERVER_RELEASE_KEYS
const run = (backup: string | null = join(at, 'key.pem'), more: Record<string, string> = {}) =>
  spawnSync(process.execPath, [SCRIPT, '--root', join(at, 'repository'), '--repository', 'office/program', ...(backup ? ['--backup', backup] : [])], { encoding: 'utf8', env: { ...process.env, PATH: `${join(at, 'bin')}:${process.env.PATH}`, GH_SEEN: at, ...more } })
const nothingIsPinned = async (): Promise<void> => {
  expect(contractNow()).toBe(EMPTY[CONTRACT])
  expect(await pinnedNow()).toEqual({})
}

describe.skipIf(process.platform === 'win32')('the key a release is signed with', () => {
  test('goes to GitHub and into one file of the person’s own, its public half is pinned twice, and nobody sees it printed', async () => {
    const { status, stdout, stderr } = run()
    expect({ status, stderr }).toEqual({ status: 0, stderr: '' })
    const secret = readFileSync(join(at, 'secret'), 'utf8')
    expect(readFileSync(join(at, 'key.pem'), 'utf8')).toBe(secret)
    expect(statSync(join(at, 'key.pem')).mode & 0o777).toBe(0o600)
    expect(`${stdout}${readFileSync(join(at, 'asked'), 'utf8')}`).not.toContain('PRIVATE')

    const half = createPublicKey(createPrivateKey(secret)).export({ type: 'spki', format: 'pem' })
    expect(createPrivateKey(secret).asymmetricKeyDetails).toMatchObject({ namedCurve: 'prime256v1' })
    expect(JSON.parse(contractNow()).keys).toEqual({ 'file-server-release-1': half })
    expect(await pinnedNow()).toEqual({ 'file-server-release-1': half })
    expect(readFileSync(join(at, 'asked'), 'utf8').trim().split('\n')).toEqual([
      'api repos/office/program/environments/file-server-release',
      'api -X PUT repos/office/program/environments/file-server-release --input -',
      'api -X POST repos/office/program/environments/file-server-release/deployment-branch-policies -f name=develop',
      'secret set FILE_SERVER_RELEASE_SIGNING_KEY --env file-server-release --repo office/program',
      'variable set FILE_SERVER_RELEASE_PUBLISH --body true --repo office/program',
    ])
  })

  test('is pinned nowhere when GitHub does not take it', async () => {
    const { status, stderr } = run(undefined, { GH_REFUSES: 'yes' })
    expect(status).toBe(1)
    expect(stderr).toContain('No key is pinned')
    await nothingIsPinned()
  })

  test('is not made without a copy outside the repository', async () => {
    expect(run(null)).toMatchObject({ status: 1, stderr: expect.stringContaining('--backup FILE') })
    expect(run(join(at, 'repository/key.pem'))).toMatchObject({ status: 1, stderr: expect.stringContaining('lies in the repository') })
    writeFileSync(join(at, 'key.pem'), 'another key')
    expect(run()).toMatchObject({ status: 1, stderr: expect.stringContaining('not overwritten') })
    expect(readFileSync(join(at, 'key.pem'), 'utf8')).toBe('another key')
    expect(existsSync(join(at, 'secret'))).toBe(false)
    await nothingIsPinned()
  })

  test('is never replaced once programs trust one', () => {
    run()
    const pinned = contractNow()
    expect(run(join(at, 'second.pem'))).toMatchObject({ status: 1, stderr: expect.stringContaining('is pinned already') })
    expect(contractNow()).toBe(pinned)
  })
})
