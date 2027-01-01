import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@/test-utils'
import { DocumentSidePanel } from './document-frame'

const media = vi.hoisted(() => ({ phone: true }))
const back = vi.hoisted(() => ({ press: null as (() => boolean) | null }))
vi.mock('@/shared/navigation/layer-steps', () => ({
  openLayer: (close: () => boolean) => {
    back.press = close
    return () => void (back.press = null)
  },
}))
vi.mock('@/hooks/use-is-mobile', async (original) => ({ ...(await original<object>()), useIsMobile: () => media.phone }))

const closed = vi.fn()

const panel = (side: boolean) => (
  <DocumentSidePanel id="changes" side={side} label="Changes" heading="Changes" onClose={closed} closeLabel="Close" testId="document-changes">
    <p>One change</p>
  </DocumentSidePanel>
)

beforeEach(() => {
  media.phone = true
  back.press = null
  closed.mockClear()
})

describe('Back and a document side panel', () => {
  it('closes the sheet on a phone instead of leaving the document', () => {
    render(panel(false))

    back.press?.()

    expect(closed).toHaveBeenCalledTimes(1)
  })

  it('leaves Back alone for a panel beside the document', () => {
    render(panel(true))

    expect(back.press).toBeNull()
  })

  it('leaves Back alone off a phone', () => {
    media.phone = false
    render(panel(false))

    expect(back.press).toBeNull()
  })
})
