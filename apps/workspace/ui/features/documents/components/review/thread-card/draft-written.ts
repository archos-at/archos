import { useEffect } from 'react'
import { create } from 'zustand'
import type { ReviewDraft } from '../../../hooks/use-document-review'

const useWrittenDrafts = create<{ written: ReadonlySet<string> }>(() => ({ written: new Set() }))

const markWritten = (documentId: string, written: boolean): void =>
  useWrittenDrafts.setState((state) => {
    const next = new Set(state.written)
    if (written) next.add(documentId)
    else next.delete(documentId)
    return { written: next }
  })

export function useReportDraftWritten(documentId: string, written: boolean): void {
  useEffect(() => {
    if (!written) return
    markWritten(documentId, true)
    return () => markWritten(documentId, false)
  }, [documentId, written])
}

export const useDraftWritten = (documentId: string): boolean => useWrittenDrafts((state) => state.written.has(documentId))

export const draftInTheWay = (draft: ReviewDraft | null, written: boolean): boolean =>
  draft !== null && !draft.answer && (written || Boolean(draft.body?.trim()))
