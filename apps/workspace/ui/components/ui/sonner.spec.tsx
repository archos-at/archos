import { act } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { DocumentHeader } from './document-frame'
import { LayerToaster, Toaster } from './sonner'

const list = async (words: string): Promise<HTMLElement> => (await screen.findByText(words)).closest('[data-sonner-toaster]') as HTMLElement

describe('where a message stands', () => {
  afterEach(() => act(() => void toast.dismiss()))

  it('is the top middle of the window, under the title bar of a phone, clear of the corners the buttons own', async () => {
    render(<Toaster />)
    act(() => void toast('Moved'))
    const stands = await list('Moved')

    expect(stands).toHaveAttribute('data-y-position', 'top')
    expect(stands).toHaveAttribute('data-x-position', 'center')
    expect(stands.style.getPropertyValue('--width')).toBe('25rem')
    expect(stands.style.getPropertyValue('--offset-top')).toBe('var(--toast-top, 0.5rem)')
    expect(stands.style.getPropertyValue('--mobile-offset-top')).toBe('var(--toast-top, 0.5rem)')
    expect(stands.className).toContain('safe-area-inset-top))+3.5rem)]')
  })

  it('steps under a title bar, whose buttons and name it would otherwise lie on', async () => {
    render(
      <>
        <DocumentHeader testId="bar">Plan</DocumentHeader>
        <Toaster />
      </>
    )
    act(() => void toast('Copied'))
    const stands = await list('Copied')

    expect(document.querySelector('[data-title-bar]')).toBe(screen.getByTestId('bar'))
    expect(stands.className).toContain('[body:has([data-title-bar])_&]:[--toast-top:calc(max(0.5rem,env(safe-area-inset-top))+3.5rem)]')
  })

  it('puts two answers on a line of their own', async () => {
    render(<Toaster />)
    act(() => void toast('Allow', { action: { label: 'Yes', onClick: vi.fn() }, cancel: { label: 'Later', onClick: vi.fn() } }))
    const message = (await screen.findByText('Allow')).closest('[data-sonner-toast]') as HTMLElement

    expect(message.className).toContain('[&:has([data-cancel]):has([data-action])]:flex-wrap!')
  })

  it('keeps a layer toaster at its own foot', async () => {
    render(<LayerToaster id="layer" foot={40} />)
    act(() => void toast('Kept', { toasterId: 'layer' }))
    const stands = await list('Kept')

    expect(stands).toHaveAttribute('data-y-position', 'bottom')
    expect(stands.style.getPropertyValue('--offset-bottom')).toBe('40px')
  })
})
