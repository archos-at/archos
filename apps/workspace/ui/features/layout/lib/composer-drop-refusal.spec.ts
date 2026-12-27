import { describe, expect, it } from 'vitest'
import { composerDropRefusal, type ComposerDropFacts } from './composer-drop-refusal'

const FREE: ComposerDropFacts = {
  canContribute: true,
  isStreaming: false,
  awaitsAnswer: false,
  isUploading: false,
  knowledgeLayerAvailable: true,
}

describe('why a dropped file is turned away', () => {
  it('names the permission that is waited for, not a question or an answer', () => {
    expect(composerDropRefusal(FREE)).toBeNull()
    expect(composerDropRefusal({ ...FREE, awaitsApproval: true, awaitsAnswer: true })).toBe('dropRefusedApproval')
    expect(composerDropRefusal({ ...FREE, awaitsAnswer: true })).toBe('dropRefusedQuestion')
    expect(composerDropRefusal({ ...FREE, awaitsApproval: true, canContribute: false })).toBe('dropRefusedReadOnly')
  })
})
