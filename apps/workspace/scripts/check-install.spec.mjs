/**
 * @vitest-environment node
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installProblem, runtimeProblem } from './check-install.mjs'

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
})

describe('the Bun that runs the scripts', () => {
  it('passes when it is the one setup-bun pins', () => {
    expect(runtimeProblem('1.5.0', '1.5.0')).toBeNull()
  })

  it('names both versions and how to install the pinned one', () => {
    expect(runtimeProblem('1.5.0', '1.4.5')).toMatch(/Bun 1\.4\.5 runs here.*pins 1\.5\.0.*npm i -g bun@1\.5\.0/)
  })
})
