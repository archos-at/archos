import { render, screen } from '@/test-utils'
import { describe, expect, test } from 'vitest'
import { SectionCard } from './section-card'

describe('SectionCard', () => {
  test('loading wins over empty — an unfetched section is not an empty one', () => {
    render(<SectionCard title="Base knowledge" loading empty emptyTitle="No documents yet" />)

    expect(screen.getByTestId('section-loading')).toBeDefined()
    expect(screen.queryByText('No documents yet')).toBeNull()
  })

  test('a refresh of an untitled card adds no header row above its content', () => {
    const { container } = render(
      <SectionCard testId="untitled" refreshing>
        <p>Settings</p>
      </SectionCard>
    )

    expect(screen.getByTestId('section-refreshing')).toHaveClass('absolute')
    expect(container.querySelector('[data-slot="card-header"]')).toBeNull()
  })
})
