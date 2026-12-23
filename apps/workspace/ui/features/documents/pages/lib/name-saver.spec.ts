import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NAME_AFTER_MS, NameSaver } from './name-saver'

function naming(name = 'Unbenannte Seite') {
  const answers: { name: string; give: (given?: string) => Promise<unknown>; fail: () => Promise<unknown> }[] = []
  const parts = {
    save: vi.fn(
      (asked: string) =>
        new Promise<string>((done, refuse) => {
          answers.push({
            name: asked,
            give: (given = asked) => (done(given), vi.advanceTimersByTimeAsync(0)),
            fail: () => (refuse(new Error('offline')), vi.advanceTimersByTimeAsync(0)),
          })
        })
    ),
    onNamed: vi.fn(),
    onFailed: vi.fn(),
    onState: vi.fn(),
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
    expect(parts.onState).toHaveBeenLastCalledWith(false)
    await vi.advanceTimersByTimeAsync(NAME_AFTER_MS)
    expect(sent()).toEqual(['Besprechung'])
    expect(parts.onState).toHaveBeenLastCalledWith(false)
    await answers[0]?.give()
    expect(parts.onNamed.mock.calls).toEqual([['Besprechung']])
    expect(parts.onState).toHaveBeenLastCalledWith(true)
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
    expect(parts.onState).toHaveBeenLastCalledWith(true)
  })

  it('says that it failed, stays unsaved and tries again on the next occasion', async () => {
    const { saver, parts, answers, sent } = naming()
    saver.type('Dach')
    void saver.flush()
    await answers[0]?.fail()
    expect(parts.onFailed).toHaveBeenCalledOnce()
    expect(parts.onState).toHaveBeenLastCalledWith(false)
    expect(saver.name).toBe('Dach')
    void saver.flush()
    await vi.advanceTimersByTimeAsync(0)
    expect(sent()).toEqual(['Dach', 'Dach'])
  })
})
