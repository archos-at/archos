import { fireEvent, render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach, afterEach } from 'vitest'
import { AgentResponse } from './AgentResponse'
import { CitationMarkers } from './CitationMarker'
import { CitationScope } from './CitationScope'
import { buildCitationModel } from '../lib/citations'
import { resetSourcePreviewIndexCache } from './source-preview/source-preview-index'
import type { CitationSource } from '../types'
import { popoverMounts, resetPopoverMounts } from '@/test-utils/popover-mounts'
import { PRODUCT_NAME } from '@/lib/brand'

vi.mock('@/components/ui/popover', async (importOriginal) =>
  (await import('@/test-utils/popover-mounts')).countPopoverMounts(await importOriginal())
)

vi.mock('@/features/layout/store', () => ({
  useLayoutStore: vi.fn((selector?: (s: Record<string, unknown>) => unknown) => {
    const state = { showTechnicalReasoning: false }
    return selector ? selector(state) : state
  }),
}))

vi.mock('../store', () => ({
  useChatStore: vi.fn((selector?: (s: Record<string, unknown>) => unknown) => {
    const state = { projectId: null, currentConversation: null, patchConversationMessage: vi.fn() }
    return selector ? selector(state) : state
  }),
}))

vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ accessToken: null }) }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/app/chat',
}))

const OIB = 'oib-rl_2.1_ausgabe_mai_2023.pdf'
const at = new Date('2026-07-28T12:00:00Z')

const jsonResponse = (data: unknown) => ({ ok: true, json: async () => data })

const fetchWith = (files: { fileName: string; state: string }[]) =>
  vi.fn((input: RequestInfo | URL) =>
    Promise.resolve(
      String(input) === '/api/knowledge-base' ? jsonResponse({ files }) : jsonResponse({ documents: [] })
    )
  )

const citation = (page: number, number: number, passage?: string): CitationSource => ({
  id: `c${number}`,
  content: passage ? `[KB] ${OIB}, p.${page}\n${passage}` : `[KB] ${OIB}, p.${page}`,
  citationKey: `${OIB}, p.${page}`,
  fileName: OIB,
  collection: 'base_corpus',
  title: 'OIB-Richtlinie 2.1, Ausgabe Mai 2023',
  origin: 'kb',
  kind: 'building_law',
  lane: 'building_law_oib',
  laneLabel: 'OIB-Richtlinie',
  page,
  number,
  isCited: true,
  timestamp: at,
})

const answer = [
  'Zwei Fluchtwege sind erforderlich [1], die Rauchableitung folgt daraus [2].',
  '',
  '## Quellen',
  `- [1] [KB] ${OIB}, p.5`,
  `- [2] [KB] ${OIB}, p.18`,
].join('\n')

const renderAnswer = () =>
  render(
    <AgentResponse
      content={answer}
      messageId="m1"
      citations={[citation(5, 1, 'Garagen sind mechanisch zu entlüften.'), citation(18, 2)]}
      routingDecision="deep"
    />
  )

const stubPointer = (coarse: boolean) =>
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: coarse && query === '(pointer: coarse)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  )

