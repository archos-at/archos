import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PageRequestError } from './page-client'
import { PageSaver, SAVE_AFTER_MS, SAVE_AT_LATEST_MS, type SavingState } from './page-saver'

function setup() {
  const server = { markdown: 'a', contentHash: 'h0' }
  const page = { text: 'a' }
  const states: SavingState[] = []
  let count = 0
  const save = vi.fn(async (markdown: string, ifMatch: string) => {
    if (ifMatch !== server.contentHash) throw new PageRequestError(409, 'CONFLICT', 'changed', { reason: 'page_changed', ...server, standing: 'typing' })
    count += 1
    Object.assign(server, { markdown, contentHash: `h${count}` })
    return { id: 'd', contentHash: server.contentHash, standing: 'typing' as const, held: [], draftVersionId: null }
  })
  const mergeIn = vi.fn((base: string, theirs: string) => {
    page.text = page.text === base ? theirs : `${page.text}+${theirs}`
  })
  const load = vi.fn(async () => ({ ...server }))
  const saver = new PageSaver({ ...server }, { read: () => page.text, mergeIn, save, load, onState: (state) => states.push(state), onSaved: () => undefined })
  const type = (text: string) => {
    page.text = text
    saver.changed()
  }
  return { server, page, states, save, mergeIn, load, saver, type }
}

describe('saving a page while someone types', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('saves once after a pause, and nothing when nothing changed', async () => {
    const { type, save, states, saver } = setup()
    type('ab')
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS - 100)
    type('abc')
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS)
    expect(save.mock.calls.map(([text]) => text)).toEqual(['abc'])
    expect(states.at(-1)).toBe('saved')
    await saver.flush()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('does not wait for a pause that never comes', async () => {
    const { type, save } = setup()
    for (let at = 0; at * 300 <= SAVE_AT_LATEST_MS; at += 1) {
      type(`text ${at}`)
      await vi.advanceTimersByTimeAsync(300)
    }
    expect(save).toHaveBeenCalled()
  })

  it('merges what others saved in between and saves again', async () => {
    const { type, save, server, page } = setup()
    Object.assign(server, { markdown: 'b', contentHash: 'other' })
    type('mine')
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS * 3)
    expect(page.text).toBe('mine+b')
    expect(server.markdown).toBe('mine+b')
    expect(save).toHaveBeenCalledTimes(2)
  })

  it('takes over what others wrote without saving it again', async () => {
    const { saver, server, page, save } = setup()
    Object.assign(server, { markdown: 'b', contentHash: 'other' })
    await saver.othersWrote('other')
    await vi.advanceTimersByTimeAsync(SAVE_AT_LATEST_MS)
    expect(page.text).toBe('b')
    expect(save).not.toHaveBeenCalled()
  })

  it('does not ask for its own save', async () => {
    const { type, saver, load } = setup()
    type('ab')
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS)
    await saver.othersWrote('h1')
    expect(load).not.toHaveBeenCalled()
  })

  it('tries again while the connection is gone, and stops when refused', async () => {
    const { type, save, states } = setup()
    save.mockRejectedValueOnce(new TypeError('network'))
    type('ab')
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS)
    expect(states.at(-1)).toBe('offline')
    await vi.advanceTimersByTimeAsync(2_000)
    expect(states.at(-1)).toBe('saved')

    save.mockRejectedValueOnce(new PageRequestError(403, 'FORBIDDEN', 'no'))
    type('abc')
    await vi.advanceTimersByTimeAsync(SAVE_AT_LATEST_MS * 10)
    expect(states.at(-1)).toBe('refused')
    expect(save).toHaveBeenCalledTimes(3)
  })

  it('sends what is left when the person leaves', async () => {
    const { type, saver, server } = setup()
    type('letzte Worte')
    await saver.stop()
    expect(server.markdown).toBe('letzte Worte')
  })
})
