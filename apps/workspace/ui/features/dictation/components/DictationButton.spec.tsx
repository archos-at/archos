import { act, fireEvent, render, screen, waitFor, within } from '@/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { MAX_DICTATION_SECONDS } from '@/lib/dictation/contract'
import { MICROPHONE_ANSWER_LIMIT_MS, STOP_LIMIT_MS } from '../lib/dictation-machine'
import { PART_MAX_MS } from '../lib/dictation-parts'
import { PERMISSION_QUERY_LIMIT_MS } from '../lib/recording-support'
import { DictationButton, DictationControl } from './DictationButton'
import { PRODUCT_NAME } from '@/lib/brand'

class FakeRecorder {
  static supported = ['audio/webm;codecs=opus', 'audio/webm']
  static isTypeSupported = (type: string) => FakeRecorder.supported.includes(type)
  static last: FakeRecorder | null = null
  static reportsStop = true
  static flushesOnStop = true
  static startedWith: unknown[] = []
  state: 'inactive' | 'recording' = 'inactive'
  mimeType: string
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null

  constructor(_stream: MediaStream, options: { mimeType: string }) {
    this.mimeType = options.mimeType
    FakeRecorder.last = this
  }

  start(...given: unknown[]) {
    FakeRecorder.startedWith = given
    this.state = 'recording'
  }

  slice(bytes: number) {
    this.ondataavailable?.({ data: new Blob([new Uint8Array(bytes)], { type: this.mimeType }) })
  }

  stop() {
    this.state = 'inactive'
    if (!FakeRecorder.flushesOnStop) return
    this.ondataavailable?.({ data: new Blob([new Uint8Array(2048)], { type: this.mimeType }) })
    if (FakeRecorder.reportsStop) this.onstop?.()
  }
}

const track = { stop: vi.fn() }
const stream = { getTracks: () => [track] } as unknown as MediaStream
const getUserMedia = vi.fn(async () => stream)
const fetchMock = vi.fn<typeof fetch>()

function installBrowser() {
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  Object.defineProperty(window.navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true })
  vi.stubGlobal('fetch', fetchMock)
}

function installMeter(level: number) {
  class FakeAudioContext {
    state = 'running'
    createAnalyser() {
      return {
        fftSize: 0,
        getFloatTimeDomainData: (samples: Float32Array) => samples.fill(level),
      }
    }
    createMediaStreamSource() {
      return { connect: () => {} }
    }
    resume() {
      return Promise.resolve()
    }
    close() {
      return Promise.resolve()
    }
  }
  vi.stubGlobal('AudioContext', FakeAudioContext)
}

function renderButton(extra: { onExplain?: (reason: string) => void } = {}) {
  const onTranscript = vi.fn()
  const onError = vi.fn()
  render(<DictationButton locale="de" onTranscript={onTranscript} onError={onError} {...extra} />)
  return { onTranscript, onError }
}

