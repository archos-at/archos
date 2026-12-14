import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FollowUpsRail } from './FollowUpsRail'

const setComposerPrefill = vi.fn()
const mockStoreState = () => ({ setComposerPrefill })

vi.mock('@/features/chat/store', () => {
  const useChatStore = (selector: (s: ReturnType<typeof mockStoreState>) => unknown) =>
    selector(mockStoreState())
  useChatStore.getState = () => mockStoreState()
  return { useChatStore }
})

const items = [
  { question: 'Wie wird das Fluchtniveau genau gemessen?', hint: 'Messpunkt und Bezugsebene' },
  { question: 'Was wäre bei Gebäudeklasse 5 anders?' },
]

describe('FollowUpsRail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, status: 200, json: async () => ({}) })))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('fills the composer and does nothing else', () => {
    render(<FollowUpsRail items={items} />)

    return userEvent.click(screen.getByRole('button', { name: items[0].question })).then(() => {
      expect(setComposerPrefill).toHaveBeenCalledWith(items[0].question)
      expect(fetch).not.toHaveBeenCalled()
    })
  })
})

describe('FollowUpsRail — the Aktenvermerk offer', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, status: 200, json: async () => ({}) })))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('fills the composer with the ASK, not with its own label, and writes nothing', async () => {
    render(<FollowUpsRail items={[]} offerFileNote />)
    await userEvent.click(screen.getByTestId('follow-up-action-aktenvermerk'))

    expect(setComposerPrefill).toHaveBeenCalledTimes(1)
    const [prefill] = setComposerPrefill.mock.calls[0] as [string]
    expect(prefill).not.toEqual(screen.getByTestId('follow-up-action-aktenvermerk').textContent)
    expect(prefill.trim().endsWith('.')).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  })
})
