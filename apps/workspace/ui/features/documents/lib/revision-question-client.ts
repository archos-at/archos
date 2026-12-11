import type { RevisionQuestion } from '@/lib/documents/document-wire'
import { RevisionRequestError } from './revision-request'

export type RevisionQuestionView = RevisionQuestion

export async function readRevisionQuestion(documentId: string): Promise<RevisionQuestionView | null> {
  const res = await fetch(`/api/documents/${encodeURIComponent(documentId)}/revision-question`)
  if (!res.ok) throw new RevisionRequestError(res.status)
  const body = ((await res.json().catch(() => ({}))) ?? {}) as { question?: RevisionQuestionView | null }
  return body.question ?? null
}

export async function answerRevisionQuestion(documentId: string, older: string, answer: 'yes' | 'no'): Promise<void> {
  let res: Response
  try {
    res = await fetch(`/api/documents/${encodeURIComponent(documentId)}/revision-question`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ older, answer }),
    })
  } catch {
    throw new RevisionRequestError(0)
  }
  if (!res.ok) throw new RevisionRequestError(res.status)
}
