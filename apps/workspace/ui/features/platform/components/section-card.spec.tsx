import { render, screen } from '@/test-utils'
import { describe, expect, test } from 'vitest'
import { SectionCard } from './section-card'

describe('SectionCard', () => {
  test('loading wins over empty — an unfetched section is not an empty one', () => {
    render(<SectionCard title="Base knowledge" loading empty emptyTitle="No documents yet" />)

    expect(screen.getByTestId('section-loading')).toBeDefined()
    expect(screen.queryByText('No documents yet')).toBeNull()
  })
})
