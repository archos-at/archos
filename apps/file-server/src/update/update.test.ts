import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fetchedVersion, TEST_KEYS } from '../../tests/signed-release.ts'
import { updateIfOffered, updateNews } from './index.ts'
import { goBack, tryVersion } from './versions.ts'

const supervised = vi.hoisted(() => ({ is: true }))
vi.mock('./supervised.ts', () => ({ isSupervised: () => supervised.is, askForRestart: () => {}, followSupervisor: () => {}, reportIn: () => {} }))

let dataFolder: string
beforeEach(() => void (dataFolder = mkdtempSync(join(tmpdir(), 'update-'))))
afterEach(() => rmSync(dataFolder, { recursive: true }))
const offered = (version: string, url = 'http://localhost:1/release.json') => updateIfOffered({ version, url, sha256: 'a'.repeat(64), signature: 'YQ==' }, { dataFolder, version: '0.1.0', keys: TEST_KEYS })

test('up to date is only said once the workspace was heard', async () => {
  expect(updateNews()).toBeUndefined()
  await expect(offered('0.1.0')).resolves.toBe('not_later')
  expect(updateNews()).toBeNull()
  await updateIfOffered({ unknown: true }, { dataFolder })
  expect(updateNews()).toBeUndefined()
})

test('where nothing takes over a new version, somebody has to fetch it', async () => {
  supervised.is = false
  await expect(offered('0.2.0')).resolves.toBe('not_here')
  expect(updateNews()).toEqual({ version: '0.2.0', state: 'by_hand', problem: null })
  supervised.is = true
})

test('a version that did not run here is named, not fetched again', async () => {
  tryVersion(dataFolder, fetchedVersion(dataFolder, '0.3.0'))
  goBack(dataFolder)
  await expect(offered('0.3.0')).resolves.toBe('failed_before')
  expect(updateNews()).toMatchObject({ version: '0.3.0', state: 'failed' })
})

test('a refused download says who refused it and what they answered', async () => {
  const shop = createServer((_, answer) => answer.writeHead(403).end())
  await new Promise<void>((resolve) => shop.listen(0, '127.0.0.1', resolve))
  const host = `127.0.0.1:${(shop.address() as AddressInfo).port}`
  await expect(offered('0.2.0', `http://${host}/release.json`)).resolves.toBe('refused')
  shop.close()
  expect(updateNews()).toEqual({ version: '0.2.0', state: 'stuck', problem: { kind: 'update_failed', details: { reason: 'HTTP 403', host } } })
})

test('a release signed with a key this program does not have has to be fetched by somebody', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60 * 60_000 })
  const shop = createServer((_, answer) => answer.end(JSON.stringify({ keyId: 'after-this-build', payload: 'YQ==', signature: 'YQ==' })))
  await new Promise<void>((resolve) => shop.listen(0, '127.0.0.1', resolve))
  await expect(offered('0.2.0', `http://127.0.0.1:${(shop.address() as AddressInfo).port}/release.json`)).resolves.toBe('refused')
  shop.close()
  vi.useRealTimers()
  expect(updateNews()).toEqual({ version: '0.2.0', state: 'by_hand', problem: null })
})
