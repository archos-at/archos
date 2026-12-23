/**
 * @vitest-environment node
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installProblem } from './check-install.mjs'

describe('an install that is not this checkout\'s own', () => {
  let root

  const install = (name, version) => {
    mkdirSync(path.join(root, 'node_modules', name), { recursive: true })
    writeFileSync(path.join(root, 'node_modules', name, 'package.json'), JSON.stringify({ name, version }))
  }

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'check-install-'))
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { mailauth: '^8.0.0' }, devDependencies: { ts: 'npm:typescript@6' } }))
    writeFileSync(path.join(root, 'bun.lock'), '{\n    "mailauth": ["mailauth@8.2.1", ""],\n\n    "ts": ["typescript@6.0.3", ""],\n}\n')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('passes when every direct dependency is installed at its locked version', () => {
    install('mailauth', '8.2.1')
    install('ts', 'v6.0.3')

    expect(installProblem(root)).toBeNull()
  })

  it('names a missing install and the command that makes one', () => {
    expect(installProblem(root)).toMatch(/has no node_modules.*task setup/)
  })

  it('refuses a link to another checkout, whatever it holds', () => {
    mkdirSync(path.join(root, 'elsewhere'))
    symlinkSync(path.join(root, 'elsewhere'), path.join(root, 'node_modules'))

    expect(installProblem(root)).toMatch(/is a link to another checkout.*task setup/)
  })

  it('names a dependency that is absent and one at another version than the lock', () => {
    install('ts', '6.0.2')

    expect(installProblem(root)).toMatch(/behind bun\.lock \(mailauth, ts\)/)
  })

  it('names a dependency installed without the patch package.json names for it', () => {
    install('mailauth', '8.2.1')
    install('ts', 'v6.0.3')
    writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({ dependencies: { mailauth: '^8.0.0' }, devDependencies: { ts: 'npm:typescript@6' }, patchedDependencies: { 'mailauth@8.2.1': 'mailauth.patch' } }),
    )
    writeFileSync(
      path.join(root, 'mailauth.patch'),
      'diff --git a/lib/a.js b/lib/a.js\n--- a/lib/a.js\n+++ b/lib/a.js\n@@ -1 +1 @@\n-const age = 1\n+const age = 0\n',
    )
    mkdirSync(path.join(root, 'node_modules', 'mailauth', 'lib'))
    writeFileSync(path.join(root, 'node_modules', 'mailauth', 'lib', 'a.js'), 'const age = 1\n')

    expect(installProblem(root)).toMatch(/holds mailauth@8\.2\.1 without the patch.*task setup/)

    writeFileSync(path.join(root, 'node_modules', 'mailauth', 'lib', 'a.js'), 'const age = 0\n')
    expect(installProblem(root)).toBeNull()
  })
})
