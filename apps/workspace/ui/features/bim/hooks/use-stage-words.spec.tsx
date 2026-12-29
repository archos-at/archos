import { describe, expect, it } from 'bun:test'
import { renderHook } from '@testing-library/react'
import { useStageWords, type StageFacts } from './use-stage-words'

const facts: StageFacts = {
  captureFailed: false,
  copied: false,
  copyFailed: false,
  elementsFailed: false,
  lookupFailed: false,
  sourceFailed: false,
  status: { phase: 'ready', meshCount: 12 },
  openedAnother: false,
  openedName: 'Haus-A.ifc',
  unresolvedHighlights: 0,
  cappedHighlights: 0,
  view: {},
}

describe('useStageWords', () => {
  it('does not announce a model as loaded when there is nothing of it to see', () => {
    const { result, rerender } = renderHook((given: StageFacts) => useStageWords(given), { initialProps: facts })
    expect(result.current.stageAnnouncement).toBe('The model is on screen')

    rerender({ ...facts, status: { phase: 'ready', meshCount: 0 } })
    expect(result.current.stageAnnouncement).toBe('This model holds no geometry')
  })
})
