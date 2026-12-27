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
const answering = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }))

const flipped = (base64: string, at: number): string => {
  const bytes = Buffer.from(base64, 'base64')
  bytes[at] ^= 1
  return bytes.toString('base64')
}

beforeEach(() => setCacheStore(new InProcessStore()))

describe('a release, signed by the build', () => {
  it('is checked against the keys the contract pins, never the example’s, and is what the sync answer carries', () => {
    expect(CAD_RELEASE_KEYS).toEqual(contract.keys)
    expect(Object.keys(CAD_RELEASE_KEYS)).not.toContain(example.envelope.keyId)
    expect(connector.examples.syncResponse.update.release).toEqual(example.envelope)
  })

  it('says its manifest when the signature of a pinned key holds', async () => {
    expect(await verifiedManifest(example.envelope, EXAMPLE_KEYS)).toEqual(example.manifest)
  })

  it.each([
    ['a key that is not pinned', { keyId: 'cad-release-other' }],
    ['a payload changed by one bit', { payload: flipped(example.envelope.payload, 40) }],
    ['a signature changed by one bit', { signature: flipped(example.envelope.signature, 10) }],
  ])('is refused with %s', async (_case, changed) => {
    expect(await verifiedManifest({ ...example.envelope, ...changed }, EXAMPLE_KEYS)).toBeNull()
  })

  it('is refused under the production keys when the example key signed it', async () => {
    expect(await verifiedManifest(example.envelope)).toBeNull()
  })
})

describe('the release the workspace offers', () => {
  it('is fetched from CAD_RELEASE_URL, names its files beside it, and is checked again on every read', async () => {
    const fetcher = answering(example.envelope)
    const source = { env: env({ CAD_RELEASE_URL: ADDRESS }), keys: EXAMPLE_KEYS, fetcher }
    const release = await currentRelease(source)
    expect(release?.manifest.version).toBe('0.1.0.148')
    expect(release?.files[0].address).toBe('https://downloads.example.test/cad/develop/Workspace-in-Archicad-0.1.0.148.exe')
    expect(await currentRelease({ ...source, keys: CAD_RELEASE_KEYS })).toBeNull()
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('is none from an address without https or with a user in it, and nothing is fetched', async () => {
    const fetcher = answering(example.envelope)
    for (const CAD_RELEASE_URL of ['http://downloads.example.test/release.json', 'https://someone:secret@downloads.example.test/release.json']) {
      expect(await currentRelease({ env: env({ CAD_RELEASE_URL }), keys: EXAMPLE_KEYS, fetcher })).toBeNull()
    }
    expect(fetcher).not.toHaveBeenCalled()
  })
})
