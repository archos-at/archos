import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { useShellOverlays } from '@/components/shell/shell-overlays'
import ShellError from './error'
import { SearchInstead } from './search-instead'

describe('a page that is missing or broken inside the workspace', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('asks the server again and leaves the brand to the menu beside it', async () => {
    const retry = vi.fn()
    const error = Object.assign(new Error('render'), { digest: '1' })
    const { container } = render(<ShellError error={error} retry={retry} />)
    expect(container.querySelector('.min-h-dvh, .min-h-screen')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('opens the search from the missing page', async () => {
    render(<SearchInstead label="Search" />)
    await userEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(useShellOverlays.getState().paletteOpen).toBe(true)
  })
})
