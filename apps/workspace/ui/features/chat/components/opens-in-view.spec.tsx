import { render, screen } from '@/test-utils'
import { describe, expect, test } from 'vitest'
import { ErrorBanner } from './ErrorBanner'
import { FindingsMatrix } from './FindingsMatrix'
import { TechnicalSteps } from './reasoning/TechnicalSteps'

const keptBox = (pressed: HTMLElement): Element | null => pressed.closest('[data-opens-in-view]')

describe('what opens in the thread names the box the thread keeps in view', () => {
  test('a finding: its own rows, so the comment below the pressed one is inside', () => {
    render(
      <FindingsMatrix
        findings={{ v: 1, items: [{ requirement: 'Fluchtweg', grounding: 'sourced', citations: [], comment: 'REI 90' }] }}
      />
    )
    expect(keptBox(screen.getByRole('button'))?.tagName).toBe('TBODY')
  })

  test('the details of an error and the technical steps', () => {
    render(
      <>
        <ErrorBanner code="system.unknown" details="stack" />
        <TechnicalSteps steps={[]} t={(key) => key} />
      </>
    )
    for (const pressed of screen.getAllByRole('button', { name: /details|steps/i })) expect(keptBox(pressed)).not.toBeNull()
  })
})
