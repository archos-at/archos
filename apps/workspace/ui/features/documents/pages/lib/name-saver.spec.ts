import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NameSaver } from './name-saver'
import { SAVE_AFTER_MS } from './page-saver'

function naming(name = 'Unbenannte Seite') {
  const answers: { name: string; leaving: boolean; done: () => void; fail: () => void }[] = []
  const parts = {
    save: vi.fn((next: string, { leaving }: { leaving: boolean }) => new Promise<void>((done, fail) => answers.push({ name: next, leaving, done, fail: () => fail(new Error('offline')) }))),
    onSaved: vi.fn(),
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
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS)
    expect(sent()).toEqual(['Besprechung'])
    expect(parts.onState).toHaveBeenLastCalledWith(false)
    answers[0]?.done()
    await vi.advanceTimersByTimeAsync(0)
    expect(parts.onSaved.mock.calls).toEqual([['Besprechung']])
    expect(parts.onState).toHaveBeenLastCalledWith(true)
  })

  it('goes out at once, able to outlive the tab, when somebody leaves', () => {
    const { saver, answers } = naming()
    saver.type('Besprechung')
    void saver.flush({ leaving: true })
    expect(answers).toMatchObject([{ name: 'Besprechung', leaving: true }])
  })

  it('sends a later name after the one on its way, so the last one stays', async () => {
    const { saver, answers, sent } = naming()
    saver.type('Dach')
    void saver.flush()
    saver.type('Dachstuhl')
    void saver.flush()
    await vi.advanceTimersByTimeAsync(0)
    expect(sent()).toEqual(['Dach'])
    answers[0]?.done()
    await vi.advanceTimersByTimeAsync(0)
    expect(sent()).toEqual(['Dach', 'Dachstuhl'])
  })

  it('sends nothing for a name left empty or typed back to what it was', async () => {
    const { saver, parts, sent } = naming('Dach')
    saver.type('Dachs')
    saver.type('Dach')
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS)
    saver.type('  ')
    await saver.flush()
    expect(sent()).toEqual([])
    expect(parts.onState).toHaveBeenLastCalledWith(true)
  })

  it('says that it failed, stays unsaved and tries again on the next occasion', async () => {
    const { saver, parts, answers, sent } = naming()
    saver.type('Dach')
    void saver.flush()
    answers[0]?.fail()
    await vi.advanceTimersByTimeAsync(0)
    expect(parts.onFailed).toHaveBeenCalledOnce()
    expect(parts.onState).toHaveBeenLastCalledWith(false)
    void saver.flush()
    await vi.advanceTimersByTimeAsync(0)
    expect(sent()).toEqual(['Dach', 'Dach'])
  })
})
