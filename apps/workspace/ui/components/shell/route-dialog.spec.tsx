import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { RouteDialog } from './route-dialog'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ back: () => {}, push: () => {} }),
}))

describe('RouteDialog', () => {
  it('holds its title on the close button’s line', () => {
    render(
      <RouteDialog title="Upload" closeLabel="Close" fallbackHref="/app" standalone>
        body
      </RouteDialog>
    )
    expect(screen.getByRole('heading', { name: 'Upload' }).parentElement).toHaveClass('pt-6')
    expect(screen.getByRole('heading', { name: 'Upload' })).toHaveClass('leading-none')
  })
})
