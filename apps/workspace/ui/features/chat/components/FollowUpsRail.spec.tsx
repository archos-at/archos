import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FeatureOffersProvider } from '@/features/feature-offers/offers-provider'
import { OFFERS, type SettledAnswer } from '@/lib/features/offers'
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

describe('FollowUpsRail with an offer', () => {
  const settled = (over: Partial<SettledAnswer>): SettledAnswer => ({ inProject: true, length: 1200, cards: new Set(), cites: new Set(), ...over })
  const answer = (over: Partial<SettledAnswer>) => ({
    settled: settled(over), messageId: 'm1', last: true, conversationId: 'c1', projectId: 'p1', inShort: () => 'Das Podest ist zu schmal.',
  })
  const held = OFFERS.map(({ feature }) => feature)
  const asked = () => vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/user/preferences').map(([, init]) => JSON.parse(String(init?.body)).prefs)

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, status: 200, json: async () => ({}) })))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('fills the composer with the request, remembers that it was taken, and stays put', async () => {
    render(
      <FeatureOffersProvider offers={{ held, standing: {} }}>
        <FollowUpsRail answer={answer({ kind: 'work' })} />
      </FeatureOffersProvider>
    )
    const offer = screen.getByTestId('answer-offer')
    expect(asked()).toEqual([{ 'offer:automation.tasks': { shownUnder: ['m1'], taken: false } }])

    await userEvent.click(within(offer).getByRole('button'))

    expect(setComposerPrefill).toHaveBeenCalledTimes(1)
    expect(asked()).toEqual([
      { 'offer:automation.tasks': { shownUnder: ['m1'], taken: false } },
      { 'offer:automation.tasks': { shownUnder: ['m1'], taken: true } },
    ])
    expect(screen.getByTestId('answer-offer')).toBe(offer)
  })

  it('leads to the page of the feature', () => {
    render(
      <FeatureOffersProvider offers={{ held, standing: {} }}>
        <FollowUpsRail answer={answer({ kind: 'ruling' })} />
      </FeatureOffersProvider>
    )
    expect(screen.getByRole('link').getAttribute('href')).toBe('/app/help/features/docs/annotations')
  })

  it('leaves two questions beside it, and all of them without it', () => {
    const three = [...items, { question: 'Gilt das auch im Dachgeschoß?' }]
    const { rerender } = render(<FollowUpsRail items={three} answer={answer({ kind: 'ruling' })} />)
    expect(screen.queryByTestId('answer-offer')).toBeNull()
    expect(screen.getAllByRole('button')).toHaveLength(3)

    rerender(
      <FeatureOffersProvider offers={{ held, standing: {} }}>
        <FollowUpsRail items={three} answer={answer({ kind: 'ruling' })} />
      </FeatureOffersProvider>
    )
    expect(within(screen.getByRole('group')).getAllByRole('button')).toHaveLength(2)
  })
})
