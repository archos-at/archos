import { defineLifecycle } from '@/shared/lifecycle/define-lifecycle'
import { DOCUMENT_VERSION_TRANSITIONS, type DocumentVersionOp } from './lifecycle-types'
import { WRITTEN_DOCUMENT_VERSION_STATES, type WrittenDocumentVersionState } from './lifecycle-vocabulary'

type VersionMoves = Partial<Record<DocumentVersionOp | 'supersede', WrittenDocumentVersionState>>

export const DOCUMENT_VERSION_LIFECYCLE = defineLifecycle<WrittenDocumentVersionState, DocumentVersionOp | 'supersede'>({
  id: 'document-version',
  initial: 'draft',
  bornAs: ['published'],
  states: Object.fromEntries(
    WRITTEN_DOCUMENT_VERSION_STATES.map((state) => {
      const moves: [string, WrittenDocumentVersionState][] = DOCUMENT_VERSION_TRANSITIONS.filter((row) => row.from === state).map(
        (row) => [row.op, row.to]
      )
      if (state === 'published') moves.push(['supersede', 'superseded'])
      return [state, moves.length > 0 ? { on: Object.fromEntries(moves) } : { type: 'final' as const }]
    })
  ) as Record<WrittenDocumentVersionState, { on?: VersionMoves; type?: 'final' }>,
})
