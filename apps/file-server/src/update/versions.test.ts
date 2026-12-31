import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { fetchedVersion, signedRelease, TEST_KEYS } from '../../tests/signed-release.ts'
import { countStart, newestPublishedProgram, goBack, hasFailed, keepRelease, programOf, readVersions, settle, tryVersion } from './versions.ts'

const INSTALLED = '/opt/file-server/file-server'
let data: string
beforeEach(() => (data = mkdtempSync(join(tmpdir(), 'versions-'))))
afterEach(() => rmSync(data, { recursive: true }))

const fetched = (version: string) => fetchedVersion(data, version)
const current = () => newestPublishedProgram(data, INSTALLED, TEST_KEYS)

test('without an update the installed program runs', async () => {
  await expect(current()).resolves.toEqual({ path: INSTALLED, version: null })
})

test('a new version runs, and once it has reported in the one before it is gone', async () => {
  tryVersion(data, fetched('0.2.0'))
  expect(settle(data)).toBe(true)
  tryVersion(data, fetched('0.3.0'))
  await expect(current()).resolves.toMatchObject({ version: '0.3.0' })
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
  expect(goBack(data)).toBe('0.3.0')
  await expect(current()).resolves.toMatchObject({ version: '0.2.0' })
  expect(existsSync(programOf(data, '0.3.0'))).toBe(false)
  expect(hasFailed(data, '0.3.0')).toBe(true)
  expect(hasFailed(data, '0.3.0', Date.now() + 8 * 24 * 60 * 60 * 1000)).toBe(false)
  expect(goBack(data)).toBeNull()
})

test('a damaged program is not started: the installed one is', async () => {
  tryVersion(data, fetched('0.2.0'))
  settle(data)
  writeFileSync(programOf(data, '0.2.0'), 'half of it')
  await expect(current()).resolves.toEqual({ path: INSTALLED, version: null })
  expect(readVersions(data).current).toBeNull()
})

test('an unreadable note of the versions means the installed program', async () => {
  tryVersion(data, fetched('0.2.0'))
  writeFileSync(join(data, 'versions', 'state.json'), '{"current":')
  await expect(current()).resolves.toEqual({ path: INSTALLED, version: null })
})

test.each<[string, () => void]>([
  ['whose release nobody signed', () => rmSync(join(data, 'versions/0.9.0/release.json'))],
  ['whose release is signed by somebody else', () => writeFileSync(join(data, 'versions/0.9.0/release.json'), JSON.stringify({ ...signedRelease({ schema: 1, version: '0.9.0', artifacts: [] }).envelope, keyId: 'other' }))],
  ['that names another program than the release', () => writeFileSync(programOf(data, '0.9.0'), 'a program of somebody else')],
  ['with the signed release of another version', () => keepRelease(data, '0.9.0', JSON.parse(readFileSync(join(data, 'versions/0.2.0/release.json'), 'utf8')))],
])('a version %s is never started', async (_, plant) => {
  tryVersion(data, fetched('0.2.0'))
  settle(data)
  tryVersion(data, fetched('0.9.0'))
  plant()
  await expect(current()).resolves.toMatchObject({ version: '0.2.0' })
  expect(hasFailed(data, '0.9.0')).toBe(true)
})

test('without a pinned key only the installed program runs', async () => {
  tryVersion(data, fetched('0.2.0'))
  await expect(newestPublishedProgram(data, INSTALLED, {})).resolves.toEqual({ path: INSTALLED, version: null })
})