async function recordFor(ms: number) {
  fireEvent.click(await screen.findByTestId('dictation-button'))
  await screen.findByTestId('dictation-recording')
  await act(async () => {
    vi.advanceTimersByTime(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  FakeRecorder.supported = ['audio/webm;codecs=opus', 'audio/webm']
  FakeRecorder.reportsStop = true
  FakeRecorder.flushesOnStop = true
  FakeRecorder.startedWith = []
  track.stop.mockClear()
  getUserMedia.mockReset().mockResolvedValue(stream)
  fetchMock.mockReset()
  installBrowser()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window.navigator, 'permissions')
})

function pendingMicrophone() {
  let grant!: (granted: MediaStream) => void
  let refuse!: (error: unknown) => void
  getUserMedia.mockReturnValue(
    new Promise<MediaStream>((resolve, reject) => {
      grant = resolve
      refuse = reject
    }),
  )
  return { grant, refuse }
}

describe('DictationButton', () => {
  test('records, stops on the second press and hands back the transcript', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ text: 'Prüf das Stiegenhaus.' })))
    const { onTranscript, onError } = renderButton()

    await recordFor(2000)
    fireEvent.click(screen.getByTestId('dictation-recording'))

    await waitFor(() => expect(onTranscript).toHaveBeenCalledWith('Prüf das Stiegenhaus.'))
    expect(onError).not.toHaveBeenCalled()
    expect(track.stop).toHaveBeenCalled()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/dictation')
    const form = init?.body as FormData
    expect((form.get('audio') as File).type).toBe('audio/webm;codecs=opus')
    expect(form.get('locale')).toBe('de')
  })

  test(`stops by itself after ${MAX_DICTATION_SECONDS} seconds`, async () => {
    fetchMock.mockImplementation(async (_url, init) => {
      const previous = (init?.body as FormData).get('previous')
      return new Response(JSON.stringify({ text: previous ? `${previous} Lang.` : 'Lang.', transcript: 'Lang.' }))
    })
    const { onTranscript } = renderButton()

    await recordFor(MAX_DICTATION_SECONDS * 1000 + 50)

    const parts = Math.ceil((MAX_DICTATION_SECONDS * 1000) / PART_MAX_MS)
    await waitFor(() => expect(onTranscript).toHaveBeenCalledWith(Array(parts).fill('Lang.').join(' ')))
    expect(fetchMock).toHaveBeenCalledTimes(parts)
    expect(FakeRecorder.last?.state).toBe('inactive')
  })

  test('a long recording is transcribed while the member talks, and written up once, after the draft', async () => {
    fetchMock.mockImplementation(async (_url, init) => {
      const form = init?.body as FormData
      if (form.get('polish') === 'false') return new Response(JSON.stringify({ text: 'erster teil', transcript: 'erster teil' }))
      return new Response(JSON.stringify({ text: 'Erster Teil, zweiter Teil.', transcript: 'zweiter teil' }))
    })
    const onTranscript = vi.fn()
    render(
      <DictationButton locale="de" onTranscript={onTranscript} onError={vi.fn()} readContext={() => 'Kurz vorweg:'} />,
    )

    await recordFor(PART_MAX_MS + 100)

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(screen.getByTestId('dictation-recording')).toBeInTheDocument()
    const first = fetchMock.mock.calls[0][1]?.body as FormData
    expect(first.get('polish')).toBe('false')
    expect(first.get('context')).toBeNull()

    fireEvent.click(screen.getByTestId('dictation-recording'))

    await waitFor(() => expect(onTranscript).toHaveBeenCalledWith('Erster Teil, zweiter Teil.'))
    const second = fetchMock.mock.calls[1][1]?.body as FormData
    expect(second.get('part')).toBe('1')
    expect(second.get('polish')).toBeNull()
    expect(second.get('previous')).toBe('erster teil')
    expect(second.get('context')).toBe('Kurz vorweg:')
  })

  test('a silent recording is never sent and inserts nothing', async () => {
    installMeter(0.001)
    const { onTranscript, onError } = renderButton()

    await recordFor(3000)
    fireEvent.click(screen.getByTestId('dictation-recording'))

    await screen.findByTestId('dictation-button')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(onTranscript).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  test('speech above the silence floor is sent', async () => {
    installMeter(0.2)
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ text: 'Laut genug.' })))
    const { onTranscript } = renderButton()

    await recordFor(1500)
    fireEvent.click(screen.getByTestId('dictation-recording'))

    await waitFor(() => expect(onTranscript).toHaveBeenCalledWith('Laut genug.'))
  })

  test('a failed transcription is an inline error, never text', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 502 }))
    const { onTranscript, onError } = renderButton()

    await recordFor(1500)
    fireEvent.click(screen.getByTestId('dictation-recording'))

    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith('The recording could not be transcribed. Your message is unchanged.'),
    )
    expect(onTranscript).not.toHaveBeenCalled()
    await screen.findByTestId('dictation-button')
  })

  test('a refused microphone disables the button and says why', async () => {
    getUserMedia.mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
    const { onError } = renderButton()

    fireEvent.click(await screen.findByTestId('dictation-button'))

    await waitFor(() => expect(onError).toHaveBeenCalledWith('Microphone access was not allowed.'))
    const unavailable = await screen.findByTestId('dictation-unavailable')
    expect(unavailable.getAttribute('aria-disabled')).toBe('true')
    expect(unavailable.getAttribute('aria-label')).toMatch(/Microphone access is blocked/)
  })

  test('a browser with no usable audio format gets a disabled button with the reason', async () => {
    FakeRecorder.supported = []
    renderButton()

    const unavailable = await screen.findByTestId('dictation-unavailable')
    expect(unavailable.getAttribute('aria-disabled')).toBe('true')
    expect(unavailable.getAttribute('aria-label')).toMatch(
      new RegExp(`records no audio format ${PRODUCT_NAME} can transcribe`)
    )
  })

  test('pressing an unavailable microphone hands the reason to the composer, and records nothing', async () => {
    FakeRecorder.supported = []
    const onExplain = vi.fn()
    renderButton({ onExplain })

    fireEvent.click(await screen.findByTestId('dictation-unavailable'))

    expect(onExplain).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(String.raw`records no audio format ${PRODUCT_NAME} can transcribe`))
    )
    expect(getUserMedia).not.toHaveBeenCalled()
  })

  describe('a microphone that does not answer', () => {
    test('a second press gives up, and a late grant is released unused', async () => {
      const { grant } = pendingMicrophone()
      const { onError } = renderButton()

      fireEvent.click(await screen.findByTestId('dictation-button'))
      const waiting = await screen.findByRole('button', { name: /Waiting for the microphone/ })
      expect(waiting.getAttribute('aria-busy')).toBe('true')
      expect((waiting as HTMLButtonElement).disabled).toBe(false)

      fireEvent.click(waiting)
      await screen.findByRole('button', { name: 'Dictate' })
      expect(onError).not.toHaveBeenCalled()

      await act(async () => {
        grant(stream)
      })
      expect(track.stop).toHaveBeenCalled()
      expect(FakeRecorder.last?.state).not.toBe('recording')
      expect(screen.queryByTestId('dictation-recording')).toBeNull()
    })

    test('a refusal that lands after giving up says nothing', async () => {
      const { refuse } = pendingMicrophone()
      const { onError } = renderButton()

      fireEvent.click(await screen.findByTestId('dictation-button'))
      fireEvent.click(await screen.findByRole('button', { name: /Waiting for the microphone/ }))
      await act(async () => {
        refuse(new DOMException('denied', 'NotAllowedError'))
      })

      expect(onError).not.toHaveBeenCalled()
      await screen.findByRole('button', { name: 'Dictate' })
    })

    test('a read-only composer can still give up on it', async () => {
      pendingMicrophone()
      const view = render(<DictationButton locale="de" onTranscript={vi.fn()} onError={vi.fn()} />)

      fireEvent.click(await screen.findByTestId('dictation-button'))
      await screen.findByRole('button', { name: /Waiting for the microphone/ })
      view.rerender(<DictationButton locale="de" disabled onTranscript={vi.fn()} onError={vi.fn()} />)

      const waiting = screen.getByRole('button', { name: /Waiting for the microphone/ }) as HTMLButtonElement
      expect(waiting.disabled).toBe(false)
      fireEvent.click(waiting)
      const idle = (await screen.findByRole('button', { name: 'Dictate' })) as HTMLButtonElement
      expect(idle.disabled).toBe(true)
    })

    test('ends by itself after the answer limit and says the microphone did not answer', async () => {
      pendingMicrophone()
      const { onError } = renderButton()

      fireEvent.click(await screen.findByTestId('dictation-button'))
      await screen.findByRole('button', { name: /Waiting for the microphone/ })
      await act(async () => {
        vi.advanceTimersByTime(MICROPHONE_ANSWER_LIMIT_MS)
      })

      expect(onError).toHaveBeenCalledWith(expect.stringMatching(/^The microphone did not answer\./))
      await screen.findByRole('button', { name: 'Dictate' })
    })

    test('a refusal that lands after the button is gone says nothing', async () => {
      const { refuse } = pendingMicrophone()
      const onError = vi.fn()
      const view = render(<DictationButton locale="de" onTranscript={vi.fn()} onError={onError} />)

      fireEvent.click(await screen.findByTestId('dictation-button'))
      await screen.findByRole('button', { name: /Waiting for the microphone/ })
      view.unmount()
      await act(async () => {
        refuse(new DOMException('denied', 'NotAllowedError'))
      })

      expect(onError).not.toHaveBeenCalled()
    })
  })

  test('a permission query that never answers does not keep the button disabled', async () => {
    Object.defineProperty(window.navigator, 'permissions', {
      value: { query: () => new Promise(() => {}) },
      configurable: true,
    })
    renderButton()

    expect(screen.getByTestId('dictation-unavailable')).toBeTruthy()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PERMISSION_QUERY_LIMIT_MS)
    })

    expect(screen.queryByTestId('dictation-unavailable')).toBeNull()
    expect((screen.getByTestId('dictation-button') as HTMLButtonElement).disabled).toBe(false)
  })

  test('a recorder that never reports its stop is finished with what it captured', async () => {
    FakeRecorder.reportsStop = false
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ text: 'Trotzdem da.' })))
    const { onTranscript, onError } = renderButton()

    await recordFor(2000)
    fireEvent.click(screen.getByTestId('dictation-recording'))
    await act(async () => {
      vi.advanceTimersByTime(STOP_LIMIT_MS)
    })

    await waitFor(() => expect(onTranscript).toHaveBeenCalledWith('Trotzdem da.'))
    expect(onError).not.toHaveBeenCalled()
    expect(track.stop).toHaveBeenCalled()
    await screen.findByTestId('dictation-button')
  })

  test('a recorder that hung outright, on a recording the meter heard a voice in, says it could not be saved', async () => {
    FakeRecorder.reportsStop = false
    FakeRecorder.flushesOnStop = false
    installMeter(0.2)
    const { onTranscript, onError } = renderButton()

    await recordFor(2000)
    fireEvent.click(screen.getByTestId('dictation-recording'))
    await act(async () => {
      vi.advanceTimersByTime(STOP_LIMIT_MS)
    })

    await waitFor(() => expect(onError).toHaveBeenCalledWith('The recording could not be saved. Please dictate it again.'))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(onTranscript).not.toHaveBeenCalled()
    expect(track.stop).toHaveBeenCalled()
    await screen.findByTestId('dictation-button')
  })

  test('a recorder that hung outright over silence ends without a word', async () => {
    FakeRecorder.reportsStop = false
    FakeRecorder.flushesOnStop = false
    installMeter(0.001)
    const { onTranscript, onError } = renderButton()

    await recordFor(2000)
    fireEvent.click(screen.getByTestId('dictation-recording'))
    await act(async () => {
      vi.advanceTimersByTime(STOP_LIMIT_MS)
    })

    await screen.findByTestId('dictation-button')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(onTranscript).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  test('records in slices, so a recorder that hung outright still sends what it had handed over, as one file', async () => {
    FakeRecorder.reportsStop = false
    FakeRecorder.flushesOnStop = false
    installMeter(0.2)
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ text: 'Bis hierher.' })))
    const { onTranscript, onError } = renderButton()

    await recordFor(2000)
    expect(FakeRecorder.startedWith).toEqual([1000])
    FakeRecorder.last?.slice(700)
    FakeRecorder.last?.slice(300)
    fireEvent.click(screen.getByTestId('dictation-recording'))
    await act(async () => {
      vi.advanceTimersByTime(STOP_LIMIT_MS)
    })

    await waitFor(() => expect(onTranscript).toHaveBeenCalledWith('Bis hierher.'))
    expect(onError).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledOnce()
    const form = fetchMock.mock.calls[0][1]?.body as FormData
    const audio = form.get('audio') as File
    expect(audio.size).toBe(1000)
    expect(audio.type).toBe('audio/webm;codecs=opus')
  })

  test('does not slice a recording in a container the sliced file was never measured in', async () => {
    FakeRecorder.supported = ['audio/mp4']
    installMeter(0.2)
    renderButton()

    await recordFor(2000)
    expect(FakeRecorder.startedWith).toEqual([])
  })
})

