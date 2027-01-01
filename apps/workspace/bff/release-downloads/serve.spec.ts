/**
 * @vitest-environment node
 */
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import contract from '../../../../contracts/cad-release.json'
import { InProcessStore, setCacheStore } from '@/lib/cache'
import { currentRelease } from '@/lib/cad/release'
import { offeredUpdate } from '@/lib/file-server/release'
import { releaseDownload } from './serve'

const PROGRAM = 'a signed installer, handed over in several pieces'
const GITHUB = 'https://github.com/office/program/releases/download/cad-develop/release.json'
const API = 'https://api.github.com/repos/office/program'
const STORAGE = 'https://objects.example.test'
const TOKEN = 'token-that-reads-the-repository'
const OWN = 'https://office.example.test'
const FILE = 'Workspace-in-Archicad-0.1.0.148.exe'

const artifact = (more: object) => ({ sha256: createHash('sha256').update(PROGRAM).digest('hex'), bytes: PROGRAM.length, ...more })

function signed(manifest: object) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const payload = Buffer.from(JSON.stringify(manifest))
  const signature = sign('sha256', payload, { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64')
  return {
    envelope: { keyId: 'test', payload: payload.toString('base64'), signature },
    keys: { test: publicKey.export({ type: 'spki', format: 'pem' }) as string },
  }
}

/** A private repository on GitHub: 404 without the token, and its files moved to a storage address that takes none. */
function privateRepository(files: Record<string, string>) {
  const state = { files, down: false, asked: [] as { url: string; headers: Headers }[] }
  const names = () => Object.keys(state.files)
  const inPieces = (text: string) =>
    new ReadableStream({
      start(stream) {
        for (const piece of text.match(/[\s\S]{1,7}/g) ?? []) stream.enqueue(new TextEncoder().encode(piece))
        stream.close()
      },
    })
  const fetcher = vi.fn(async (input: URL | string, init: RequestInit = {}) => {
    const url = String(input)
    const headers = new Headers(init.headers)
    state.asked.push({ url, headers })
    if (state.down) throw new TypeError('fetch failed')
    if (url.startsWith(STORAGE)) {
      const text = state.files[decodeURIComponent(url.slice(STORAGE.length + 1))]
      const range = /^bytes=(\d+)-$/.exec(headers.get('range') ?? '')
      if (!range) return new Response(inPieces(text), { headers: { 'content-length': String(text.length) } })
      const rest = text.slice(Number(range[1]))
      return new Response(inPieces(rest), {
        status: 206,
        headers: { 'content-length': String(rest.length), 'content-range': `bytes ${range[1]}-${text.length - 1}/${text.length}` },
      })
    }
    if (headers.get('authorization') !== `Bearer ${TOKEN}`) return new Response('Not Found', { status: 404 })
    if (url === `${API}/releases/tags/cad-develop` || url === `${API}/releases/tags/file-server-develop`) {
      return Response.json({ assets: names().map((name, id) => ({ name, url: `${API}/releases/assets/${id}` })) })
    }
    const name = names()[Number(url.slice(`${API}/releases/assets/`.length))]
    return new Response(null, { status: 302, headers: { location: `${STORAGE}/${encodeURIComponent(name)}` } })
  })
  return { state, fetcher: fetcher as unknown as typeof fetch }
}

function world(over: Record<string, string> = {}) {
  const manifest = { ...contract.example.manifest, artifacts: [artifact({ kind: 'installer', system: 'windows', file: FILE })] }
  const { envelope, keys } = signed(manifest)
  const repository = privateRepository({ 'release.json': JSON.stringify(envelope), [FILE]: PROGRAM, 'notes.txt': 'not in the release' })
  const env = { CAD_RELEASE_URL: GITHUB, RELEASE_SOURCE_TOKEN: TOKEN, WORKOS_REDIRECT_URI: `${OWN}/api/auth/callback`, ...over }
  return { ...repository, envelope, source: { env: env as unknown as NodeJS.ProcessEnv, keys, fetcher: repository.fetcher } }
}

beforeEach(() => setCacheStore(new InProcessStore()))

describe('a release read from a private repository', () => {
  it('is offered at the workspace’s own address, with every file beside it', async () => {
    const { source } = world()
    const release = await currentRelease(source)
    expect(release?.files.map((file) => file.address)).toEqual([`${OWN}/api/releases/cad/${FILE}`])
  })

  it('hands out the manifest and the file intact, and shows the token to GitHub’s API only', async () => {
    const { source, envelope, state } = world()
    const manifest = await releaseDownload('cad', 'release.json', {}, source)
    expect(await manifest.json()).toEqual(envelope)
    const file = await releaseDownload('cad', FILE, {}, source)
    expect(file.headers.get('content-length')).toBe(String(PROGRAM.length))
    expect(file.headers.get('content-disposition')).toContain(FILE)
    expect(await file.text()).toBe(PROGRAM)
    for (const { url, headers } of state.asked) {
      expect(headers.has('authorization')).toBe(url.startsWith('https://api.github.com/'))
    }
  })

  it('goes on from where a cut download stopped', async () => {
    const { source } = world()
    const rest = await releaseDownload('cad', FILE, { range: 'bytes=9-' }, source)
    expect(rest.status).toBe(206)
    expect(rest.headers.get('content-range')).toBe(`bytes 9-${PROGRAM.length - 1}/${PROGRAM.length}`)
    expect(await rest.text()).toBe(PROGRAM.slice(9))
  })

  it('never hands a file of the same size but other bytes to its end', async () => {
    const { source, state } = world()
    state.files[FILE] = `${PROGRAM.slice(0, -1)}!`
    const file = await releaseDownload('cad', FILE, {}, source)
    const passed: string[] = []
    await expect(
      (async () => {
        for await (const piece of file.body!) passed.push(new TextDecoder().decode(piece))
      })()
    ).rejects.toThrow('not the one that was released')
    expect(passed.join('').length).toBeLessThan(PROGRAM.length)
  })

  it('refuses a file of another size before its first byte', async () => {
    const { source, state } = world()
    state.files[FILE] = `${PROGRAM} and more`
    await expect(releaseDownload('cad', FILE, {}, source)).rejects.toMatchObject({ status: 503 })
    await expect(releaseDownload('cad', FILE, { range: 'bytes=9-' }, source)).rejects.toMatchObject({ status: 503 })
  })

  it.each([
    ['a file the release does not name', 'notes.txt'],
    ['a path out of the folder', '../release.json'],
    ['an encoded path', '..%2F..%2Fsecret'],
    ['a name with a folder behind it', `${FILE}/../notes.txt`],
    ['a name in other letters', FILE.toUpperCase()],
  ])('knows no %s, and asks the origin nothing for it', async (_case, name) => {
    const { source, state } = world()
    await releaseDownload('cad', 'release.json', {}, source)
    const before = state.asked.length
    await expect(releaseDownload('cad', name, {}, source)).rejects.toMatchObject({ status: 404 })
    expect(state.asked).toHaveLength(before)
  })

  it('knows no other product', async () => {
    const { source, state } = world()
    for (const product of ['other', '..', '__proto__', 'constructor']) {
      await expect(releaseDownload(product, 'release.json', {}, source)).rejects.toMatchObject({ status: 404 })
    }
    expect(state.asked).toHaveLength(0)
  })

  it('is none while the origin is down, and a known file is then to be tried again', async () => {
    const down = world()
    down.state.down = true
    await expect(releaseDownload('cad', 'release.json', {}, down.source)).rejects.toMatchObject({ status: 404 })

    setCacheStore(new InProcessStore())
    const later = world()
    await releaseDownload('cad', 'release.json', {}, later.source)
    later.state.down = true
    await expect(releaseDownload('cad', FILE, {}, later.source)).rejects.toMatchObject({ status: 503 })
  })

  it('is none with a token that does not read the repository', async () => {
    const { source } = world({ RELEASE_SOURCE_TOKEN: 'another' })
    await expect(releaseDownload('cad', 'release.json', {}, source)).rejects.toMatchObject({ status: 404 })
  })

  it('is none that no pinned key signed', async () => {
    const { source } = world()
    await expect(releaseDownload('cad', FILE, {}, { ...source, keys: contract.example.keys })).rejects.toMatchObject({ status: 404 })
  })
})

describe('without the token', () => {
  it('the files stay where they are, and the workspace serves nothing', async () => {
    const { envelope, keys } = world().source.keys && signed({ ...contract.example.manifest })
    const fetcher = vi.fn(async () => Response.json(envelope)) as unknown as typeof fetch
    const source = { env: { CAD_RELEASE_URL: GITHUB, WORKOS_REDIRECT_URI: `${OWN}/api/auth/callback` } as unknown as NodeJS.ProcessEnv, keys, fetcher }
    const release = await currentRelease(source)
    expect(release?.files[0].address).toBe(`https://github.com/office/program/releases/download/cad-develop/${contract.example.manifest.artifacts[0].file}`)
    await expect(releaseDownload('cad', 'release.json', {}, source)).rejects.toMatchObject({ status: 404 })
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledWith(new URL(GITHUB), expect.anything())
  })

  it('and a token beside any other address is sent nowhere', async () => {
    const elsewhere = 'https://downloads.example.test/cad/release.json'
    const { envelope, keys } = signed(contract.example.manifest)
    const fetcher = vi.fn(async (_url: URL, _init?: RequestInit) => Response.json(envelope))
    const source = { env: { CAD_RELEASE_URL: elsewhere, RELEASE_SOURCE_TOKEN: TOKEN } as unknown as NodeJS.ProcessEnv, keys, fetcher: fetcher as unknown as typeof fetch }
    await expect(releaseDownload('cad', 'release.json', {}, source)).rejects.toMatchObject({ status: 404 })
    expect(new Headers(fetcher.mock.calls[0][1]?.headers).has('authorization')).toBe(false)
  })
})

describe('the program of a file server', () => {
  it('is told to update from the workspace’s own address', async () => {
    const manifest = { ...contract.example.manifest, version: '0.2.0.1', artifacts: [artifact({ kind: 'program', system: 'linux', arch: 'x64', file: 'file-server' })] }
    const { envelope, keys } = signed(manifest)
    const { fetcher } = privateRepository({ 'release.json': JSON.stringify(envelope), 'file-server': PROGRAM })
    const env = {
      FILE_SERVER_RELEASE_URL: 'https://github.com/office/program/releases/download/file-server-develop/release.json',
      RELEASE_SOURCE_TOKEN: TOKEN,
      WORKOS_REDIRECT_URI: `${OWN}/api/auth/callback`,
    } as unknown as NodeJS.ProcessEnv
    const source = { env, keys, fetcher }
    expect((await offeredUpdate('0.1.0.1', source))?.url).toBe(`${OWN}/api/releases/file-server/release.json`)
    expect(await (await releaseDownload('file-server', 'file-server', {}, source)).text()).toBe(PROGRAM)
  })
})
