import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import { StackedLabel } from './stacked-label'

describe('StackedLabel', () => {
  it('stands still at first, then lets each new word rise into the line', () => {
    const { rerender } = render(<StackedLabel busy={false} idle="Save" working="Saving" />)
    expect(screen.getByText('Save')).not.toHaveClass('animate-text-lands')
    rerender(<StackedLabel busy idle="Save" working="Saving" />)
    expect(screen.getByText('Saving')).toHaveClass('animate-text-lands')
    expect(screen.getByText('Save')).toHaveClass('invisible')
    rerender(<StackedLabel busy={false} idle="Save" working="Saving" />)
    expect(screen.getByText('Save')).toHaveClass('animate-text-lands')
  })
})