describe('a citation marker under a finger', () => {
  beforeEach(() => {
    resetSourcePreviewIndexCache()
    resetPopoverMounts()
    vi.stubGlobal('fetch', fetchWith([{ fileName: OIB, state: 'ingested' }]))
    stubPointer(true)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('pins its peek as a bottom sheet with a close and one open action', async () => {
    const user = userEvent.setup()
    renderAnswer()

    await user.click(screen.getByRole('button', { name: /Source 1: OIB-Richtlinie 2\.1/i }))

    const sheet = await screen.findByRole('dialog')
    expect(sheet).toHaveAttribute('data-citation-sheet')
    expect(within(sheet).getByRole('heading', { name: 'OIB-Richtlinie 2.1, Ausgabe Mai 2023' })).toBeInTheDocument()
    expect(within(sheet).queryByText('Source 1')).toBeNull()
    expect(within(sheet).getByText('Garagen sind mechanisch zu entlüften.')).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'Close' })).toBeInTheDocument()
    const open = await within(sheet).findByRole('button', { name: /Open at this passage/i })
    expect(open).toHaveAttribute('data-citation-open')
    expect(popoverMounts.total).toBe(0)
  })

  test('keeps its actions on screen under a body that scrolls, however tall the page and passage', async () => {
    const user = userEvent.setup()
    renderAnswer()

    await user.click(screen.getByRole('button', { name: /Source 1: OIB-Richtlinie 2\.1/i }))

    const sheet = await screen.findByRole('dialog')
    const body = sheet.querySelector('[data-citation-body]')
    const actions = sheet.querySelector('[data-citation-actions]')
    expect(body?.className).toContain('overflow-y-auto')
    expect(actions?.className).toContain('shrink-0')
    expect(body?.contains(actions ?? null)).toBe(false)
  })

  test('offers „open at this passage“ in the one form the desk peek uses, among the other actions', async () => {
    const user = userEvent.setup()
    renderAnswer()

    await user.click(screen.getByRole('button', { name: /Source 1: OIB-Richtlinie 2\.1/i }))

    const sheet = await screen.findByRole('dialog')
    const open = await within(sheet).findByRole('button', { name: /Open at this passage/i })
    const copyLink = within(sheet).getByRole('button', { name: /Copy a link to this passage/i })
    const copyQuote = within(sheet).getByRole('button', { name: /Copy citation/i })
    expect(open.closest('[data-citation-actions]')).toBe(copyLink.closest('[data-citation-actions]'))
    expect(copyLink.parentElement).toBe(copyQuote.parentElement)
    expect(copyLink.className).toBe(copyQuote.className)
    expect(open.className).not.toMatch(/\bw-full\b/)
  })

  test('closes on its own close button and stays closed', async () => {
    const user = userEvent.setup()
    renderAnswer()
    const marker = screen.getByRole('button', { name: /Source 1: OIB-Richtlinie 2\.1/i })

    await user.click(marker)
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }))

    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(marker)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('says a source has no file in a sentence, not as a control', async () => {
    vi.stubGlobal('fetch', fetchWith([]))
    resetSourcePreviewIndexCache()
    const user = userEvent.setup()
    renderAnswer()

    const m = screen.getByRole('button', { name: /Source 1: OIB-Richtlinie 2\.1/i })
    await user.click(m)

    const sheet = await screen.findByRole('dialog')
    const note = await within(sheet).findByText(`No file for this source is available in ${PRODUCT_NAME}.`)
    expect(note.tagName).toBe('P')
    expect(within(sheet).queryByRole('button', { name: /Open at this passage/i })).toBeNull()
  })

  test('a tap beside a marker, on nothing pressable, opens the nearest one', async () => {
    renderAnswer()
    const [first, second] = ['Source 1', 'Source 2'].map((label) =>
      screen.getByRole('button', { name: new RegExp(`${label}: OIB`, 'i') })
    )
    first!.getBoundingClientRect = () => ({ left: 100, right: 122, top: 50, bottom: 76 }) as DOMRect
    second!.getBoundingClientRect = () => ({ left: 152, right: 174, top: 50, bottom: 76 }) as DOMRect
    const prose = screen.getByText(/Zwei Fluchtwege sind erforderlich/)

    fireEvent.click(prose, { clientX: 130, clientY: 60 })
    expect(within(await screen.findByRole('dialog')).getByText('p. 5')).toBeInTheDocument()
  })

  test('declares its reach on the frame, and with it the 20px pill is a 44px target', async () => {
    renderAnswer()
    const first = screen.getByRole('button', { name: /Source 1: OIB/i })
    const frame = first.closest('[data-tap-reach]')
    const reach = Number(frame?.getAttribute('data-tap-reach'))
    expect(first.className).toContain('h-5')
    expect(20 + 2 * reach).toBeGreaterThanOrEqual(44)

    first.getBoundingClientRect = () => ({ left: 100, right: 118, top: 50, bottom: 76 }) as DOMRect
    fireEvent.click(screen.getByText(/Zwei Fluchtwege sind erforderlich/), { clientX: 118 + reach, clientY: 63 })
    expect(within(await screen.findByRole('dialog')).getByText('p. 5')).toBeInTheDocument()
  })

  test('shows its number in a rounded box, says „Source 1“ to a screen reader, and keeps to its line with no overlay over its neighbour', () => {
    renderAnswer()
    const first = screen.getByRole('button', { name: /Source 1: OIB/i })
    expect(first).toHaveTextContent(/^1$/)
    expect(first.className).toContain('rounded-control')
    expect(first.className).not.toContain('pointer-coarse:h-11')
    expect(first.className).not.toContain('touch-target')
  })

  test('in the Herleitung, where no nearest tap is spread, the bare number is itself a 44px target to a finger', () => {
    render(
      <CitationScope documents={buildCitationModel({ citations: [citation(18, 1)] })} anchorPrefix="answer-src-">
        <CitationMarkers numbers={[1]} />
      </CitationScope>
    )
    const marker = screen.getByRole('button', { name: /Source 1/i })
    expect(marker.className).toContain('pointer-coarse:h-11')
    expect(marker.className).toContain('pointer-coarse:min-w-11')
  })

  test('a tap too far from any marker opens nothing', () => {
    renderAnswer()
    const first = screen.getByRole('button', { name: /Source 1: OIB/i })
    first.getBoundingClientRect = () => ({ left: 100, right: 122, top: 50, bottom: 76 }) as DOMRect
    const prose = screen.getByText(/Zwei Fluchtwege sind erforderlich/)

    fireEvent.click(prose, { clientX: 300, clientY: 60 })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
