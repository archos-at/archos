import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@/test-utils'
import { registerWorker } from '@/lib/push/browser'
import { refreshRegisteredDevice } from '../hooks/use-push-notifications'
import { PushLifecycle } from './push-lifecycle'

const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('@/lib/push/browser', () => ({ registerWorker: vi.fn(async () => null) }))
vi.mock('../hooks/use-push-notifications', () => ({ refreshRegisteredDevice: vi.fn(async () => undefined) }))

type WorkerMessage = { data: unknown }

describe('the page follows a tap the worker sends it', () => {
  let onMessage: ((event: WorkerMessage) => void) | undefined

  beforeEach(() => {
    onMessage = undefined
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        addEventListener: (_type: string, listener: (event: WorkerMessage) => void) => {
          onMessage = listener
        },
        removeEventListener: vi.fn(),
      },
    })
  })

  afterEach(() => {
    router.push.mockClear()
  })

  it('registers the worker for the page without a connection even where notifications are off', async () => {
    vi.mocked(registerWorker).mockResolvedValueOnce({} as ServiceWorkerRegistration)
    await act(async () => void render(<PushLifecycle enabled={false} />))
    expect(registerWorker).toHaveBeenCalled()
    expect(refreshRegisteredDevice).not.toHaveBeenCalled()
  })

  it('routes to the address the worker sends', () => {
    render(<PushLifecycle enabled />)
    act(() => onMessage?.({ data: { type: 'navigate', url: '/app/inbox?x=1' } }))
    expect(router.push).toHaveBeenCalledWith('/app/inbox?x=1')
  })

  it.each([
    ['an absolute address', 'https://evil.example/'],
    ['a protocol-relative address', '//evil.example/x'],
    ['no address', undefined],
  ])('does not follow %s', (_label, url) => {
    render(<PushLifecycle enabled />)
    act(() => onMessage?.({ data: { type: 'navigate', url } }))
    expect(router.push).not.toHaveBeenCalled()
  })
})
