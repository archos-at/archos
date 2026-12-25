/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LISTING_RULES_VERSION, type RegistryChange } from './listing'
import { publicSources, type PublicSources } from './public-sources.fixtures'
import type { ReadingState } from './repository'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const ago = (ms: number): Date => new Date(Date.now() - ms)

let sources: PublicSources
let kept: Map<string, string>
let state: ReadingState
let ranked: ReadonlyMap<string, number>

vi.mock('node:timers/promises', () => ({ setTimeout: async () => undefined }))
vi.mock('../outbound', () => ({ openOutbound: () => sources }))
vi.mock('./repository', () => ({
  selectReading: async () => state,
  saveReading: async (progress: Partial<ReadingState>) => {
    state = { ...state, ...progress }
  },
  storeChanges: async (changes: RegistryChange[]) => {
    for (const { id, listing } of changes) {
      if (listing) kept.set(id, listing.domain)
      else kept.delete(id)
    }
    return []
  },
  selectDomains: async () => new Set(kept.values()),
  storeRanking: async (ranks: ReadonlyMap<string, number>) => {
    ranked = ranks
  },
}))

const { readDirectorySources } = await import('./reading')

const ONE_PAGE = { readFor: 0 }
const server = (name: string) => ({ name: `com.${name}/mcp` })
const registryRequests = () => sources.asked.filter(({ hostname }) => hostname.startsWith('registry.'))
const downloads = () => sources.asked.length - registryRequests().length

beforeEach(() => {
  sources = publicSources({ servers: ['a', 'b', 'c', 'd', 'e'].map(server), ranking: ['google.com', 'c.com', 'elsewhere.org', 'a.com'] })
  kept = new Map()
  ranked = new Map()
  state = { cursor: null, passStartedAt: null, passFinishedAt: null, changesReadUntil: null, listingRules: null, rankingTriedAt: null, rankingReadAt: null }
})

describe('reading the public registry', () => {
  it('goes on in the next run where the last one stopped', async () => {
    expect(await readDirectorySources(ONE_PAGE)).toMatchObject({ pages: 1, listed: 2, passFinished: false })
    const { passStartedAt } = state
    expect(state).toMatchObject({ cursor: 'com.b/mcp', passFinishedAt: null, changesReadUntil: null })

    await readDirectorySources(ONE_PAGE)
    expect(state).toMatchObject({ cursor: 'com.d/mcp', passStartedAt })

    expect(await readDirectorySources(ONE_PAGE)).toMatchObject({ pages: 1, passFinished: true })
    expect([...kept.keys()]).toEqual(['com.a/mcp', 'com.b/mcp', 'com.c/mcp', 'com.d/mcp', 'com.e/mcp'])
    expect(state).toMatchObject({ cursor: null, passStartedAt: null, changesReadUntil: passStartedAt })
    expect(state.passFinishedAt).not.toBeNull()
  })

  it('reads only what changed after a whole pass, a little further back than it has to', async () => {
    await readDirectorySources()
    const readUntil = state.changesReadUntil as Date
    sources.servers = [{ ...server('a'), status: 'deleted' }, { ...server('b'), updatedAt: ago(DAY) }, server('f')]
    sources.asked.length = 0

    expect(await readDirectorySources()).toMatchObject({ pages: 1, listed: 1, dropped: 1, passFinished: true })
    const since = new Date(registryRequests()[0].searchParams.get('updated_since') ?? '')
    expect(readUntil.getTime() - since.getTime()).toBe(10 * MINUTE)
    expect([...kept.keys()]).toEqual(['com.b/mcp', 'com.c/mcp', 'com.d/mcp', 'com.e/mcp', 'com.f/mcp'])
  })

  it.each([
    ['a whole pass', undefined],
    ['the first pages', 0],
  ])('reads every server again, the withdrawn ones too, when the rules changed after %s', async (_, readFor) => {
    await readDirectorySources({ readFor })
    const before = { ...state, listingRules: LISTING_RULES_VERSION - 1 }
    state = before
    const long = ago(900 * DAY)
    sources.servers = [{ ...server('a'), status: 'deleted', updatedAt: long }, ...['b', 'c', 'd', 'e'].map((name) => ({ ...server(name), updatedAt: long }))]
    kept.set('com.b/mcp', 'read-under-the-old-rules.com')
    const heldBefore = [...kept.keys()]
    sources.asked.length = 0

    expect(await readDirectorySources(ONE_PAGE)).toMatchObject({ pages: 1, passFinished: false })
    expect([...kept.keys()]).toEqual(heldBefore.filter((id) => id !== 'com.a/mcp'))
    expect(state).toMatchObject({ passFinishedAt: before.passFinishedAt, rankingReadAt: before.rankingReadAt, listingRules: LISTING_RULES_VERSION })
    await readDirectorySources(ONE_PAGE)
    expect(await readDirectorySources(ONE_PAGE)).toMatchObject({ pages: 1, passFinished: true })
    expect([...kept]).toEqual(['b', 'c', 'd', 'e'].map((name) => [`com.${name}/mcp`, `${name}.com`]))

    sources.asked.length = 0
    expect(await readDirectorySources()).toMatchObject({ pages: 1, listed: 0, dropped: 0 })
  })

  it('asks a page again that did not come', async () => {
    sources.refusals = [502, 429]
    expect(await readDirectorySources(ONE_PAGE)).toMatchObject({ pages: 1, listed: 2 })
    expect(registryRequests()).toHaveLength(3)
  })

  it('keeps what it has when the registry stays away, and goes on from there', async () => {
    await readDirectorySources(ONE_PAGE)
    const before = { kept: new Map(kept), state: { ...state } }
    sources.refusals = [500, 500, 500]
    await expect(readDirectorySources()).rejects.toThrow('The registry answered 500')
    expect({ kept, state }).toEqual(before)
    expect(await readDirectorySources()).toMatchObject({ pages: 2, passFinished: true })
  })

  it('starts a pass over whose place the registry no longer takes', async () => {
    await readDirectorySources(ONE_PAGE)
    sources.refusals = [400]
    await expect(readDirectorySources()).rejects.toThrow('The registry answered 400')
    expect(state).toMatchObject({ cursor: null, passStartedAt: null })
    expect(kept.size).toBe(2)
  })

  it('tells the registry nothing but what it wants to read', async () => {
    const asked = vi.spyOn(sources, 'fetch')
    await readDirectorySources()
    for (const [, init] of asked.mock.calls) {
      expect(Object.keys(init?.headers ?? {}).toSorted()).toEqual(['accept', 'user-agent'])
      expect(new Headers(init?.headers).get('user-agent')).toBe('connector-directory')
    }
    expect([...registryRequests()[0].searchParams.keys()].toSorted()).toEqual(['limit', 'version'])
  })
})

