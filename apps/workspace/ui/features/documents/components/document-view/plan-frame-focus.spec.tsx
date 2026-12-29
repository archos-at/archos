import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { PlanFrameLayer, usePlanFrame } from './plan-frame'

vi.mock('@/lib/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/posthog')>()),
  capturePosthog: vi.fn(),
}))

type Review = Parameters<typeof usePlanFrame>[0]['review']
const REVIEW: Review = { tool: 'select', draft: null, canAnnotate: true, setDraft: vi.fn(), setTool: vi.fn() }

function Sheet() {
  const frame = usePlanFrame({
    documentId: 'doc-1',
    review: REVIEW,
    interactive: true,
    canAsk: true,
    asked: null,
    layout: { placement: 'beside', device: 'pointer' },
    onAsk: vi.fn(),
  })
  return (
    <>
      <input aria-label="a field" />
      <div data-page-keys="" data-testid="pages" tabIndex={0}>
        <div data-testid="page">
          <div>
            <PlanFrameLayer page={1} frame={frame} />
          </div>
        </div>
      </div>
    </>
  )
}

describe('a press on the drawing', () => {
  it('gives the keys to the pages, though it keeps the browser from focusing them itself', () => {
    render(<Sheet />)
    screen.getByTestId('plan-frame-layer-1').getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 1000, height: 1000, right: 1000, bottom: 1000 }) as DOMRect
    screen.getByRole('textbox').focus()

    const followed = fireEvent.pointerDown(screen.getByTestId('page'), { button: 0, pointerId: 1, pointerType: 'mouse' })
    fireEvent.pointerUp(window, { pointerId: 1, pointerType: 'mouse' })

    expect(followed).toBe(false)
    expect(document.activeElement).toBe(screen.getByTestId('pages'))
  })
})
