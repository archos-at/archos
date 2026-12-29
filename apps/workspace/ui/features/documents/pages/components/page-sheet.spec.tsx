import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import { PageOutline } from './page-sheet'

describe('the outline of a page that is still being read', () => {
  it('keeps the room of the line above the title and of the icon, so the title lands where it is drawn', () => {
    render(<PageOutline />)
    expect(screen.getByTestId('page-outline-head')).toHaveClass('mb-1', 'h-6')
    expect(screen.getByTestId('page-outline-icon')).toHaveClass('mb-1', 'h-8', 'pointer-coarse:h-11')
  })
})
