/**
 * @vitest-environment node
 */
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import contract from '../../../../contracts/file-server-release.json'
import { InProcessStore, setCacheStore } from '@/lib/cache'
import { currentOffer, currentRelease, offeredUpdate, openInstaller, verifiedManifest } from './release'
import { FILE_SERVER_RELEASE_KEYS } from './release-keys'

const { example, offer } = contract
const ADDRESS = offer.example.url
const answering = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }))
const source = (over: object = {}) => ({ env: { FILE_SERVER_RELEASE_URL: ADDRESS } as unknown as NodeJS.ProcessEnv, keys: example.keys, fetcher: answering(example.envelope) as unknown as typeof fetch, ...over })
const flipped = (base64: string, at: number): string => {
  const bytes = Buffer.from(base64, 'base64')
  bytes[at] ^= 1
  return bytes.toString('base64')
}

const PROGRAM = 'the program, in several pieces'
const SHA256 = createHash('sha256').update(PROGRAM).digest('hex')
const built = (kind: 'program' | 'app', system: string, arch: string, file: string) => ({ kind, system, arch, file, sha256: SHA256, bytes: PROGRAM.length })

/** A release of these files, signed with a key of its own, and the place that serves them. */
function released(artifacts: readonly object[], more: object = {}) {
  setCacheStore(new InProcessStore())
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const payload = Buffer.from(JSON.stringify({ ...example.manifest, artifacts, ...more }))
  const envelope = { keyId: 'test', payload: payload.toString('base64'), signature: sign('sha256', payload, { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64') }
  const served = { body: PROGRAM, status: 200 }
  const inPieces = () => new ReadableStream({ start: (stream) => { for (const piece of served.body.match(/.{1,7}/g)!) stream.enqueue(new TextEncoder().encode(piece)); stream.close() } })
  const fetcher = async (address: URL | string) => (String(address) === ADDRESS ? new Response(JSON.stringify(envelope)) : new Response(inPieces(), { status: served.status }))
  return { served, fetcher: fetcher as unknown as typeof fetch, keys: { test: publicKey.export({ type: 'spki', format: 'pem' }) as string } }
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

  it('names what opens on a double-click and the line, for each system that has one of them', async () => {
    expect(await currentOffer(source())).toEqual({ containerImage: null, installers: [
      { system: 'windows', version: '0.1.0.148', href: '/api/file-server/installer/windows', systemWarns: true, script: { url: 'https://downloads.example.com/file-server/0.1.0.148/install-0.1.0.148.ps1', sha256: '5c'.repeat(32) } },
    ] })
    const { fetcher, keys } = released([built('app', 'macos', 'universal', 'app.zip'), { kind: 'script', system: 'linux', file: 'install.sh', sha256: SHA256, bytes: PROGRAM.length }])
    expect((await currentOffer(source({ fetcher, keys }))).installers.map(({ system, href, script }) => [system, href, script?.url.split('/').at(-1)])).toEqual([
      ['macos', '/api/file-server/installer/macos', 'install.sh'],
      ['linux', null, 'install.sh'],
    ])
  })

  it('says that the system warns, unless what opens names its publisher', async () => {
    const warns = async (more: object) => (await currentOffer(source(released([{ ...built('program', 'windows', 'x64', 'program.exe'), ...more }])))).installers.map(({ systemWarns }) => systemWarns)
    expect(await warns({ publisherKnown: true })).toEqual([false])
    expect(await warns({ publisherKnown: false })).toEqual([true])
    expect(await warns({})).toEqual([true])
  })

  it.each(['arm64', 'x64'])('offers no Mac an app that only opens on %s: a browser does not say which Mac it runs on', async (arch) => {
    const { fetcher, keys } = released([built('app', 'macos', arch, 'app.zip')])
    expect((await currentOffer(source({ fetcher, keys }))).installers).toEqual([])
    await expect(openInstaller('macos', new AbortController().signal, source({ fetcher, keys }))).rejects.toThrow('no program for this system')
  })

  it('names where a NAS loads the container from, and is no release with an address that is none', async () => {
    const files = [built('program', 'linux', 'x64', 'program')]
    const imageOf = async (image: string) => currentOffer(source(released(files, { image })))
    expect((await imageOf('ghcr.io/office/file-server:0.1.0.148')).containerImage).toBe('ghcr.io/office/file-server:0.1.0.148')
    expect(await imageOf('ghcr.io/office/file-server:1\n    privileged: true')).toEqual({ installers: [], containerImage: null })
  })

  it('is passed on as it was released, and never to its end when it is another file', async () => {
    const { fetcher, keys, served } = released([built('program', 'windows', 'x64', 'setup.exe'), built('app', 'macos', 'universal', 'app.zip')])
    const opened = (system: string) => openInstaller(system, new AbortController().signal, source({ fetcher, keys }))
    const windows = await opened('windows')
    expect([windows.bytes, windows.extension]).toEqual([PROGRAM.length, '.exe'])
    expect(await new Response(windows.body).text()).toBe(PROGRAM)
    expect((await opened('macos')).extension).toBe('.zip')
    served.body = `${PROGRAM.slice(0, -1)}!`
    const passed: string[] = []
    await expect(
      (async () => {
        for await (const piece of (await opened('windows')).body) passed.push(new TextDecoder().decode(piece))
      })()
    ).rejects.toThrow('not the one that was released')
    expect(passed.join('').length).toBeLessThan(PROGRAM.length)
    await expect(opened('linux')).rejects.toThrow('no program for this system')
    await expect(opened('beos')).rejects.toThrow('no program for this system')
    served.status = 404
    await expect(opened('windows')).rejects.toThrow('could not be fetched')
  })

  it('is none without an address, from one without https, or from one that does not answer', async () => {
    const fetcher = answering(example.envelope) as unknown as typeof fetch
    expect(await currentRelease(source({ env: {}, fetcher }))).toBeNull()
    expect(await currentRelease(source({ env: { FILE_SERVER_RELEASE_URL: 'http://downloads.example.com/release.json' }, fetcher }))).toBeNull()
    expect(fetcher).not.toHaveBeenCalled()
    expect(await currentRelease(source({ fetcher: async () => Promise.reject(new Error('offline')) }))).toBeNull()
  })
})
