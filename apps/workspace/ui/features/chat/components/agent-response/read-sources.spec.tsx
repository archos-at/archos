import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import { ReadSourcesSection } from './read-sources'

describe('ReadSourcesSection', () => {
  it('underlines the words of the overflow control themselves, which an underline on the button would not reach', () => {
    const read = Array.from({ length: 10 }, (_, index) => ({
      id: `read-${index}`,
      content: `doc-${index}.pdf`,
      fileName: `doc-${index}.pdf`,
      timestamp: new Date('2026-09-01T10:00:00.000Z'),
    }))
    render(<ReadSourcesSection readSources={read} />)

    expect(screen.getByTestId('read-sources-more').firstElementChild).toHaveClass('underline')
  })
})
