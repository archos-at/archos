import { beforeEach, describe, expect, it } from 'vitest'
import { useFilePreviewStore } from './stores/file-preview-store'
import { draftAnswerAsAnnotation, openAnswerAnnotation, useHeldAnswerDraft } from './answer-draft'

const DRAFT = { documentId: 'doc-1', versionId: 'v3', body: 'Die Tür bei (A) ist zu schmal.', place: null, canSet: true, alreadySet: null }

function pressGivenUpWhileOpening() {
  const press = { wanted: true }
  const opening = { conversationId: 'conv-1', messageId: 'msg-1', projectId: 'proj-1', stillWanted: () => press.wanted }
  const open = async () => {
    press.wanted = false
    return true
  }
  return { opening, open }
}

beforeEach(() => {
  useFilePreviewStore.setState({ file: null, hidden: false })
  useHeldAnswerDraft.setState({ held: null, bringing: null, setOnPlan: {} })
})

describe('a press given up while its document opens', () => {
  it('leaves no draft behind for the next time that document opens', async () => {
    const { opening, open } = pressGivenUpWhileOpening()
    await draftAnswerAsAnnotation(opening, DRAFT as never, open)
    expect(useHeldAnswerDraft.getState().held).toBeNull()
  })

  it('leaves no annotation to select behind either', async () => {
    const { opening, open } = pressGivenUpWhileOpening()
    await openAnswerAnnotation(opening, 'doc-1', { id: 'a9', number: 7 }, open)
    expect(useHeldAnswerDraft.getState().bringing).toBeNull()
  })
})
