import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@/test-utils'
import { installLayoutObservers } from '@/test-utils/layout-observers'

import { changePages } from '../../lib/revision-change-list'
import { changeRow, changesResponse, comparisonRow } from '../../lib/revision-change-list.fixtures'
import { ChangeMarks } from '../document-view/change-marks'
import { mark } from '../document-view/document-view-changes.fixtures'
import { HowReviewsWork } from './document-review/how-reviews-work'
import { PhotoViewer } from './photos/photo-viewer'
import { PinStack } from './review-page-layer/page-marks'

const back = vi.hoisted(() => ({ close: null as (() => boolean) | null }))
vi.mock('@/hooks/use-is-mobile', async (original) => ({ ...(await original<object>()), useIsMobile: () => true }))
vi.mock('@/shared/navigation/layer-steps', () => ({
  openLayer: (close: () => boolean) => {
    back.close = close
    return () => void (back.close = null)
  },
}))

describe('Back on a phone with a window over the document', () => {
  beforeEach(() => {
    back.close = null
  })

  it('closes the photo', () => {
    const onIndexChange = vi.fn()
    render(<PhotoViewer sources={['/photo.jpg']} index={0} onIndexChange={onIndexChange} />)
    act(() => void back.close?.())
    expect(onIndexChange).toHaveBeenCalledWith(null)
  })

  it('closes „How reviews work“', () => {
    const onOpenChange = vi.fn()
    render(<HowReviewsWork open onOpenChange={onOpenChange} />)
    expect(screen.getByTestId('how-reviews-work')).toBeInTheDocument()
    act(() => void back.close?.())
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('closes the list behind a folded change mark', async () => {
    const restore = installLayoutObservers({ frameWidth: 400, frameHeight: 280 })
    const near = (id: string, x: number) => changeRow(id, { foundAt: 0, words: id, newerBox: { x, y: 0.4, w: 0.02, h: 0.02 } })
    const pages = changePages(changesResponse([comparisonRow(1)], [near('one', 0.3), near('two', 0.32)]))
    render(<ChangeMarks page={1} changes={{ pages, selected: null, select: vi.fn() }} revision={null} pins={[]} touch inert={false} />)
    fireEvent.click(screen.getByTestId('change-mark-fold'))
    expect(screen.getByTestId('change-mark-fold-list')).toBeInTheDocument()
    act(() => void back.close?.())
    await waitFor(() => expect(screen.queryByTestId('change-mark-fold-list')).toBeNull())
    restore()
  })

  it('closes the list behind stacked pins', async () => {
    const marks = [mark({ id: 'one' }), mark({ id: 'two' })]
    render(<PinStack marks={marks} spot={null} quiet={false} unread={new Set()} reader={{ me: null, canDecide: false }} onPin={vi.fn()} />)
    fireEvent.click(screen.getByTestId('review-pin-stack'))
    expect(screen.getAllByTestId('review-pin-stack-item')).toHaveLength(2)
    act(() => void back.close?.())
    await waitFor(() => expect(screen.queryByTestId('review-pin-stack-item')).toBeNull())
  })
})
