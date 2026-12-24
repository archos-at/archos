/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import contract from '../../../../contracts/cad-release.json'
import connector from '../../../../contracts/cad-connector.json'
import { InProcessStore, setCacheStore } from '@/lib/cache'
import { currentRelease, verifiedManifest } from './release'
import { CAD_RELEASE_KEYS } from './release-keys'

const { example } = contract
const EXAMPLE_KEYS = example.keys
const ADDRESS = 'https://downloads.example.test/cad/develop/release.json'
const env = (over: Record<string, string>): NodeJS.ProcessEnv => over as unknown as NodeJS.ProcessEnv
const answering = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }))

const flipped = (base64: string, at: number): string => {
  const bytes = Buffer.from(base64, 'base64')
  bytes[at] ^= 1
  return bytes.toString('base64')
}

beforeEach(() => setCacheStore(new InProcessStore()))

describe('a release, signed by the build', () => {
  it('is checked against the keys the contract pins, and never against the example’s', () => {
    expect(CAD_RELEASE_KEYS).toEqual(contract.keys)
    expect(Object.keys(CAD_RELEASE_KEYS)).not.toContain(example.envelope.keyId)
  })

  it('says its manifest when the signature of a pinned key holds', async () => {
    expect(await verifiedManifest(example.envelope, EXAMPLE_KEYS)).toEqual(example.manifest)
  })

  it.each([
    ['a key that is not pinned', { keyId: 'cad-release-other' }],
    ['a payload changed by one bit', { payload: flipped(example.envelope.payload, 40) }],
    ['a signature changed by one bit', { signature: flipped(example.envelope.signature, 10) }],
    ['a signature that is not 64 bytes', { signature: Buffer.alloc(70).toString('base64') }],
    ['a payload that is not base64', { payload: `${example.envelope.payload}!` }],
  ])('is refused with %s', async (_case, changed) => {
    expect(await verifiedManifest({ ...example.envelope, ...changed }, EXAMPLE_KEYS)).toBeNull()
  })

  it('is refused under the production keys when the example key signed it', async () => {
    expect(await verifiedManifest(example.envelope)).toBeNull()
  })

  it('is what the sync answer of the connector contract carries', () => {
    expect(connector.examples.syncResponse.update.release).toEqual(example.envelope)
  })
})

describe('the release the workspace offers', () => {
  it('is fetched from CAD_RELEASE_URL and names every file at an address beside it', async () => {
    const fetcher = answering(example.envelope)
    const release = await currentRelease({ env: env({ CAD_RELEASE_URL: ADDRESS }), keys: EXAMPLE_KEYS, fetcher })
    expect(release?.manifest.version).toBe('0.1.0.148')
    expect(release?.files.map(({ kind, system, address }) => [kind, system, address])).toEqual([
      ['installer', 'windows', 'https://downloads.example.test/cad/develop/Workspace-in-Archicad-0.1.0.148.exe'],
      ['connector', 'windows', 'https://downloads.example.test/cad/develop/cad-connector-windows-0.1.0.148.zip'],
      ['installer', 'macos', 'https://downloads.example.test/cad/develop/Workspace-in-Archicad-0.1.0.148.pkg'],
      ['connector', 'macos', 'https://downloads.example.test/cad/develop/cad-connector-macos-0.1.0.148.zip'],
    ])
  })

  it('is fetched once for a while, and checked again on every read', async () => {
    const fetcher = answering(example.envelope)
    const source = { env: env({ CAD_RELEASE_URL: ADDRESS }), keys: EXAMPLE_KEYS, fetcher }
    expect(await currentRelease(source)).not.toBeNull()
    expect(await currentRelease(source)).not.toBeNull()
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(await currentRelease({ ...source, keys: CAD_RELEASE_KEYS })).toBeNull()
  })

  it.each([
    ['no address', {}],
    ['an address without https', { CAD_RELEASE_URL: 'http://downloads.example.test/release.json' }],
    ['an address with a user in it', { CAD_RELEASE_URL: 'https://someone:secret@downloads.example.test/release.json' }],
    ['no address at all, only words', { CAD_RELEASE_URL: 'the newest one' }],
  ])('is none with %s, and nothing is fetched', async (_case, over) => {
    const fetcher = answering(example.envelope)
    expect(await currentRelease({ env: env(over), keys: EXAMPLE_KEYS, fetcher })).toBeNull()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each([
    ['answers an error', answering(example.envelope, 404)],
    ['answers something else', answering({ hello: 'world' })],
    ['cannot be reached', vi.fn(async () => Promise.reject(new TypeError('fetch failed')))],
  ])('is none when the address %s', async (_case, fetcher) => {
    expect(await currentRelease({ env: env({ CAD_RELEASE_URL: ADDRESS }), keys: EXAMPLE_KEYS, fetcher })).toBeNull()
  })
})
