import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FINISH_MAX_MS, MAX_LAG_MS, finishDuration } from '../lib/stream-pace'
import { ARRIVED_AT_MOUNT_CHARS, MAX_SETTLE_MS, usePacedText, type PacedText } from './use-paced-text'
import { STREAM_FRAMES } from '@/app/dev/_fixtures/stream-frames'

const TEXT = 'Ein zweiter Fluchtweg ist erforderlich, wenn das Fluchtniveau über 11 m liegt. '
const FINAL = `${TEXT}Ausnahmen regelt die OIB-RL 2 für Gebäude der Gebäudeklassen 1 und 2.`
const FRAME_MS = 16

const setVisibility = (state: DocumentVisibilityState) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('usePacedText', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'],
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    setVisibility('visible')
  })

  const render = (text: string, streaming: boolean) =>
    renderHook(({ text, streaming }) => usePacedText(text, streaming, true), {
      initialProps: { text, streaming },
    })

  const partway = () => {
    const hook = render(TEXT, true)
    act(() => vi.advanceTimersByTime(FRAME_MS * 4))
    expect(hook.result.current.text.length).toBeGreaterThan(0)
    expect(hook.result.current.text.length).toBeLessThan(TEXT.length)
    return hook
  }

  it('shows a finished answer whole and settled at once', () => {
    const { result } = render(TEXT, false)
    expect(result.current).toMatchObject({ text: TEXT, settled: true })
  })

  it('keeps the shown length through a rewrite instead of typing it out again', () => {
    const { result, rerender } = render(TEXT, true)
    act(() => vi.advanceTimersByTime(MAX_LAG_MS))
    const before = result.current.text.length
    const settled = TEXT.replace('zweiter', 'weiterer') + 'Ausnahmen regelt die OIB-RL 2. '
    rerender({ text: settled, streaming: true })
    expect(result.current.text.length).toBeGreaterThanOrEqual(before)
    expect(settled.startsWith(result.current.text)).toBe(true)
  })

  it('finishes the held-back words after the turn ends, and settles only when all are shown', () => {
    const { result, rerender } = partway()
    const at = result.current.text.length
    rerender({ text: FINAL, streaming: false })
    expect(result.current).toMatchObject({ text: FINAL.slice(0, at), settled: false })
    const seen: PacedText[] = []
    const duration = finishDuration(FINAL.length - at)
    for (let t = 0; t < duration + FRAME_MS * 2; t += FRAME_MS) {
      act(() => vi.advanceTimersByTime(FRAME_MS))
      seen.push(result.current)
    }
    const partial = seen.filter((s) => s.text.length > at && s.text.length < FINAL.length)
    expect(partial.length).toBeGreaterThan(1)
    for (const s of seen) expect(s.settled).toBe(s.text === FINAL)
    expect(result.current).toMatchObject({ text: FINAL, settled: true })
  })

  it('settles at once when the terminal does not continue what is shown', () => {
    const { result, rerender } = partway()
    const rewritten = FINAL.replace('Ein zweiter', 'Der zweite')
    rerender({ text: rewritten, streaming: false })
    expect(result.current).toMatchObject({ text: rewritten, settled: true })
  })

  it('settles at once when the terminal is shorter than what is shown', () => {
    const { result, rerender } = partway()
    rerender({ text: 'Ein', streaming: false })
    expect(result.current).toMatchObject({ text: 'Ein', settled: true })
  })

  it('settles at once on a hidden page, where no frame would come', () => {
    const { rerender, result } = partway()
    setVisibility('hidden')
    rerender({ text: FINAL, streaming: false })
    expect(result.current).toMatchObject({ text: FINAL, settled: true })
  })

  it('settles when the page is hidden during the finish', () => {
    const { rerender, result } = partway()
    rerender({ text: FINAL, streaming: false })
    act(() => vi.advanceTimersByTime(FRAME_MS))
    expect(result.current.settled).toBe(false)
    act(() => setVisibility('hidden'))
    expect(result.current).toMatchObject({ text: FINAL, settled: true })
  })

  it('settles on a timer when the frames stop', () => {
    const { rerender, result } = partway()
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0)
    rerender({ text: FINAL, streaming: false })
    act(() => vi.advanceTimersByTime(MAX_SETTLE_MS - FRAME_MS * 10))
    expect(result.current.settled).toBe(false)
    act(() => vi.advanceTimersByTime(FRAME_MS * 20))
    expect(result.current).toMatchObject({ text: FINAL, settled: true })
    raf.mockRestore()
  })

  it.each(Object.keys(STREAM_FRAMES) as (keyof typeof STREAM_FRAMES)[])(
    'never takes back text it showed over the recorded %s answer, and lands it whole',
    (name) => {
      const { frames } = STREAM_FRAMES[name]
      const { result, rerender } = render('', true)
      let text = ''
      let shown = 0
      let at = frames[0]!.t
      const step = (ms: number) => {
        for (let t = 0; t < ms; t += FRAME_MS) {
          act(() => vi.advanceTimersByTime(Math.min(FRAME_MS, ms - t)))
          const now = result.current.text.length
          expect(now).toBeGreaterThanOrEqual(Math.min(shown, text.length))
          expect(text.startsWith(result.current.text)).toBe(true)
          shown = now
        }
      }
      for (const frame of frames) {
        step(Math.max(0, (frame.t - at) * 1000))
        at = frame.t
        const done = frame.status === 'complete'
        if (done || frame.stream_replace) text = frame.content
        else text += frame.content
        rerender({ text, streaming: !done })
        expect(result.current.text.length).toBeGreaterThanOrEqual(Math.min(shown, text.length))
        shown = result.current.text.length
        expect(result.current.settled).toBe(done && result.current.text === text)
      }
      step(FINISH_MAX_MS + FRAME_MS)
      expect(result.current).toMatchObject({ text, settled: true })
    }
  )
})

