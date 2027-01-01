import { act } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { TOUR_ANCHORS, TOUR_HOME } from '@/lib/onboarding/product-tour'
import { ProductTour } from './product-tour'

const router = { push: vi.fn(), replace: vi.fn() }
vi.mock('next/navigation', () => ({
  usePathname: () => TOUR_HOME,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => router,
}))
const patchUserPreferences = vi.hoisted(() => vi.fn(() => Promise.resolve()))
vi.mock('@/lib/user-preferences/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/user-preferences/client')>()),
  patchUserPreferences,
}))

const shell = (open: boolean) => (
  <ProductTour canAccessOfficeShelf canAccessInbox canManageOrganization>
    <button type="button" data-tour={TOUR_ANCHORS.sides}>
      Projekte
    </button>
    <Dialog open={open}>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>Suche</DialogTitle>
      </DialogContent>
    </Dialog>
  </ProductTour>
)

const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

describe('the welcome tour and what is open', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    patchUserPreferences.mockClear()
    window.history.replaceState(null, '', `${TOUR_HOME}?tour=welcome`)
  })
  afterEach(() => {
    vi.useRealTimers()
    window.history.replaceState(null, '', '/')
    vi.restoreAllMocks()
  })

  it('never opens over a page nobody asked it for', async () => {
    window.history.replaceState(null, '', TOUR_HOME)
    render(shell(false))
    await pass(6_000)
    expect(patchUserPreferences).not.toHaveBeenCalled()
  })

  it('opens where the address asks for it and nothing is open', async () => {
    render(shell(false))
    await pass(6_000)
    expect(patchUserPreferences).toHaveBeenCalledTimes(1)
  })

  it('waits as long as a dialog is open, is not marked as seen meanwhile, and opens once it is closed', async () => {
    const { rerender } = render(shell(true))
    await pass(30_000)
    expect(screen.getByRole('dialog', { name: 'Suche' })).toBeInTheDocument()
    expect(patchUserPreferences).not.toHaveBeenCalled()
    rerender(shell(false))
    await pass(1_000)
    expect(patchUserPreferences).toHaveBeenCalledTimes(1)
  })

  it('steps aside for a dialog opened while it runs, and goes on at the same stop once that is closed', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 80, 30))
    const { rerender } = render(shell(false))
    await pass(6_000)
    const next = (): HTMLElement => screen.getByRole('button', { name: 'Next' })
    act(() => next().click())
    await pass(1_000)
    expect(screen.getByText('2 of 2')).toBeInTheDocument()

    rerender(shell(true))
    await pass(1_000)
    expect(screen.getByRole('dialog', { name: 'Suche' })).toBeInTheDocument()
    expect(screen.queryByText('2 of 2')).not.toBeInTheDocument()

    rerender(shell(false))
    await pass(1_000)
    expect(screen.getByText('2 of 2')).toBeInTheDocument()
    expect(patchUserPreferences).toHaveBeenCalledTimes(1)
  })
})