describe('hold to talk and discard', () => {
  test('holding the button records, and letting go inserts', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ text: 'Prüf das Stiegenhaus.' })))
    const { onTranscript } = renderButton()

    fireEvent.pointerDown(await screen.findByTestId('dictation-button'), { button: 0 })
    await screen.findByTestId('dictation-recording')
    await act(async () => {
      vi.advanceTimersByTime(2000)
    })
    fireEvent.pointerUp(window)

    await waitFor(() => expect(onTranscript).toHaveBeenCalledWith('Prüf das Stiegenhaus.'))
  })

  test('a quick tap keeps recording until the next press', async () => {
    renderButton()

    const button = await screen.findByTestId('dictation-button')
    fireEvent.pointerDown(button, { button: 0 })
    fireEvent.pointerUp(window)
    await screen.findByTestId('dictation-recording')
    await act(async () => {
      vi.advanceTimersByTime(3000)
    })

    expect(screen.getByTestId('dictation-recording')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('Escape discards the recording without sending it', async () => {
    const { onTranscript, onError } = renderButton()

    await recordFor(2000)
    fireEvent.keyDown(window, { key: 'Escape' })

    await screen.findByTestId('dictation-button')
    expect(track.stop).toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(onTranscript).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })
})

describe('in a narrow composer', () => {
  const recording = (): HTMLElement => {
    render(
      <DictationControl
        state={{ phase: 'recording', elapsedSeconds: 5, levels: [0.4, 0.8, 0.2] }}
        locale="de"
        onToggle={() => {}}
      />
    )
    return screen.getByTestId('dictation-recording')
  }

  test('a recording with a mouse keeps the microphone\'s width: the wave folds under 28rem and the time under 24rem, so a row that just fit does not wrap', () => {
    const button = recording()
    expect(button).toHaveClass('@max-sm:min-w-[34px]', '@max-sm:px-0')
    const growth = [...button.querySelectorAll(':scope > span:not([data-testid])')]
    expect(growth).toHaveLength(2)
    const [wave, time] = growth
    expect(wave).toHaveClass('@max-md:hidden')
    expect(time).toHaveClass('@max-sm:hidden')
    expect(time).not.toHaveClass('@max-md:hidden')
  })

  test('where the time folds, the stop square carries the touch strip\'s pulsing dot, out of the flow, so it costs no width', () => {
    const dot = within(recording()).getByTestId('dictation-recording-dot')
    expect(dot).toHaveClass('absolute', 'hidden', '@max-sm:flex', 'pointer-coarse:hidden')
    expect(dot.querySelector('.animate-ping')).not.toBeNull()
  })
})
