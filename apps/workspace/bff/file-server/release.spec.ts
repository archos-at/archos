/**
 * @vitest-environment node
 */
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import contract from '../../../../contracts/file-server-release.json'
import { InProcessStore, setCacheStore } from '@/lib/cache'
import { currentRelease, installerAddress, listInstallers, offeredUpdate, verifiedManifest } from './release'
import { FILE_SERVER_RELEASE_KEYS } from './release-keys'
import { isLaterVersion } from './versions'

const { example, offer } = contract
const ADDRESS = offer.example.url
const answering = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }))
const source = (over: object = {}) => ({ env: { FILE_SERVER_RELEASE_URL: ADDRESS } as unknown as NodeJS.ProcessEnv, keys: example.keys, fetcher: answering(example.envelope) as unknown as typeof fetch, ...over })
const flipped = (base64: string, at: number): string => {
  const bytes = Buffer.from(base64, 'base64')
  bytes[at] ^= 1
  return bytes.toString('base64')
}

beforeEach(() => setCacheStore(new InProcessStore()))

describe('a release of the program, signed by the build', () => {
  it('is checked against the keys the contract pins, never the example’s', () => {
    expect(FILE_SERVER_RELEASE_KEYS).toEqual(contract.keys)
    expect(Object.keys(FILE_SERVER_RELEASE_KEYS)).not.toContain(example.envelope.keyId)
    expect(verifiedManifest(example.envelope)).toBeNull()
  })

  it('says its manifest when the signature of a pinned key holds, and nothing when one bit changed', () => {
    expect(verifiedManifest(example.envelope, example.keys)).toEqual(example.manifest as never)
    expect(verifiedManifest({ ...example.envelope, payload: flipped(example.envelope.payload, 40) }, example.keys)).toBeNull()
    expect(verifiedManifest({ ...example.envelope, signature: flipped(example.envelope.signature, 10) }, example.keys)).toBeNull()
  })

  it('is offered to a server with an earlier version, exactly as the contract writes the offer', async () => {
    expect(await offeredUpdate('0.1.0', source())).toEqual(offer.example)
    expect(offer.example.sha256).toBe(createHash('sha256').update(Buffer.from(example.envelope.payload, 'base64')).digest('hex'))
    expect(await offeredUpdate('0.1.0.148', source())).toBeNull()
    expect(await offeredUpdate('0.2.0', source())).toBeNull()
    expect(await offeredUpdate('built-by-hand', source())).toBeNull()
  })

  it('names the program and the line for each system it has', async () => {
    const installers = await listInstallers(source())
    expect(installers.map(({ system }) => system)).toEqual(['windows', 'linux'])
    expect(installers[0]).toMatchObject({ version: '0.1.0.148', href: '/api/file-server/installer/windows', script: { url: 'https://downloads.example.com/file-server/0.1.0.148/install-0.1.0.148.ps1' } })
    expect(installers[1].script).toBeNull()
    expect(await installerAddress('windows', source())).toBe('https://downloads.example.com/file-server/0.1.0.148/file-server-windows-x64-0.1.0.148.exe')
    await expect(installerAddress('macos', source())).rejects.toThrow('no program for this system')
    await expect(installerAddress('beos', source())).rejects.toThrow('no program for this system')
  })

  it('is none without an address, from one without https, or from one that does not answer', async () => {
    const fetcher = answering(example.envelope) as unknown as typeof fetch
    expect(await currentRelease(source({ env: {}, fetcher }))).toBeNull()
    expect(await currentRelease(source({ env: { FILE_SERVER_RELEASE_URL: 'http://downloads.example.com/release.json' }, fetcher }))).toBeNull()
    expect(fetcher).not.toHaveBeenCalled()
    expect(await currentRelease(source({ fetcher: async () => Promise.reject(new Error('offline')) }))).toBeNull()
  })
})

describe('versions', () => {
  it.each([
    ['0.1.0.148', '0.1.0', true],
    ['0.1.10', '0.1.9', true],
    ['0.1', '0.1.0', false],
    ['1.0', 'x', false],
  ])('%s after %s: %s', (one, other, later) => expect(isLaterVersion(one, other)).toBe(later))
})