describe('usePacedText after Stop', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'],
    })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const STREAMED = 'Ein zweiter Fluchtweg ist erforderlich, wenn das Fluchtniveau über 11 m liegt. '

  it('settles at what is shown and does not type out the held-back rest', () => {
    const { result, rerender } = renderHook(
      ({ text, streaming, stopped }) => usePacedText(text, streaming, true, stopped),
      { initialProps: { text: STREAMED, streaming: true, stopped: false } }
    )
    act(() => vi.advanceTimersByTime(16 * 4))
    const atStop = result.current.text
    expect(atStop.length).toBeGreaterThan(0)
    expect(atStop.length).toBeLessThan(STREAMED.length)

    rerender({ text: STREAMED, streaming: false, stopped: true })
    expect(result.current).toMatchObject({ text: atStop, settled: true })
    act(() => vi.advanceTimersByTime(MAX_SETTLE_MS))
    expect(result.current.text).toBe(atStop)
  })

  it("holds the shown text when the cancelled terminal brings the server's longer one", () => {
    const { result, rerender } = renderHook(
      ({ text, streaming, stopped }) => usePacedText(text, streaming, true, stopped),
      { initialProps: { text: STREAMED, streaming: true, stopped: false } }
    )
    act(() => vi.advanceTimersByTime(16 * 4))
    const atStop = result.current.text
    rerender({ text: STREAMED, streaming: false, stopped: true })
    rerender({ text: `${STREAMED}Und noch ein Satz, den niemand gesehen hat.`, streaming: false, stopped: true })
    expect(result.current.text).toBe(atStop)
  })

  it('shows a stopped answer that mounts finished whole', () => {
    const { result } = renderHook(() => usePacedText(STREAMED, false, true, true))
    expect(result.current).toMatchObject({ text: STREAMED, settled: true })
  })
})

describe('usePacedText, mounting mid-turn', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'],
    })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const SENTENCE = 'Ein zweiter Fluchtweg ist erforderlich, wenn das Fluchtniveau über 11 m liegt. '
  const LONG = SENTENCE.repeat(Math.ceil(2000 / SENTENCE.length))

  it('shows 2000 characters that had already arrived at once, and paces only the next delta', () => {
    expect(LONG.length).toBeGreaterThan(ARRIVED_AT_MOUNT_CHARS)
    const { result, rerender } = renderHook(({ text }) => usePacedText(text, true, true), {
      initialProps: { text: LONG },
    })
    expect(result.current).toMatchObject({ text: LONG, settled: false })

    rerender({ text: `${LONG}${SENTENCE}` })
    expect(result.current.text).toBe(LONG)
    act(() => vi.advanceTimersByTime(16 * 4))
    expect(result.current.text.length).toBeGreaterThan(LONG.length)
  })

  const SUMMARY = `${'Für ein konkretes Vorhaben ist zuerst der passende Teil zu bestimmen. '.repeat(5)}\n\n`

  it('keeps the shown prose when a head arrives in front of it after a mid-way mount', () => {
    const { result, rerender } = renderHook(
      ({ text, lead }) => usePacedText(text, true, true, false, 'headed-after', lead),
      { initialProps: { text: LONG, lead: 0 } }
    )
    expect(result.current.text).toBe(LONG)

    rerender({ text: `${SUMMARY}${LONG}`, lead: SUMMARY.length })
    expect(result.current.text).toBe(`${SUMMARY}${LONG}`)
  })

  it('shows what a remounted answer had on screen at once, however short', () => {
    const first = renderHook(() => usePacedText(SENTENCE, true, true, false, 'switched'))
    act(() => vi.advanceTimersByTime(16 * 4))
    first.unmount()

    const again = renderHook(() => usePacedText(SENTENCE, true, true, false, 'switched'))
    expect(again.result.current.text).toBe(SENTENCE)
  })
})
