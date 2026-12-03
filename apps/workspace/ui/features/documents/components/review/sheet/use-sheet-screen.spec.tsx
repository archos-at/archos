import { describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { I18nProvider } from '@/i18n'
import type { CanvasAskState } from '../../../hooks/use-canvas-ask'
import type { DocumentReview } from '../../../hooks/use-document-review'
import type { RoomScheduleCheck } from '../../../hooks/use-room-schedule-check'
import { useSheetScreen } from './use-sheet-screen'

function reviewWithMeasuring() {
  const tape = {
    available: true,
    mode: 'distance',
    page: 1,
    phase: 'measured',
    reading: null,
    count: null,
    load: vi.fn(),
    targetsOf: () => null,
    clear: vi.fn(),
    countAt: vi.fn(),
    again: vi.fn(),
  }
  const rooms = { page: 1, phase: 'detected', found: null, canKeep: false, detect: vi.fn(), select: vi.fn(), keep: vi.fn() }
  const review = {
    tape,
    rooms,
    tool: 'select',
    setTool: vi.fn(),
    draft: { page: 1, shape: 'line', x: 0.1, y: 0.1, w: null, h: null, points: [[0.1, 0.1], [0.3, 0.1]] },
    setDraft: vi.fn(),
    select: vi.fn(),
    canAnnotate: true,
    documentId: 'doc-1',
    revision: null,
  }
  return review as unknown as DocumentReview & { tape: typeof tape }
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <I18nProvider initialLocale="en" fixedLocale>
    {children}
  </I18nProvider>
)

describe('starting a count from the dock', () => {
  it('drops the measurement in hand, its draft and the tape, so the count starts clean', () => {
    const review = reviewWithMeasuring()
    const { result } = renderHook(
      () =>
        useSheetScreen({
          review,
          agent: { available: false, compose: vi.fn() } as unknown as CanvasAskState,
          open: true,
          page: 1,
          documentName: 'plan.pdf',
          projectId: null,
          planCheck: null,
          roomCheck: { items: [] } as unknown as RoomScheduleCheck,
          docked: false,
        }),
      { wrapper }
    )
    act(() => result.current.startCount())
    expect(review.setDraft).toHaveBeenCalledWith(null)
    expect(review.tape.clear).toHaveBeenCalled()
    expect(result.current.counting).toBe(true)
  })
})
