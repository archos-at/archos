import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { noteNavigationStart } from '@/shared/utils/settle-address'
import { afterLayerSteps, openLayer, watchLayerSteps } from './layer-steps'

type Listener = (event: { navigationType: string; from: { index: number } }) => void

/** A browser's history as the Navigation API shows it: every step has a key that stays its own. */
function browser() {
  let made = 0
  let steps = [{ key: 'before' }, { key: 'chat' }]
  let index = 1
  const listeners = new Set<Listener>()
  const go = (by: number): void => {
    const from = index
    index = Math.min(Math.max(index + by, 0), steps.length - 1)
    if (index !== from) for (const listener of [...listeners]) listener({ navigationType: 'traverse', from: { index: from } })
  }
  const push = (key = `step-${(made += 1)}`): void => {
    steps = [...steps.slice(0, index + 1), { key }]
    index = steps.length - 1
  }
  vi.stubGlobal('navigation', {
    get currentEntry() {
      return { key: steps[index]?.key, index }
    },
    get canGoForward() {
      return index < steps.length - 1
    },
    entries: () => steps,
    addEventListener: (_type: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_type: string, listener: Listener) => listeners.delete(listener),
  })
  vi.spyOn(window.history, 'pushState').mockImplementation(() => push())
  vi.spyOn(window.history, 'go').mockImplementation((by) => go(by ?? 0))
  vi.spyOn(window.history, 'back').mockImplementation(() => go(-1))
  vi.spyOn(window.history, 'forward').mockImplementation(() => go(1))
  return { at: () => steps[index]?.key, press: () => go(-1), forward: () => go(1), visit: push, length: () => steps.length }
}

function layer(answers = true) {
  let done = (): void => {}
  const close = vi.fn((): boolean => {
    if (answers) done()
    return answers
  })
  done = openLayer(close)
  return { close, closeByHand: () => done() }
}

const settled = () => vi.advanceTimersByTimeAsync(1)

describe('Back on a phone with layers over the page', () => {
  let shown: ReturnType<typeof browser>
  let stop: () => void

  beforeEach(() => {
    vi.useFakeTimers()
    window.sessionStorage.clear()
    noteNavigationStart('/', 'replace')
    shown = browser()
    stop = watchLayerSteps()
  })
  afterEach(async () => {
    while (shown.at() !== 'before') shown.press()
    await settled()
    stop()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('closes the layer and stays on the page; the next press leaves it', async () => {
    const source = layer()
    shown.press()
    await settled()
    expect(source.close).toHaveBeenCalledTimes(1)
    expect(shown.at()).toBe('chat')
    shown.press()
    expect(shown.at()).toBe('before')
  })

  it('closes two layers one at a time, the last opened first', async () => {
    const list = layer()
    const document = layer()
    shown.press()
    await settled()
    expect([document.close, list.close].map((close) => close.mock.calls.length)).toEqual([1, 0])
    shown.press()
    await settled()
    expect(list.close).toHaveBeenCalledTimes(1)
    expect(shown.at()).toBe('chat')
  })

  it('takes the step out again when the layer is closed by hand, and Forward then reopens nothing', async () => {
    const source = layer()
    source.closeByHand()
    await settled()
    expect(shown.at()).toBe('chat')
    shown.forward()
    expect(shown.at()).toBe('chat')
    expect(source.close).not.toHaveBeenCalled()
  })

  it('needs one press where one layer gave way to another', async () => {
    const peek = layer()
    peek.closeByHand()
    const document = layer()
    await settled()
    shown.press()
    await settled()
    expect(document.close).toHaveBeenCalledTimes(1)
    expect(shown.at()).toBe('chat')
  })

  it('steps over what a reload left behind', async () => {
    const before = layer()
    stop()
    vi.resetModules()
    const reloaded = await import('./layer-steps')
    stop = reloaded.watchLayerSteps()
    expect(shown.at()).toBe('chat')
    before.closeByHand()
  })

  it('leaves a followed link alone, and Back from there lands on the page without the layer', async () => {
    const menu = layer()
    menu.closeByHand()
    await Promise.resolve()
    noteNavigationStart('/elsewhere', 'push')
    await settled()
    shown.visit('elsewhere')
    expect(shown.at()).toBe('elsewhere')
    shown.press()
    expect(shown.at()).toBe('chat')
  })

  /** What `useBackCloses` does when the page under an open menu changes: the new page gets a step of its own. */
  const menuOverNextPage = async () => {
    const overFirst = layer()
    shown.visit('other-side')
    overFirst.closeByHand()
    const menu = layer()
    await settled()
    return menu
  }

  it('closes a menu that stayed open over the next page, on that page', async () => {
    const menu = await menuOverNextPage()
    shown.press()
    await settled()
    expect(menu.close).toHaveBeenCalledTimes(1)
    expect(shown.at()).toBe('other-side')
    shown.press()
    expect(shown.at()).toBe('chat')
  })

  it('stays on the next page when that menu is closed by hand', async () => {
    const menu = await menuOverNextPage()
    menu.closeByHand()
    await settled()
    expect(shown.at()).toBe('other-side')
  })

  it('writes an address once the layer’s step is gone, so it lands on the page’s own', async () => {
    const card = layer()
    const writtenOn = vi.fn(() => void written.push(shown.at()))
    const written: (string | undefined)[] = []
    card.closeByHand()
    afterLayerSteps(writtenOn)
    expect(writtenOn).not.toHaveBeenCalled()
    await settled()
    expect(written).toEqual(['chat'])
  })

  it('holds an address back while the layer stands, and drops one that was called off', async () => {
    const card = layer()
    const dropped = vi.fn()
    const kept = vi.fn()
    afterLayerSteps(dropped)()
    afterLayerSteps(kept)
    await settled()
    expect(kept).not.toHaveBeenCalled()
    shown.press()
    await settled()
    expect(card.close).toHaveBeenCalledTimes(1)
    expect([dropped.mock.calls.length, kept.mock.calls.length]).toEqual([0, 1])
  })

  it('keeps the step while a layer asks about unsent text, however often Back is pressed', async () => {
    const form = layer(false)
    for (const presses of [1, 2]) {
      shown.press()
      await settled()
      expect(form.close).toHaveBeenCalledTimes(presses)
      expect(shown.at()).not.toBe('chat')
    }
    form.closeByHand()
    await settled()
    expect(shown.at()).toBe('chat')
  })
})
