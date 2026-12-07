import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { TourCard, type TourCardProps } from './tour-card'

const LABELS = { next: 'Next', back: 'Back', done: 'Get started', close: 'Close tour', progress: '2 of 3' }

function renderCard(props: Partial<TourCardProps> = {}) {
  const handlers = { onNext: vi.fn(), onBack: vi.fn(), onClose: vi.fn() }
  render(
    <TourCard title="Start with a project" step={1} total={3} labels={LABELS} {...handlers} {...props}>
      A project holds one building.
    </TourCard>,
  )
  return handlers
}

describe('TourCard', () => {
  it('finishes through onNext on the last stop, so completion is not a skip', () => {
    const { onNext, onClose } = renderCard({ step: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'Get started' }))
    expect(onNext).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
  })
})
