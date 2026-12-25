/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConnectorIcon } from '../icon'
import type { EntryAtDomain } from './repository'

const ICON = { image: new Uint8Array([1]), type: 'image/png', version: 'v', namedByServer: false } as ConnectorIcon

const kept = new Map<string, ConnectorIcon | null>()
const reading = new Map<string, Promise<void>>()
const answers = new Map<string, (icon: ConnectorIcon | null) => void>()
const save = vi.fn(async ({ id }: EntryAtDomain, icon: ConnectorIcon | null) => void kept.set(id, icon))

vi.mock('@/lib/db/tenant-context', () => ({ withPlatformAccess: (_: string, run: () => unknown) => run() }))
vi.mock('../outbound', () => ({ openOutbound: () => ({ fetch: async () => new Response(), close: async () => undefined }) }))
vi.mock('../icon', async (original) => ({
  ...(await original<typeof import('../icon')>()),
  findIcon: (url: string) => new Promise((answer) => answers.set(url, answer)),
}))
vi.mock('./repository', () => ({
  saveDirectoryIcon: (entry: EntryAtDomain, icon: ConnectorIcon | null) => save(entry, icon),
  selectDirectoryIcon: async (id: string) => {
    const known = kept.get(id)
    const entry = { id, domain: `${id}.com`, url: `https://${id}` }
    await reading.get(id)
    return { entry, server: {}, lookedAt: known === undefined ? null : new Date(), picture: known ?? null }
  },
}))

const { directoryIcon } = await import('./icon-lookup')

const settled = () => new Promise((resolve) => setImmediate(resolve))
const ask = (id: string) => directoryIcon(id)

async function answerAll(icon: ConnectorIcon | null) {
  while (answers.size > 0) {
    for (const [url, answer] of answers) {
      answers.delete(url)
      answer(icon)
    }
    await settled()
  }
}

beforeEach(() => {
  kept.clear()
  answers.clear()
  reading.clear()
})

describe('looking for the pictures of listed services', () => {
  it('looks once however many ask, and keeps what it found', async () => {
    const asked = [ask('a'), ask('a')]
    await settled()
    expect([...answers.keys()]).toEqual(['https://a'])
    await answerAll(ICON)
    expect(await Promise.all(asked)).toEqual([ICON, ICON])
    expect(kept).toEqual(new Map([['a', ICON]]))
  })

  it('looks once when the second asker reads slowly and the first is done meanwhile', async () => {
    const first = ask('slow')
    let readOn = () => {}
    reading.set('slow', new Promise((go) => (readOn = go)))
    const second = ask('slow')
    await settled()
    await answerAll(ICON)
    expect(await first).toEqual(ICON)
    readOn()
    await settled()
    expect(answers.size).toBe(0)
    expect(await second).toEqual(ICON)
  })

  it('looks for eight at a time, lets the next wait their turn, and turns the rest away', async () => {
    const asked = Array.from({ length: 73 }, (_, at) => ask(`s${at}`).then(() => 'answered', (error: { status: number }) => error.status))
    await settled()
    expect(answers.size).toBe(8)
    await answerAll(null)
    const outcomes = await Promise.all(asked)
    expect(outcomes.filter((outcome) => outcome === 'answered')).toHaveLength(72)
    expect(outcomes[72]).toBe(503)
    expect(kept.size).toBe(72)
  })

  it('still answers when the service left the directory meanwhile', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    save.mockRejectedValueOnce(new Error('no such entry'))
    const asked = ask('gone')
    await settled()
    await answerAll(ICON)
    expect(await asked).toBe(ICON)
    expect(warned).toHaveBeenCalledOnce()
    warned.mockRestore()
  })
})
