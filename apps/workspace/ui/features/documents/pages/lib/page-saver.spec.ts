import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PageRequestError } from './page-client'
import { KEEP_AFTER_MS, PageSaver, SAVE_AFTER_MS, SAVE_AT_LATEST_MS, textAsLeft, type SavingState, type UnsentText } from './page-saver'

function setup() {
  const server = { markdown: 'a', contentHash: 'h0' }
  const page = { text: 'a' }
  const states: SavingState[] = []
  let count = 0
  const save = vi.fn(async (markdown: string, ifMatch: string) => {
    if (ifMatch !== server.contentHash) throw new PageRequestError(409, 'CONFLICT', 'changed', { reason: 'page_changed', ...server, standing: 'typing' })
    count += 1
    Object.assign(server, { markdown, contentHash: `h${count}` })
    return { id: 'd', contentHash: server.contentHash, standing: 'typing' as const, held: [], draftVersionId: null, editedAt: null, editedBy: null }
  })
  const mergeIn = vi.fn((base: string, theirs: string) => {
    page.text = page.text === base ? theirs : `${page.text}+${theirs}`
  })
  const load = vi.fn(async () => ({ ...server }))
  const kept: { unsent: UnsentText | null } = { unsent: null }
  const saver = new PageSaver({ ...server }, { read: () => page.text, mergeIn }, { save, load, onState: (state) => states.push(state), keep: (unsent) => void (kept.unsent = unsent) })
  const type = (text: string) => {
    page.text = text
    saver.changed()
  }
  return { server, page, states, save, mergeIn, load, saver, type, kept }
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
    await saver.left()
    expect(server.markdown).toBe('letzte Worte')
  })

  it('merges and saves at once when somebody waits for it', async () => {
    const { page, saver, server } = setup()
    Object.assign(server, { markdown: 'b', contentHash: 'other' })
    page.text = 'mine'
    await saver.flush()
    expect(server.markdown).toBe('mine+b')
  })

  it('goes on sending after the page is closed, until the server has it', async () => {
    const { type, saver, server, save, kept } = setup()
    save.mockRejectedValueOnce(new TypeError('network')).mockRejectedValueOnce(new PageRequestError(503, 'DOWN', 'down'))
    type('letzte Worte')
    await saver.left()
    expect(server.markdown).toBe('a')
    expect(kept.unsent?.markdown).toBe('letzte Worte')
    await vi.advanceTimersByTimeAsync(2_000 + 5_000)
    expect(server.markdown).toBe('letzte Worte')
    expect(kept.unsent).toBeNull()
  })

  it('takes a colleague’s save in without the editor when the page is closed meanwhile', async () => {
    const { type, saver, server, mergeIn } = setup()
    Object.assign(server, { markdown: 'a\n\nihres\n', contentHash: 'other' })
    type('a und letzte Worte\n')
    await saver.left()
    expect(server.markdown).toBe('a und letzte Worte\n\nihres\n')
    expect(mergeIn).not.toHaveBeenCalled()
  })

  it('keeps on this device what is typed until the server has it', async () => {
    const { type, kept, server } = setup()
    type('ab')
    await vi.advanceTimersByTimeAsync(KEEP_AFTER_MS)
    expect(kept.unsent).toEqual({ base: { markdown: 'a', contentHash: 'h0' }, markdown: 'ab', sent: null })
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS)
    expect(server.markdown).toBe('ab')
    expect(kept.unsent).toBeNull()
  })

  it('says it is not saved from the first letter, also where that stood there before the saver', async () => {
    const { states, saver, server } = setup()
    saver.writtenIn({ read: () => 'a und mehr', mergeIn: () => undefined }, 'a')
    expect(states).toEqual(['unsaved'])
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS)
    expect(server.markdown).toBe('a und mehr')
    expect(states.at(-1)).toBe('saved')
  })

  it('does not merge an older text in when it was asked for before a save', async () => {
    const { type, saver, load, page, server } = setup()
    let answer = (): void => undefined
    const older = { ...server }
    load.mockImplementationOnce(() => new Promise((done) => (answer = () => done(older))))
    const refreshed = saver.refresh()
    type('ab')
    await saver.flush()
    answer()
    await refreshed
    expect(page.text).toBe('ab')
    expect(load).toHaveBeenCalledTimes(2)
    expect(server.markdown).toBe('ab')
  })

  it('takes a text that arrived without an answer for its own', async () => {
    const { type, save, saver, server, mergeIn } = setup()
    save.mockImplementationOnce(async (markdown) => {
      Object.assign(server, { markdown, contentHash: 'landed' })
      throw new TypeError('network')
    })
    type('a Roh')
    await saver.flush()
    type('a Rohbau')
    await saver.flush()
    expect(mergeIn).toHaveBeenCalledWith('a Roh', 'a Roh')
  })

  it('waits as long as the server asks', async () => {
    const { type, save, server } = setup()
    save.mockRejectedValueOnce(new PageRequestError(429, 'SLOW', 'slow', undefined, 20))
    type('ab')
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS + 19_000)
    expect(server.markdown).toBe('a')
    await vi.advanceTimersByTimeAsync(2_000)
    expect(server.markdown).toBe('ab')
  })
})

describe('a text nobody has open', () => {
  it('takes in what others wrote', async () => {
    const text = textAsLeft('Dach neu\n')
    await text.mergeIn('Dach\n', 'Dach\n\nKran\n')
    expect(text.read()).toBe('Dach neu\n\nKran\n')
  })
})
