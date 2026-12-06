import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { PRODUCT_NAME } from '@/lib/brand'
import { render, screen } from '@/test-utils'
import type { CanvasAskState } from '../../../hooks/use-canvas-ask'
import type { DocumentReview } from '../../../hooks/use-document-review'
import type { SheetScreen } from '../sheet/use-sheet-screen'
import { SheetMoreMenu } from './sheet-more-menu'

const reviewOf = (asks: unknown[] = []) => {
  const ask = vi.fn()
  const review = { tape: { available: true }, rooms: { available: true } } as unknown as DocumentReview
  const agent = { asks, busy: false, ask } as unknown as CanvasAskState
  return { review, agent, ask }
}

const sheetOf = (over: Partial<SheetScreen> = {}) =>
  ({
    compare: { older: { name: 'Revision 3', onPick: vi.fn() }, other: vi.fn(), list: null },
    roomsReady: true,
    roomsLayer: false,
    setRoomsLayer: vi.fn(),
    startCount: vi.fn(),
    ...over,
  }) as unknown as SheetScreen

const open = async (props: Partial<Parameters<typeof SheetMoreMenu>[0]> = {}) => {
  const { review, agent, ask } = reviewOf()
  const sheet = sheetOf()
  render(<SheetMoreMenu review={review} agent={agent} sheet={sheet} agentOffered exportMenu={null} popoutHref={null} popout={vi.fn()} copyText={vi.fn()} {...props} />)
  await userEvent.click(screen.getByTestId('review-more'))
  return { review, ask, sheet }
}

describe('the ⋯ of a drawing', () => {
  it('holds what the mockup keeps off the header and the pill', async () => {
    await open()

    const menu = await screen.findByTestId('review-more-menu')
    expect(menu).toHaveTextContent(`Have ${PRODUCT_NAME} check`)
    expect(menu).toHaveTextContent('Count')
    expect(menu).toHaveTextContent('Rooms')
    expect(menu).toHaveTextContent('An older revision')
    expect(menu).toHaveTextContent('Another drawing')
    expect(screen.queryByTestId('review-compare-list')).toBeNull()
    expect(screen.queryByTestId('review-copy-link')).toBeNull()
  })

  it('starts a count and opens the compare with the revision before', async () => {
    const { sheet } = await open()
    await userEvent.click(await screen.findByTestId('review-more-count'))
    expect(sheet.startCount).toHaveBeenCalledTimes(1)

    await userEvent.click(screen.getByTestId('review-more'))
    await userEvent.click(await screen.findByTestId('review-compare-older'))
    expect(sheet.compare.older?.onPick).toHaveBeenCalledTimes(1)
  })

  it('asks for the whole-sheet check, and no longer offers it once it was asked', async () => {
    const { ask } = await open()
    await userEvent.click(await screen.findByTestId('review-with-agent'))
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ region: null, effort: 'medium' }))

    const asked = reviewOf([{ region: null, replyInThread: false }])
    render(<SheetMoreMenu review={asked.review} agent={asked.agent} sheet={sheetOf()} agentOffered exportMenu={null} popoutHref={null} popout={vi.fn()} copyText={vi.fn()} />)
    await userEvent.click(screen.getAllByTestId('review-more')[1] as HTMLElement)
    expect(await screen.findByTestId('review-more-menu')).not.toHaveTextContent(`Have ${PRODUCT_NAME} check`)
  })
})
