import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { machineId } from './machine.ts'
import { writePrivateFile } from './private-file.ts'

let root: string
beforeEach(() => (root = mkdtempSync(join(tmpdir(), 'private-'))))
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe.skipIf(process.platform === 'win32')('a private file', () => {
  test('is never written through a link somebody left in its folder', () => {
    const [victim, path] = [join(root, 'victim'), join(root, 'config.json')]
    writeFileSync(victim, 'untouched', { mode: 0o644 })
    for (const name of [`${path}.${process.pid}.new`, `${path}.new`, path]) symlinkSync(victim, name)
    writePrivateFile(path, 'secret')
    expect(readFileSync(victim, 'utf8')).toBe('untouched')
    expect(statSync(victim).mode & 0o777).toBe(0o644)
    expect(readFileSync(path, 'utf8')).toBe('secret')
    expect(statSync(path).mode & 0o777).toBe(0o600)
  })

  test('leaves no draft behind when it cannot be put in its place', () => {
    const path = join(root, 'data')
    writePrivateFile(join(path, 'inner'), '')
    expect(() => writePrivateFile(path, 'secret')).toThrow()
    expect(readdirSync(root)).toEqual(['data'])
  })
})

test('a machine makes its id once, and a new one when what is kept is none', () => {
  const first = machineId(root)
  expect(machineId(root)).toBe(first)
  writeFileSync(join(root, 'machine-id'), 'half of i')
  const second = machineId(root)
  expect(second).not.toBe(first)
  expect(machineId(root)).toBe(second)
})
