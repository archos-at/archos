import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen } from '@/test-utils'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { BOX, KITCHEN, open, planWithRooms, serve } from './plan-rooms.fixtures'

vi.mock('@/lib/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/posthog')>()),
  capturePosthog: vi.fn(),
}))

const phoneLayer = vi.hoisted(() => ({ on: false, close: null as (() => boolean) | null }))
vi.mock('@/hooks/use-is-mobile', async (original) => ({ ...(await original<object>()), useIsMobile: () => phoneLayer.on }))
vi.mock('@/shared/navigation/layer-steps', async (original) => ({
  ...(await original<object>()),
  openLayer: (close: () => boolean) => {
    phoneLayer.close = close
    return () => void (phoneLayer.close = null)
  },
}))

beforeEach(() => {
  phoneLayer.on = false
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('a room’s card and sheet', () => {
  it('closes the room’s sheet on a phone’s Back, and leaves the document open', async () => {
    serve([KITCHEN])
    phoneLayer.on = true
    const sheet = await planWithRooms({ narrow: true })
    await open(sheet, 0.25, 0.25)
    act(() => void phoneLayer.close?.())
    expect(screen.queryByTestId('plan-room-sheet')).toBeNull()
    expect(screen.getByTestId('sheet')).toBeInTheDocument()
  })

  it('keeps the card beside the room clear of the plan’s tool rail', async () => {
    serve([KITCHEN])
    const restore = installLayoutObservers({ frameWidth: BOX, frameHeight: BOX })
    const sheet = await planWithRooms({ stage: () => ({ top: 0, bottom: BOX, left: 0, right: 600 }) })
    await open(sheet, 0.25, 0.25)
    expect(screen.getByTestId('plan-room-card')).toHaveStyle({ left: '10%', top: '40%' })
    restore()
  })
})
