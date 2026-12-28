import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { digest } from './release.ts'
import { countStart, currentProgram, folderFor, goBack, hasFailed, programOf, readVersions, settle, tryVersion } from './versions.ts'

const INSTALLED = '/opt/file-server/file-server'
let data: string
beforeEach(() => (data = mkdtempSync(join(tmpdir(), 'versions-'))))
afterEach(() => rmSync(data, { recursive: true }))

function fetched(version: string) {
  const content = Buffer.from(`program ${version}`)
  folderFor(data, version)
  writeFileSync(programOf(data, version), content)
  return { version, sha256: digest(content) }
}

test('without an update the installed program runs', async () => {
  await expect(currentProgram(data, INSTALLED)).resolves.toEqual({ path: INSTALLED, version: null })
})

test('a new version runs, and once it has reported in the one before it is gone', async () => {
  tryVersion(data, fetched('0.2.0'))
  expect(settle(data)).toBe(true)
  tryVersion(data, fetched('0.3.0'))
  await expect(currentProgram(data, INSTALLED)).resolves.toMatchObject({ version: '0.3.0' })
  expect(existsSync(programOf(data, '0.2.0'))).toBe(true)
  expect(settle(data)).toBe(true)
  expect(settle(data)).toBe(false)
  expect(existsSync(programOf(data, '0.2.0'))).toBe(false)
})

test('a version that is left gives the place back to the one before it and is not tried again for a week', async () => {
  tryVersion(data, fetched('0.2.0'))
  settle(data)
  tryVersion(data, fetched('0.3.0'))
  expect([countStart(data), countStart(data)]).toEqual([1, 2])
  expect(goBack(data)).toMatchObject({ version: '0.3.0' })
  await expect(currentProgram(data, INSTALLED)).resolves.toMatchObject({ version: '0.2.0' })
  expect(existsSync(programOf(data, '0.3.0'))).toBe(false)
  expect(hasFailed(data, '0.3.0')).toBe(true)
  expect(hasFailed(data, '0.3.0', Date.now() + 8 * 24 * 60 * 60 * 1000)).toBe(false)
  expect(goBack(data)).toBeNull()
})

test('a damaged program is not started: the installed one is', async () => {
  tryVersion(data, fetched('0.2.0'))
  settle(data)
  writeFileSync(programOf(data, '0.2.0'), 'half of it')
  await expect(currentProgram(data, INSTALLED)).resolves.toEqual({ path: INSTALLED, version: null })
  expect(readVersions(data).current).toBeNull()
})

test('an unreadable note of the versions means the installed program', async () => {
  tryVersion(data, fetched('0.2.0'))
  writeFileSync(join(data, 'versions', 'state.json'), '{"current":')
  await expect(currentProgram(data, INSTALLED)).resolves.toEqual({ path: INSTALLED, version: null })
})