describe('reading the ranking of websites', () => {
  it('keeps the ranks of the listed domains alone, once a pass is through', async () => {
    await readDirectorySources(ONE_PAGE)
    expect(downloads()).toBe(0)
    expect(await readDirectorySources()).toMatchObject({ passFinished: true, ranked: 2 })
    expect(ranked).toEqual(new Map([['c.com', 2], ['a.com', 4]]))
  })

  it('is due again after a week', async () => {
    await readDirectorySources()
    expect(await readDirectorySources()).toMatchObject({ ranked: null })
    expect(downloads()).toBe(1)
    state = { ...state, rankingTriedAt: ago(8 * DAY), rankingReadAt: ago(8 * DAY) }
    expect(await readDirectorySources()).toMatchObject({ ranked: 2 })
  })

  it('leaves the old ranks when it fails, and is not asked for again the same day', async () => {
    sources.rankingIsDown = true
    await expect(readDirectorySources()).rejects.toThrow('The ranking answered 503')
    expect(ranked.size).toBe(0)
    sources.rankingIsDown = false
    expect(await readDirectorySources()).toMatchObject({ ranked: null })
    state = { ...state, rankingTriedAt: ago(DAY) }
    expect(await readDirectorySources()).toMatchObject({ ranked: 2 })
  })

  it('is refused when it holds none of the listed domains', async () => {
    sources.ranking = ['elsewhere.org']
    await expect(readDirectorySources()).rejects.toThrow('holds no domain of the directory')
    expect(ranked.size).toBe(0)
  })

  it('still comes when the registry fails after a whole pass', async () => {
    await readDirectorySources()
    state = { ...state, rankingTriedAt: ago(8 * DAY), rankingReadAt: ago(8 * DAY) }
    ranked = new Map()
    sources.refusals = [404]
    await expect(readDirectorySources()).rejects.toThrow('The registry answered 404')
    expect(ranked.size).toBe(2)
  })
})
