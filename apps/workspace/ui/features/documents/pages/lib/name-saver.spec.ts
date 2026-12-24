import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NAME_AFTER_MS, NameSaver } from './name-saver'
import { PageRequestError } from './page-client'

function naming(name = 'Unbenannte Seite') {
  const answers: { name: string; give: (given?: string) => Promise<unknown>; fail: (error?: Error) => Promise<unknown> }[] = []
  const parts = {
    save: vi.fn(
      (asked: string) =>
        new Promise<string>((done, refuse) => {
          answers.push({
            name: asked,
            give: (given = asked) => (done(given), vi.advanceTimersByTimeAsync(0)),
            fail: (error: Error = new TypeError('network')) => (refuse(error), vi.advanceTimersByTimeAsync(0)),
          })
        })
    ),
    onNamed: vi.fn(),
    onFailed: vi.fn(),
    onState: vi.fn(),
    keep: vi.fn(),
    readAgain: vi.fn(),
  }
  return { saver: new NameSaver(name, parts), parts, answers, sent: () => answers.map((answer) => answer.name) }
}

describe('the name of a page', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('saves itself once the typing rests, one time for all the keys', async () => {
    const { saver, parts, answers, sent } = naming()
    for (const name of ['B', 'Be', 'Besprechung']) saver.type(name)
    expect(sent()).toEqual([])
    expect(parts.onState).toHaveBeenLastCalledWith('unsaved')
    await vi.advanceTimersByTimeAsync(NAME_AFTER_MS)
    expect(sent()).toEqual(['Besprechung'])
    expect(parts.onState).toHaveBeenLastCalledWith('unsaved')
    await answers[0]?.give()
    expect(parts.onNamed.mock.calls).toEqual([['Besprechung']])
    expect(parts.onState).toHaveBeenLastCalledWith('saved')
  })

  it('is what the server gave it when the one asked for was taken, and does not ask for that one again', async () => {
    const { saver, parts, answers, sent } = naming()
    saver.type('Besprechung')
    void saver.flush()
    expect(saver.name).toBe('Besprechung')
    await answers[0]?.give('Besprechung 2')
    expect(parts.onNamed.mock.calls).toEqual([['Besprechung 2']])
    for (const name of ['Besprechung', 'Besprechung 2']) {
      saver.type(name)
      await saver.flush()
      expect(saver.name).toBe('Besprechung 2')
    }
    expect(sent()).toEqual(['Besprechung'])
  })

  it('goes out at once when the tab closes, behind an older one still on its way, and not twice', () => {
    const { saver, sent } = naming()
    saver.type('Dach')
    void saver.flush()
    void saver.flush({ leaving: true })
    expect(sent()).toEqual(['Dach'])
    saver.type('Dachstuhl')
    void saver.flush({ leaving: true })
    expect(sent()).toEqual(['Dach', 'Dachstuhl'])
  })

  it('waits for the one on its way otherwise, so the last one stays', async () => {
    const { saver, answers, sent } = naming()
    saver.type('Dach')
    void saver.flush()
    saver.type('Dachstuhl')
    void saver.flush()
    await vi.advanceTimersByTimeAsync(0)
    expect(sent()).toEqual(['Dach'])
    await answers[0]?.give()
    expect(sent()).toEqual(['Dach', 'Dachstuhl'])
  })

  it('sends nothing for a name left empty or typed back to what it was', async () => {
    const { saver, parts, sent } = naming('Dach')
    saver.type('Dachs')
    saver.type('Dach')
    await vi.advanceTimersByTimeAsync(NAME_AFTER_MS)
    saver.type('  ')
    await saver.flush()
    expect(sent()).toEqual([])
    expect(parts.onState).toHaveBeenLastCalledWith('saved')
  })

  it('says that it was refused, stays unsaved and tries again on the next occasion', async () => {
    const { saver, parts, answers, sent } = naming()
    saver.type('Dach')
    void saver.flush()
    await answers[0]?.fail(new PageRequestError(403, 'FORBIDDEN', 'no'))
    expect(parts.onFailed).toHaveBeenCalledOnce()
    expect(parts.onState).toHaveBeenLastCalledWith('unsaved')
    expect(saver.name).toBe('Dach')
    void saver.flush()
    await vi.advanceTimersByTimeAsync(0)
    expect(sent()).toEqual(['Dach', 'Dach'])
  })

  it('is sent again by itself while the connection is gone, and kept on this device until then', async () => {
    const { saver, parts, answers, sent } = naming()
    saver.type('Dach')
    expect(parts.keep).toHaveBeenLastCalledWith('Dach')
    void saver.flush()
    await answers[0]?.fail()
    expect(parts.onState).toHaveBeenLastCalledWith('offline')
    expect(parts.onFailed).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(sent()).toEqual(['Dach', 'Dach'])
    await answers[1]?.give()
    expect(parts.onState).toHaveBeenLastCalledWith('saved')
    expect(parts.keep).toHaveBeenLastCalledWith(null)
  })

  it('is taken over when somebody else renames the page, but not while one is being typed', async () => {
    const { saver, parts, sent } = naming('Dach')
    saver.isNamed('Dachstuhl', { readAt: performance.now() + 1 })
    expect(saver.name).toBe('Dachstuhl')
    expect(parts.onNamed).toHaveBeenLastCalledWith('Dachstuhl')
    saver.type('Dachstuhl alt')
    saver.isNamed('Kran', { readAt: performance.now() + 1 })
    expect(saver.name).toBe('Dachstuhl alt')
    saver.isNamed('Lift')
    expect(saver.name).toBe('Lift')
    await vi.advanceTimersByTimeAsync(NAME_AFTER_MS)
    expect(sent()).toEqual([])
  })

  it('is read again when a colleague gave another one while it was on its way', async () => {
    const { saver, parts, answers } = naming('Dach')
    saver.type('Dach Nord')
    void saver.flush()
    saver.isNamed('Neues Dach', { readAt: performance.now() })
    expect(parts.readAgain).not.toHaveBeenCalled()
    await answers[0]?.give()
    expect(parts.readAgain).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(10)
    saver.isNamed('Neues Dach', { readAt: performance.now() })
    expect(saver.name).toBe('Neues Dach')
    expect(parts.readAgain).toHaveBeenCalledOnce()
  })

  it('is read again when a colleague gave another one and the typing was taken back', async () => {
    const { saver, parts } = naming('Dach')
    saver.type('Dach Nord')
    saver.isNamed('Neues Dach', { readAt: performance.now() + 1 })
    saver.type('Dach')
    await vi.advanceTimersByTimeAsync(NAME_AFTER_MS)
    expect(parts.readAgain).toHaveBeenCalledOnce()
  })

  it('is not read again for the news of itself', async () => {
    const { saver, parts, answers } = naming('Dach')
    saver.type('Dach Nord')
    void saver.flush()
    saver.isNamed('Dach Nord', { readAt: performance.now() })
    await answers[0]?.give()
    expect(parts.readAgain).not.toHaveBeenCalled()
  })

  it('is not taken back by an answer older than the last rename', async () => {
    const { saver, answers } = naming('Dach')
    const askedAt = performance.now()
    await vi.advanceTimersByTimeAsync(10)
    saver.type('Dachstuhl')
    void saver.flush()
    await answers[0]?.give()
    saver.isNamed('Dach', { readAt: askedAt })
    expect(saver.name).toBe('Dachstuhl')
  })
})
